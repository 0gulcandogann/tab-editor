// @vitest-environment jsdom
import { TUNINGS } from '../../src/core/tuning'
import { mountApp } from '../../src/ui/app'
import { keepTuning, nameOfTuning, ownTunings, tuningByName } from '../../src/ui/tunings'

let app: ReturnType<typeof mountApp> | null = null
function mount() {
  app?.destroy()
  const root = document.createElement('div')
  document.body.replaceChildren(root)
  app = mountApp(root)
  const sel = root.querySelector<HTMLSelectElement>('select[data-action="tuning"]')!
  return { root, app, sel, pick: (v: string) => { sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })) }, dlg: () => root.querySelector<HTMLElement>('.tuning-dialog') }
}
beforeEach(() => localStorage.clear())
afterAll(() => app?.destroy())
const click = (el: Element | null | undefined) => (el as HTMLElement).click()
const note = (key: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))

test('presets of any number of strings can be chosen', () => {
  const m = mount()
  m.pick('8 strings, drop E')
  expect(m.app.store.get().tuning).toEqual(TUNINGS['8 strings, drop E'])
  m.pick('Bass')
  expect(m.app.store.get().tuning).toHaveLength(4)
  expect(m.sel.value).toBe('Bass')
})
test('fewer strings are refused while notes stand on the others, and the list shows the tuning the song has', () => {
  const m = mount()
  for (let i = 0; i < 5; i++) note('ArrowDown')
  note('3')
  m.pick('Bass')
  expect(m.app.store.get().tuning).toHaveLength(6)
  expect(m.root.querySelector('.toast')!.textContent).toContain('There are notes on string 6')
  expect(m.sel.value).toBe('Standard E')
})
test('a tuning of one\'s own is used, kept under its name, offered again and can be forgotten', () => {
  const m = mount()
  m.pick('+own')
  click(m.dlg()!.querySelector('input[value="7"]'))
  expect(m.dlg()!.querySelectorAll('.tune-string')).toHaveLength(7)
  click(m.dlg()!.querySelector('[aria-label="String 7 a semitone lower"]'))
  m.dlg()!.querySelector<HTMLInputElement>('#tune-name')!.value = '<i>Low</i>'
  click(m.dlg()!.querySelector('[data-action="use"]'))
  expect(m.dlg()).toBeNull()
  expect(m.app.store.get().tuning).toEqual([64, 59, 55, 50, 45, 40, 34])
  expect(m.sel.value).toBe('<i>Low</i>')
  expect(m.root.querySelector('i')).toBeNull()
  m.pick('Standard E')
  m.pick('<i>Low</i>')
  expect(m.app.store.get().tuning).toHaveLength(7)
  m.pick('+own')
  click(m.dlg()!.querySelector('[data-action="forget"]'))
  expect(ownTunings(localStorage)).toEqual([])
  // the song keeps it, shown by its notes
  expect(m.app.store.get().tuning).toHaveLength(7)
  expect(m.sel.selectedOptions[0]!.textContent).toBe('A# E A D G B E')
})
test('a name of a preset is refused, and Cancel changes nothing', () => {
  const m = mount()
  m.pick('+own')
  click(m.dlg()!.querySelector('[aria-label="String 1 a semitone lower"]'))
  m.dlg()!.querySelector<HTMLInputElement>('#tune-name')!.value = 'Drop D'
  click(m.dlg()!.querySelector('[data-action="use"]'))
  expect(m.dlg()!.textContent).toContain('already the name of another tuning')
  click(m.dlg()!.querySelector('[data-action="close"]'))
  expect(m.app.store.get().tuning).toEqual(TUNINGS['Standard E'])
})
test('keys typed in the window do not reach the song', () => {
  const m = mount()
  m.pick('+own')
  m.dlg()!.querySelector('button')!.dispatchEvent(new KeyboardEvent('keydown', { key: '5', bubbles: true }))
  expect(m.app.store.get().measures[0]!.voices[0]!.beats[0]!.notes).toEqual([])
})
test('a damaged list of own tunings is ignored', () => {
  for (const bad of ['{', '{}', '[null, {"name":"x","tuning":[1e9]}, {"name":"Drop D","tuning":[1]}, {"name":" ","tuning":[40]}]']) { localStorage.setItem('tab-editor.tunings', bad); expect(ownTunings(localStorage)).toEqual([]) }
  expect(tuningByName(localStorage, 'constructor')).toBeUndefined()
  expect(keepTuning(localStorage, 'x', [40, 35])).toBe(true)
  expect(nameOfTuning(localStorage, [40, 35])).toBe('x')
})
test('the buttons of the new techniques do what their keys do, and light up', () => {
  const m = mount()
  note('7')
  for (const key of ['shift+h', 'shift+n', 'shift+v', 'a', 'm', 'w']) { click(m.root.querySelector(`[data-key="${key}"]`)); expect(m.root.querySelector(`[data-key="${key}"]`)!.getAttribute('aria-pressed'), key).toBe('true') }
  expect(m.app.store.get().measures[0]!.voices[0]!.beats[0]).toMatchObject({ tremolo: 16, whammy: { semitones: -1 }, notes: [{ tap: true, pinch: true, trill: { fret: 9 }, grace: { fret: 5 } }] })
  expect(m.root.querySelector('[data-key="w"]')!.textContent).toBe('∨ -½')
})

