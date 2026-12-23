//! Gets one page or file from a link the user typed: https only, no cookies, no private addresses,
//! a time and a size limit. The page side has already refused sites that do not allow it.

use std::net::{IpAddr, SocketAddr, ToSocketAddrs};
use std::time::Duration;

const MAX_BYTES: usize = 10 * 1024 * 1024;
const MAX_HOPS: usize = 5;
/// Kept in step with CLOSED in src/io/fetchPage.ts: a short link may lead there.
const CLOSED: [&str; 2] = ["ultimate-guitar.com", "songsterr.com"];

/// Whether an address belongs to the public internet.
fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => {
            let o = a.octets();
            !(a.is_private() || a.is_loopback() || a.is_link_local() || a.is_unspecified() || a.is_broadcast()
                || a.is_multicast() || a.is_documentation() || o[0] == 0 || (o[0] == 192 && o[1] == 0 && o[2] == 0) || (o[0] == 198 && (o[1] & 0xfe) == 18) || (o[0] == 100 && (64..128).contains(&o[1])) || o[0] >= 240)
        }
        IpAddr::V6(a) => {
            let s = a.segments();
            // an IPv4 address in another form must be public itself: mapped, compatible, NAT64, 6to4
            let v4 = |hi: u16, lo: u16| IpAddr::V4(std::net::Ipv4Addr::new((hi >> 8) as u8, hi as u8, (lo >> 8) as u8, lo as u8));
            if s[..5] == [0; 5] && (s[5] == 0xffff || s[5] == 0) && !a.is_loopback() && !a.is_unspecified() {
                return is_public(v4(s[6], s[7]));
            }
            if s[..6] == [0x64, 0xff9b, 0, 0, 0, 0] {
                return is_public(v4(s[6], s[7]));
            }
            if s[0] == 0x2002 {
                return is_public(v4(s[1], s[2]));
            }
            !(a.is_loopback() || a.is_unspecified() || a.is_multicast() || (s[0] & 0xfe00) == 0xfc00 || (s[0] & 0xff80) == 0xfe80 // link-local and the old site-local
                || (s[0] == 0x64 && s[1] == 0xff9b) || (s[0] == 0x2001 && (s[1] == 0 || s[1] == 0xdb8)) || s[0] == 0x100)
        }
    }
}

fn check(url: &reqwest::Url) -> Result<(String, SocketAddr), String> {
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return Err("Only plain https links can be opened.".into());
    }
    let host = url.host_str().ok_or("This is not a link.")?.to_lowercase();
    if CLOSED.iter().any(|c| host == *c || host.ends_with(&format!(".{c}"))) {
        return Err("The link leads to a site that does not allow apps to read tabs from it.".into());
    }
    let port = url.port_or_known_default().unwrap_or(443);
    let bare = host.trim_start_matches('[').trim_end_matches(']').to_string();
    let found: Vec<SocketAddr> = (bare.as_str(), port).to_socket_addrs().map_err(|_| "The site could not be found.".to_string())?.collect();
    // every address must be public, and the checked one is the one that is used
    match found.first() {
        Some(first) if found.iter().all(|a| is_public(a.ip())) => Ok((bare, *first)),
        Some(_) => Err("Links into a private network cannot be opened.".into()),
        None => Err("The site could not be found.".into()),
    }
}

pub async fn page(link: String) -> Result<Vec<u8>, String> {
    let get = async {
        let mut url = reqwest::Url::parse(&link).map_err(|_| "This is not a link.".to_string())?;
        for _ in 0..=MAX_HOPS {
            let asked = url.clone();
            let (host, addr) = tokio::task::spawn_blocking(move || check(&asked)).await.map_err(|e| e.to_string())??;
            let client = reqwest::Client::builder()
                .user_agent(concat!("tab.editor/", env!("CARGO_PKG_VERSION")))
                .redirect(reqwest::redirect::Policy::none())
                .no_proxy()
                .resolve(&host, addr)
                .build()
                .map_err(|e| e.to_string())?;
            let mut res = client.get(url.clone()).send().await.map_err(|_| "The page could not be opened. Check the link and the connection.".to_string())?;
            let status = res.status();
            if status.is_redirection() {
                let to = res.headers().get("location").and_then(|v| v.to_str().ok()).ok_or("The page leads nowhere.")?;
                url = url.join(to).map_err(|_| "The page leads nowhere.".to_string())?;
                continue;
            }
            match status.as_u16() {
                200..=299 => {}
                401 | 402 | 403 | 407 | 429 | 451 => return Err("The site does not let apps open this page, or it wants a login.".into()),
                404 | 410 => return Err("There is no page at this link.".into()),
                n => return Err(format!("The site answered with an error ({n}).")),
            }
            let mut out = Vec::new();
            while let Some(part) = res.chunk().await.map_err(|_| "The page could not be read to its end.".to_string())? {
                if out.len() + part.len() > MAX_BYTES {
                    return Err("The page is too large (over 10 MB).".into());
                }
                out.extend_from_slice(&part);
            }
            return Ok(out);
        }
        Err("The link leads from page to page without an end.".into())
    };
    tokio::time::timeout(Duration::from_secs(15), get).await.unwrap_or_else(|_| Err("The site did not answer in time.".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn refused(link: &str) -> String {
        check(&reqwest::Url::parse(link).unwrap()).unwrap_err()
    }

    #[test]
    fn only_https_to_public_addresses() {
        assert!(refused("http://example.com/").contains("https"));
        assert!(refused("https://me:pw@example.com/").contains("https"));
        for link in ["https://127.0.0.1/", "https://10.0.0.5/x", "https://192.168.1.1/", "https://169.254.169.254/latest", "https://[::1]/", "https://[fd00::1]/", "https://[::ffff:10.0.0.1]/", "https://0.0.0.0/", "https://localhost/", "https://[64:ff9b::a00:1]/", "https://[2002:c0a8:101::1]/", "https://[::7f00:1]/", "https://[2001::1]/", "https://[fec0::1]/", "https://198.18.0.1/", "https://192.0.0.1/", "https://2130706433/", "https://0x7f.1/"] {
            assert!(refused(link).contains("private"), "{link}");
        }
        assert!(is_public("93.184.216.34".parse().unwrap()));
        assert!(is_public("2606:4700::1111".parse().unwrap()));
        assert!(is_public("64:ff9b::5db8:d822".parse().unwrap()));
    }

    #[test]
    fn closed_sites_are_refused_also_as_a_target_of_a_redirect() {
        assert!(refused("https://tabs.ultimate-guitar.com/tab/x").contains("does not allow"));
        assert!(refused("https://www.songsterr.com/a/wsa/x").contains("does not allow"));
    }
}
