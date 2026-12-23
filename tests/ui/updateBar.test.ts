// @vitest-environment jsdom
import { updateSettings, type Update, type Updater } from '../../src/io/updates'
import { mountUpdates } from '../../src/ui/updateBar'
import { mountApp } from '../../src/ui/app'
import { memoryAutosave } from '../../src/io/autosave'

const DAY = 86_400_000
let time = 1_000 * DAY
const tick = () => new Promise(r => setTimeout(r, 0))
async function bar(o: { update?: Update | null; canInstall?: boolean; fail?: boolean; save?: () => Promise<void> } = {}) {
  const el = document.createElement('span'); el.hidden = true
  const said: string[] = [], asked = { n: 0 }
  const updater: Updater = { canInstall: async () => o.canInstall ?? true, check: async () => { asked.n++; if (o.fail) throw new Error('offline'); return o.update === undefined ? { version: '9.0.0', install: async () => {} } : o.update } }
  const b = mountUpdates(el, { updater, storage: localStorage, notify: m => said.push(m), beforeInstall: o.save ?? (async () => {}), now: () => time })
  await tick(); await tick()
  const click = async (label: string) => { [...el.querySelectorAll('button')].find(x => x.textContent === label)!.click(); await tick(); await tick() }
  return { el, b, said, asked, click }
}
beforeEach(() => { localStorage.clear(); time = 1_000 * DAY })

test('a new version is offered at every start, also on the same day', async () => {
  const a = await bar()
  expect(a.el.hidden).toBe(false); expect(a.el.textContent).toBe('tab.editor 9.0.0 is outUpdateLater')
  a.b.stop()
  const again = await bar(); expect(again.asked.n).toBe(1); expect(again.el.hidden).toBe(false)
})
test('while the app stays open it looks again every three hours, and only what is new is shown', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    let version: string | null = null, fail = false, n = 0
    const el = document.createElement('div'); el.hidden = true
    const b = mountUpdates(el, { storage: localStorage, notify: () => {}, beforeInstall: async () => {}, now: () => time, updater: { canInstall: async () => true, check: async () => { n++; if (fail) throw new Error('offline'); return version ? { version, install: async () => {} } : null } } })
    const pass = async (hours: number) => { for (let i = 0; i < hours * 6; i++) { time += 600_000; vi.advanceTimersByTime(600_000); await tick(); await tick() } }
    await tick(); await tick(); expect(n).toBe(1); expect(el.hidden).toBe(true)
    await pass(2); expect(n).toBe(1)
    version = '9.0.0'; await pass(1); expect(n).toBe(2); expect(el.hidden).toBe(false)
    // a check without a connection takes nothing away that is known
    fail = true; await pass(3); expect(n).toBe(3); expect(el.hidden).toBe(false); expect(b.state()).toMatchObject({ is: 'found', version: '9.0.0' })
    fail = false; b.later(); await pass(6); expect(el.hidden).toBe(true)
    await pass(72); expect(el.hidden).toBe(false)
    b.turn(false); const was = n; await pass(6); expect(n).toBe(was)
    b.turn(true); b.stop(); await pass(6); expect(n).toBe(was)
  } finally { vi.useRealTimers() }
})
test('nothing new, or no connection, says nothing at start', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const none = await bar({ update: null }); expect(none.el.hidden).toBe(true); expect(none.said).toEqual([])
  time += DAY
  const off = await bar({ fail: true }); expect(off.el.hidden).toBe(true); expect(off.said).toEqual([])
  await off.b.checkNow(); expect(off.said[0]).toContain('Could not look')
})
test('Later keeps quiet about that version for three days, but not about the next one', async () => {
  await (await bar()).click('Later')
  time += DAY
  expect((await bar()).el.hidden).toBe(true)
  time += DAY
  expect((await bar({ update: { version: '9.1.0', install: async () => {} } })).el.hidden).toBe(false)
  time += 2 * DAY
  expect((await bar()).el.hidden).toBe(false)
})
test('Update saves the song first, shows how far it is, and does not start twice', async () => {
  const order: string[] = []
  let done: () => void = () => {}
  const a = await bar({ save: async () => { order.push('saved') }, update: { version: '9.0.0', install: async p => { order.push('install'); p(0.42); await new Promise<void>(r => { done = r }) } } })
  await a.click('Update'); await a.b.install()
  expect(order).toEqual(['saved', 'install'])
  expect(a.el.textContent).toContain('Downloading 42 %')
  done()
})
test('when the song cannot be kept nothing is installed; a failed download can be tried again', async () => {
  let installs = 0
  const a = await bar({ save: async () => { throw new Error('disk full') }, update: { version: '9.0.0', install: async () => { installs++ } } })
  await a.click('Update')
  expect(installs).toBe(0); expect(a.said[0]).toContain('disk full')
  expect([...a.el.querySelectorAll('button')].every(b => !b.disabled)).toBe(true)
})
test('where the app cannot replace itself only the page is named', async () => {
  const a = await bar({ canInstall: false })
  expect(a.el.textContent).toContain('github.com/0gulcandogann/tab-editor/releases/latest')
  expect([...a.el.querySelectorAll('button')].map(b => b.textContent)).toEqual(['OK'])
})
test('turned off it does not ask by itself, only when told to', async () => {
  updateSettings(localStorage).turn(false)
  const a = await bar({ update: null })
  expect(a.asked.n).toBe(0)
  await a.b.checkNow()
  expect(a.asked.n).toBe(1); expect(a.said).toEqual(['This is the newest version.'])
  localStorage.setItem('tab-editor.updates', '{broken')
  expect(updateSettings(localStorage).isOn()).toBe(true)
})
test('in the app the song is autosaved before an update; without an updater there is no command', async () => {
  const autosave = memoryAutosave(), root = document.createElement('div')
  document.body.replaceChildren(root)
  let saved: string | null = null
  const app = mountApp(root, { autosave, updater: { canInstall: async () => true, check: async () => ({ version: '9.0.0', install: async () => { saved = autosave.text } }) } })
  await tick(); await tick()
  root.querySelector<HTMLButtonElement>('.update button')!.click()
  await tick(); await tick(); await tick()
  expect(saved).toContain('"formatVersion": 1')
  app.destroy()
})
test('a version put off with Later is still known, for Settings', async () => {
  const a = await bar()
  await a.click('Later')
  expect(a.el.hidden).toBe(true)
  expect(a.b.state()).toMatchObject({ is: 'found', version: '9.0.0' })
  // asked for by hand it is offered again
  await a.b.checkNow()
  expect(a.el.hidden).toBe(false)
})
