//! API keys in the operating system's credential store. A key is written and read only here, in
//! Rust: it is never sent back to the web view.

const SERVICE: &str = "org.tabeditor.app";

fn account(provider: &str) -> Result<&'static str, String> {
    match provider {
        "claude" => Ok("ai-key-claude"),
        "openai" => Ok("ai-key-openai"),
        other => Err(format!("Unknown provider {other}.")),
    }
}

fn entry(provider: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, account(provider)?).map_err(|e| format!("The credential store is not available: {e}"))
}

pub fn set(provider: &str, key: &str) -> Result<(), String> {
    let key = key.trim();
    if key.is_empty() {
        return Err("The key is empty.".into());
    }
    entry(provider)?.set_password(key).map_err(|e| format!("Could not save the key: {e}"))
}

pub fn clear(provider: &str) -> Result<(), String> {
    match entry(provider)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Could not remove the key: {e}")),
    }
}

/// The key, for a request made here in Rust.
pub fn get(provider: &str) -> Option<String> {
    entry(provider).ok()?.get_password().ok()
}

pub fn is_set(provider: &str) -> bool {
    get(provider).is_some()
}
