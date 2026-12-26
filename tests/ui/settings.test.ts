// @vitest-environment jsdom
import { mountApp, type App } from '../../src/ui/app'
import { memoryHistory } from '../../src/io/history'
import { when } from '../../src/ui/settings'
import type { Updater } from '../../src/io/updates'

let app: App | null = null
const wait = (ms = 0) => new Promise(r => setTimeout(r, ms))
function mount(o: Partial<Parameters<typeof mountApp>[1]> = {}, clean = true) {
  app?.destroy(); document.body.innerHTML = ''; if (clean) localStorage.clear()
  const root = document.createElement('div'); document.body.append(root)
  app = mountApp(root, { confirm: () => true, ...o })
  return { root, app, $: <T extends HTMLElement>(s: string) => root.querySelector<T>(s)! }
}
const key = (k: string, o: KeyboardEventInit = {}, on: EventTarget = document) => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }); on.dispatchEvent(e); return e }
const part = (n: string) => document.querySelector<HTMLElement>(`.set-part[data-page="${n}"]`)
const frets = () => app!.store.get().measures.map(m => m.voices[0]!.beats.map(b => b.notes[0]?.fret ?? '-').join()).join('|')
const updater = (version: string | null): Updater => ({ canInstall: async () => true, check: async () => (version ? { version, install: async () => {} } : null) })
afterEach(() => { app?.destroy(); app = null })

test('opens from the gear, the file menu and Ctrl+comma; Escape closes it and gives the focus back', () => {
  const { $ } = mount()
  $('[data-action="settings"]').click(); expect($('.set-head h2').textContent).toBe('Settings'); key('Escape', {}, $('.set-page')); expect($('.settings')).toBeNull()
  $('[data-op="settings"]').click(); expect($('.settings')).not.toBeNull(); $('.set-close').click(); expect($('.settings')).toBeNull()
  expect(key(',', { ctrlKey: true }).defaultPrevented).toBe(true); expect($('.settings')).not.toBeNull()
  // without a desktop app there are no updates and no AI to set
  expect(part('updates')).toBeNull(); expect(part('ai')).toBeNull()
  // everything is on one page
  expect([...document.querySelectorAll('.set-part h3')].map(h => h.textContent)).toEqual(['Look', 'New songs', 'Earlier versions', 'About'])
})
test('keys in Settings do not edit the song', () => {
  const { $ } = mount(); key(',', { ctrlKey: true })
  key('7', {}, part('general')!); key('Backspace', {}, $('.set-page'))
  expect(frets()).toBe('-')
})
test('the theme is chosen here, also as the system has it, each with its picture', () => {
  const { $ } = mount(); key(',', { ctrlKey: true })
  const pick = (v: string) => { const i = $<HTMLInputElement>(`.themes input[value="${v}"]`); i.checked = true; i.dispatchEvent(new Event('change')) }
  pick('dark'); expect(document.documentElement.dataset.theme).toBe('dark')
  pick('system'); expect(document.documentElement.dataset.theme).toBe('light'); expect(localStorage.getItem('tab-editor.theme')).toBe('system')
  expect(document.querySelectorAll('.themes label .art')).toHaveLength(3)
})
test('new songs start in the chosen tuning, the open one stays', () => {
  const { $, app } = mount(); key(',', { ctrlKey: true })
  const s = $<HTMLSelectElement>('.set-tuning select'); s.value = 'Drop D'; s.dispatchEvent(new Event('change'))
  // its strings are drawn, and only the one that changed is plucked
  expect([...document.querySelectorAll('.neck-string b')].map(b => b.textContent).join(' ')).toBe('E B G D A D')
  expect([...document.querySelectorAll('.neck-string')].map(n => n.classList.contains('plucked'))).toEqual([false, false, false, false, false, true])
  expect(app.store.get().tuning.at(-1)).toBe(40)
  $('.set-close').click(); $('[data-op="new"]').click()
  expect(app.store.get().tuning.at(-1)).toBe(38)
})
test('a new version put off with Later waits in Settings, and the gear says so', async () => {
  const { $ } = mount({ updater: updater('9.0.0') }); await wait(5)
  ;[...document.querySelectorAll<HTMLButtonElement>('.update button')].find(b => b.textContent === 'Later')!.click()
  expect($('.update').hidden).toBe(true); expect($('[data-action="settings"]').classList.contains('news')).toBe(true)
  $('[data-action="settings"]').click()
  expect($('.set-status').textContent).toContain('9.0.0 is out'); expect($('.set-status .btn').textContent).toBe('Update now')
})
test('About names the installed version', () => {
  mount({ version: '1.2.3' }); key(',', { ctrlKey: true })
  expect(part('about')!.textContent).toContain('1.2.3')
})
test('Settings look for a new version by themselves when nothing is known, and looking by itself can be turned off', async () => {
  localStorage.clear(); localStorage.setItem('tab-editor.updates', JSON.stringify({ off: false, asked: Date.now() }))
  const { $ } = mount({ updater: updater(null) }, false); await wait(5)
  key(',', { ctrlKey: true }); await wait(5)
  expect($('.set-status').textContent).toContain('This is the newest version')
  $('.switch').click()
  expect(JSON.parse(localStorage.getItem('tab-editor.updates')!).off).toBe(true)
})
test('an earlier version is shown and comes back, and the one it replaced is kept', async () => {
  const history = memoryHistory(), { $, app } = mount({ history, files: { open: async () => null, save: async (_t, name) => ({ name, handle: { path: 'C:/riff.tabe' } }), download: async () => {} } })
  key('5'); key('s', { ctrlKey: true }); await wait(5)
  key('ArrowRight'); key('9'); expect(frets()).toBe('5,9')
  key(',', { ctrlKey: true }); await wait(10)
  expect($('.set-versions button').textContent).toMatch(/Today \d\d:\d\d1 bar, saved/)
  $('.set-version .btn').click()
  expect(frets()).toBe('5'); expect($('.settings')).toBeNull()
  key('z', { ctrlKey: true }); expect(frets()).toBe('5,9')
  await wait(5)
  expect((await history.list('file:C:/riff.tabe')).map(v => v.reason)).toEqual(['before', 'save'])
  expect(app.store.get().measures).toHaveLength(1)
})
test('opening another song keeps the one it replaces, and each has its own list', async () => {
  const history = memoryHistory(), { $ } = mount({ history })
  key('5'); await wait(); $('[data-op="new"]').click(); await wait(5)
  $('[data-op="history"]').click(); await wait(10)
  expect($('.set-empty').textContent).toContain('Nothing yet')
})
test('times are easy to read', () => {
  const now = new Date(2026, 11, 23, 15, 0).getTime()
  expect(when(new Date(2026, 11, 23, 9, 5).getTime(), now)).toBe('Today 09:05')
  expect(when(new Date(2026, 11, 22, 23, 59).getTime(), now)).toBe('Yesterday 23:59')
  expect(when(new Date(2026, 2, 3, 8, 0).getTime(), now)).toBe('3 March 08:00')
  expect(when(new Date(2025, 2, 3, 8, 0).getTime(), now)).toBe('3 March 2025 08:00')
})