test('bars copied from a song with more strings are refused with a reason, and the song still opens', async () => {
  const m = mount(), ctrl = (key: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true })), paste = () => { ctrl('v'); return new Promise(r => setTimeout(r, 300)) }
  m.pick('7 strings, standard')
  for (let i = 0; i < 6; i++) note('ArrowDown')
  note('5')
  for (const bars of [true, false]) {
    note('ArrowDown') // the cursor is on the lowest string again
    if (bars) ctrl('a')
    ctrl('c')
    note('Escape'); note('Delete')
    m.pick('Standard E')
    const before = m.app.store.get()
    await paste()
    expect(m.app.store.get()).toBe(before)
    expect(m.root.querySelector('.toast')!.textContent).toBe('The copied notes need 7 strings; this song has 6.')
    m.app.store.undo(); m.app.store.undo()
    expect(m.app.store.get().tuning).toHaveLength(7)
  }
})
test('the keyboard stays in the tuning window', () => {
  const m = mount()
  m.pick('+own')
  const d = m.dlg()!, checked = d.querySelector<HTMLInputElement>('input:checked')!
  expect(document.activeElement).toBe(checked)
  checked.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }))
  expect(document.activeElement).toBe(d.querySelector('[data-action="use"]'))
  // even with the focus nowhere, the song behind it is left alone
  ;(document.activeElement as HTMLElement).blur()
  note('5')
  expect(m.app.store.get().measures[0]!.voices[0]!.beats[0]!.notes).toEqual([])
  expect(d.tabIndex).toBe(-1)
})
test('fewer strings and back again gives the same strings', () => {
  const m = mount()
  m.pick('Drop C'); m.pick('+own')
  for (const n of ['5', '4', '6']) click(m.dlg()!.querySelector(`input[value="${n}"]`))
  click(m.dlg()!.querySelector('[data-action="use"]'))
  expect(m.app.store.get().tuning).toEqual(TUNINGS['Drop C'])
})
test('any name that is free can be used; a second name for the same strings replaces the first', () => {
  expect(keepTuning(localStorage, 'constructor', [40, 35])).toBe(true)
  expect(tuningByName(localStorage, 'constructor')).toEqual([40, 35])
  expect(keepTuning(localStorage, '+own', [40, 33])).toBe(false)
  expect(keepTuning(localStorage, 'Low', [40, 35])).toBe(true)
  expect(ownTunings(localStorage).map(o => o.name)).toEqual(['Low'])
  expect(keepTuning(localStorage, 'Mine', TUNINGS['Drop D']!)).toBe(true)
  expect(nameOfTuning(localStorage, TUNINGS['Drop D']!)).toBe('Mine')
  for (let i = 0; i < 98; i++) keepTuning(localStorage, `t${i}`, [100, i])
  expect(keepTuning(localStorage, 'one too many', [90])).toBe(false)
})
