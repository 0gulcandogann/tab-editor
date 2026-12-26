// @vitest-environment jsdom
import { mountApp } from '../../src/ui/app'
import { TUNINGS } from '../../src/core/tuning'

let app: ReturnType<typeof mountApp> | null = null
function mount() {
  app?.destroy()
  const root = document.createElement('div')
  document.body.replaceChildren(root)
  app = mountApp(root)
  return { root, app, $: <T extends HTMLElement>(s: string) => root.querySelector<T>(s)! }
}
beforeEach(() => localStorage.clear())
afterAll(() => app?.destroy())
const down = (el: Element) => { const e = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }); el.dispatchEvent(e); return e }
const key = (k: string, on: EventTarget = document) => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }); on.dispatchEvent(e); return e }
const list = () => document.querySelector<HTMLElement>('.drop'), rows = () => [...document.querySelectorAll<HTMLElement>('.drop-item')], row = (t: string) => rows().find(r => r.firstChild!.textContent === t)!
const frets = () => app!.store.get().measures[0]!.voices[0]!.beats[0]!.notes.length

test('a box opens the app\'s own list, by groups and with the notes, and a click chooses', () => {
  const { $, app } = mount()
  expect(down($('select[data-action="tuning"]')).defaultPrevented).toBe(true) // the system's list stays shut
  expect([...document.querySelectorAll('.drop-head')].map(h => h.textContent)).toEqual(['Guitar', '7 strings', '8 strings', 'Bass'])
  expect(row('Standard E').getAttribute('aria-selected')).toBe('true')
  expect(row('Drop A').textContent).toBe('Drop AA E A D G B E')
  expect(row('Eb Standard').textContent).toBe('Eb StandardEb Ab Db Gb Bb Eb')
  row('Drop A').click()
  expect(app.store.get().tuning).toEqual(TUNINGS['7 strings, drop A'])
  expect(list()).toBeNull()
  // the box itself shows the whole name
  expect($<HTMLSelectElement>('select[data-action="tuning"]').selectedOptions[0]!.textContent).toBe('7 strings, drop A')
})
test('a second press on the box, or one elsewhere, closes it; the words of the box open it too', () => {
  const { $ } = mount(), sel = $('select[data-action="key"]')
  down(sel); expect(list()).not.toBeNull()
  down(sel); expect(list()).toBeNull()
  down($('.brand'))
  down($('label.chip .word')); expect(list()).not.toBeNull()
  down($('.brand')); expect(list()).toBeNull()
})
test('the keyboard opens it, moves, finds by letters and chooses; nothing of it reaches the song', () => {
  const { $, app } = mount(), sel = $<HTMLSelectElement>('select[data-action="key"]')
  sel.focus(); key('Enter', sel)
  expect(document.querySelector('.drop-item.on')!.textContent).toBe('C')
  key('ArrowDown'); key('ArrowDown'); key('Enter')
  expect(app.store.get().keySignature).toBe(2)
  key(' ', sel); key('e'); key('b'); key('Enter')
  expect(app.store.get().keySignature).toBe(-3)
  down(sel); key('5'); key('Escape')
  expect(list()).toBeNull()
  expect(frets()).toBe(0)
  expect(app.store.get().keySignature).toBe(-3)
})
test('it works inside a window, and Escape there closes the list first', () => {
  const { $ } = mount()
  $('[data-action="settings"]').click()
  const sel = $('.set-tuning select')
  down(sel)
  expect(list()!.closest('.settings')).not.toBeNull()
  key('Escape', sel)
  expect(list()).toBeNull()
  expect($('.settings')).not.toBeNull()
  down(sel); row('Drop D').click()
  expect(localStorage.getItem('tab-editor.new-tuning')).toBe('Drop D')
})
test('choosing what is chosen already changes nothing; "Your own…" opens its window', () => {
  const { $, app } = mount(), before = app.store.get()
  down($('select[data-action="tuning"]')); row('Standard E').click()
  expect(app.store.get()).toBe(before)
  down($('select[data-action="tuning"]')); row('Your own…').click()
  expect($('.tuning-dialog')).not.toBeNull()
})
