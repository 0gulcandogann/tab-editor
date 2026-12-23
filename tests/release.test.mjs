import { readFileSync } from 'node:fs'
import { checkSignature, latestJson, parts } from '../scripts/release.mjs'

// "hello\n", signed for version 0.9.0 with a key that was made for this test and thrown away
const PUB = 'dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDUyRDRGNjVCNzdEQTc2MDUKUldRRmR0cDNXL2JVVXVNUGwwNzNHaElRZ1NEekxWaVJWSllZR3ZGNkVUUi9PMGpxOXJYT3E2VmkK'
const SIG = 'dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRRmR0cDNXL2JVVXBacWh6MkhRbzdVSTUzSlRmdjdoUldtejNLQi8rYVZyK3NEOUpiNjdwRSticGk5TlhIdThVZ3NWQXVuN28vZVBmcVJ3Wm8xaGtRSWprL3h1aEROd3dFPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4MDMzNDY1CWZpbGU6YS5iaW4JdmVyc2lvbjowLjkuMAoyZU9xZkhid29Vd2xUTEpoY1hMaHRnUGNIUnQ2SjJrakNNMzEvSjBadUhNeUROdTNlakZSYU5MUWE0S3l1WVRQWFRtbXV0cEdqSVhRTjk1ODRBT0FEQT09Cg=='
const DATA = Buffer.from('hello\n')

test('a signature is accepted only for its file, its key and its version', () => {
  expect(() => checkSignature(DATA, SIG, PUB, '0.9.0')).not.toThrow()
  expect(() => checkSignature(Buffer.from('hellO\n'), SIG, PUB, '0.9.0')).toThrow('does not fit')
  expect(() => checkSignature(DATA, SIG, PUB, '1.0.0')).toThrow('does not name version 1.0.0')
  const own = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).plugins.updater
  expect(() => checkSignature(DATA, SIG, own.pubkey, '0.9.0')).toThrow('another key')
  // a version written in afterwards
  const forged = Buffer.from(Buffer.from(SIG, 'base64').toString().replace('version:0.9.0', 'version:1.0.0')).toString('base64')
  expect(() => checkSignature(DATA, forged, PUB, '1.0.0')).toThrow('comment')
  expect(own.requireSignedVersion).toBe(true)
})
test('latest.json names a file and a signature for every system', () => {
  const sigs = Object.fromEntries(Object.keys(parts('1.2.3')).map(f => [f, `sig of ${f}`])), j = latestJson('1.2.3', sigs, new Date(0))
  expect(j).toMatchObject({ version: '1.2.3', pub_date: '1970-01-01T00:00:00.000Z' })
  expect(Object.keys(j.platforms).sort()).toEqual(['darwin-aarch64', 'darwin-aarch64-app', 'darwin-x86_64', 'darwin-x86_64-app', 'linux-x86_64', 'linux-x86_64-appimage', 'linux-x86_64-deb', 'windows-x86_64', 'windows-x86_64-nsis'])
  expect(j.platforms['windows-x86_64']).toEqual({ signature: 'sig of tab.editor_1.2.3_x64-setup.exe', url: 'https://github.com/0gulcandogann/tab-editor/releases/download/v1.2.3/tab.editor_1.2.3_x64-setup.exe' })
})
test('the workflows use only pinned actions, and the signing key only in the job that builds nothing', () => {
  for (const f of ['ci', 'desktop']) {
    const y = readFileSync(`.github/workflows/${f}.yml`, 'utf8')
    for (const [, ref] of y.matchAll(/uses: \S+@(\S+)/g)) expect(ref).toMatch(/^[0-9a-f]{40}$/)
  }
  const [build, release] = readFileSync('.github/workflows/desktop.yml', 'utf8').split(/\r?\n  release:\r?\n/)
  expect(build).not.toContain('secrets.'); expect(release).toContain('secrets.TAURI_SIGNING_PRIVATE_KEY'); expect(release).not.toContain('tauri build')
})
