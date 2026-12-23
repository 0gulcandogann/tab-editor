// Prepares a release from the built installers in a folder: signs what the app's updater installs, checks each
// signature against the public key the app ships with, and writes latest.json. Runs in the release job only,
// which is the one place that sees the signing key (TAURI_SIGNING_PRIVATE_KEY).
//   node scripts/release.mjs <folder> <version>
import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const REPO = 'https://github.com/0gulcandogann/tab-editor'

/** Every file of a release, and the updater's names for the ones it can install. */
export function parts(v) {
  return {
    [`tab.editor_${v}_x64-setup.exe`]: ['windows-x86_64', 'windows-x86_64-nsis'],
    'tab.editor_universal.app.tar.gz': ['darwin-aarch64', 'darwin-x86_64', 'darwin-aarch64-app', 'darwin-x86_64-app'],
    [`tab.editor_${v}_amd64.AppImage`]: ['linux-x86_64', 'linux-x86_64-appimage'],
    [`tab.editor_${v}_amd64.deb`]: ['linux-x86_64-deb'],
    [`tab.editor_${v}_universal.dmg`]: [],
  }
}

const lines = b64 => Buffer.from(b64, 'base64').toString('utf8').split(/\r?\n/)
const ed25519 = raw => createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), raw]), format: 'der', type: 'spki' })

/** Throws unless `sig` (a .sig file) is a signature of `data` by `pubkey` (as in tauri.conf.json) that names `version`. */
export function checkSignature(data, sig, pubkey, version) {
  const key = Buffer.from(lines(pubkey)[1], 'base64'), [, sigLine, comment, global] = lines(sig), s = Buffer.from(sigLine, 'base64')
  if (s.subarray(0, 2).toString() !== 'ED') throw new Error('unknown kind of signature')
  if (!s.subarray(2, 10).equals(key.subarray(2, 10))) throw new Error('signed with another key than the one the app knows')
  const pub = ed25519(key.subarray(10)), trusted = comment.replace(/^trusted comment: /, '')
  if (!verify(null, createHash('blake2b512').update(data).digest(), pub, s.subarray(10))) throw new Error('the signature does not fit the file')
  if (!verify(null, Buffer.concat([s.subarray(10), Buffer.from(trusted)]), pub, Buffer.from(global, 'base64'))) throw new Error('the comment of the signature was changed')
  if (!trusted.split('\t').includes(`version:${version}`)) throw new Error(`the signature does not name version ${version}`)
}

export function latestJson(version, signatures, now = new Date()) {
  const platforms = {}
  for (const [file, names] of Object.entries(parts(version))) for (const n of names) platforms[n] = { signature: signatures[file], url: `${REPO}/releases/download/v${version}/${file}` }
  return { version, notes: `See ${REPO}/releases/tag/v${version}`, pub_date: now.toISOString(), platforms }
}

function main(dir, version) {
  const conf = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')), own = JSON.parse(readFileSync('package.json', 'utf8')).version
  if (version !== own) throw new Error(`the tag says ${version}, package.json says ${own}`)
  const missing = Object.keys(parts(version)).filter(f => !existsSync(join(dir, f)))
  if (missing.length) throw new Error(`not built: ${missing.join(', ')} (there are: ${readdirSync(dir).join(', ')})`)
  const extra = readdirSync(dir).filter(f => !(f in parts(version)))
  if (extra.length) throw new Error(`these do not belong to a release: ${extra.join(', ')}`)
  const signatures = {}
  for (const [file, names] of Object.entries(parts(version))) {
    if (!names.length) continue
    const path = join(dir, file)
    execFileSync(process.execPath, ['node_modules/@tauri-apps/cli/tauri.js', 'signer', 'sign', '--app-version', version, path], { stdio: ['ignore', 'ignore', 'inherit'] })
    signatures[file] = readFileSync(`${path}.sig`, 'utf8').trim()
    checkSignature(readFileSync(path), signatures[file], conf.plugins.updater.pubkey, version)
    console.log('signed and checked', file)
  }
  writeFileSync(join(dir, 'latest.json'), JSON.stringify(latestJson(version, signatures), null, 2) + '\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv[2], process.argv[3])
