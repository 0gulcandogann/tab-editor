// @vitest-environment jsdom
import { mountApp } from '../../src/ui/app'

let t = 0
function press(key: string, mods: { ctrlKey?: boolean; shiftKey?: boolean } = {}) {
  t += 1000
  document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods }))
}

let current: { destroy(): void } | null = null
function mount() {
  current?.destroy()
  document.body.innerHTML = ''
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  const root = document.createElement('div')
  document.body.append(root)
  const app = mountApp(root)
  current = app
  return { root, app }
}

afterEach(() => document.body.replaceChildren())

test('renders the shell: brand, sections, plugins, status', () => {
  const { root } = mount()
  expect(root.querySelector('.brand')?.textContent).toBe('tab.editor')
  expect(root.querySelector('.side')?.textContent).toContain('Riff 1')
  expect(root.querySelectorAll('.plug')).toHaveLength(3)
  expect(root.querySelector('.status .pos')?.textContent).toBe('bar 1 · beat 1 · string 1')
  expect(root.querySelector('svg.tab')).not.toBeNull()
})

test('typing "5" then ArrowRight then "7" shows both frets and status updates', () => {
  const { root } = mount()
  press('5'); press('ArrowRight'); press('7')
  const html = root.innerHTML
  expect(html).toContain('>5<')
  expect(html).toContain('>7<')
  expect(root.querySelector('.status .pos')?.textContent).toBe('bar 1 · beat 2 · string 1')
})

test('Ctrl+Z undoes the last fret; Ctrl+Y redoes it', () => {
  const { root } = mount()
  press('5'); press('ArrowRight'); press('7')
  press('z', { ctrlKey: true })
  expect(root.innerHTML).not.toContain('>7<')
  expect(root.innerHTML).toContain('>5<')
  press('y', { ctrlKey: true })
  expect(root.innerHTML).toContain('>7<')
})

test('handled keys are prevented, unhandled are not', () => {
  mount()
  const a = new KeyboardEvent('keydown', { key: '3', cancelable: true, bubbles: true })
  document.dispatchEvent(a)
  expect(a.defaultPrevented).toBe(true)
  const b = new KeyboardEvent('keydown', { key: 'F5', cancelable: true, bubbles: true })
  document.dispatchEvent(b)
  expect(b.defaultPrevented).toBe(false)
})

test('destroy fully detaches: a remount on the same root is not overwritten by the old app', () => {
  const { root, app: first } = mount()
  first.destroy()
  root.innerHTML = ''
  const second = mountApp(root)
  current = second
  ;(root.querySelector('[data-key="-"]') as HTMLButtonElement).click()
  expect(second.store.get().measures[0]!.voices[0]!.beats[0]!.duration.value).toBe(8)
  expect(first.store.get().measures[0]!.voices[0]!.beats[0]!.duration.value).toBe(4)
  first.store.apply([{ type: 'setNote', measureId: first.store.get().measures[0]!.id, beat: 0, string: 0, fret: 9 }])
  expect(root.innerHTML).not.toContain('>9<')
})

test('a two-digit fret is undone in one step', () => {
  const { app } = mount()
  press('1'); press('2')
  expect(app.store.get().measures[0]!.voices[0]!.beats[0]!.notes).toEqual([{ string: 0, fret: 12 }])
  press('z', { ctrlKey: true })
  expect(app.store.get().measures[0]!.voices[0]!.beats[0]!.rest).toBe(true)
})

test('cursor stays visible after undoing an inserted beat', () => {
  const { root } = mount()
  press('ArrowRight')
  press('z', { ctrlKey: true })
  expect(root.querySelector('.status .pos')?.textContent).toBe('bar 1 · beat 1 · string 1')
  expect(root.innerHTML).toContain('class="t-cur"')
})

test('toolbar and theme buttons do not take focus on mousedown (so Space cannot re-click them)', () => {
  const { root } = mount()
  for (const sel of ['[data-key="p"]', '[data-action="theme"]']) {
    const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    root.querySelector(sel)!.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
  }
})

test('theme toggle switches data-theme and stores it', () => {
  const { root } = mount()
  expect(document.documentElement.dataset.theme).toBe('light')
  ;(root.querySelector('[data-action="theme"]') as HTMLButtonElement).click()
  expect(document.documentElement.dataset.theme).toBe('dark')
  expect(localStorage.getItem('tab-editor.theme')).toBe('dark')
})

test('tuning select applies setTuning and keeps frets', () => {
  const { root, app } = mount()
  press('3')
  const sel = root.querySelector('select[data-action="tuning"]') as HTMLSelectElement
  sel.value = 'Drop C'
  sel.dispatchEvent(new Event('change', { bubbles: true }))
  expect(app.store.get().tuning).toEqual([62, 57, 53, 48, 43, 36])
  expect(root.innerHTML).toContain('>3<')
})

test('key select applies setKeySignature and draws two sharps for D', () => {
  const { root, app } = mount()
  const sel = root.querySelector('select[data-action="key"]') as HTMLSelectElement
  expect([...sel.options].map(o => o.textContent)).toEqual(['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'])
  expect(sel.value).toBe('0')
  sel.value = '2'
  sel.dispatchEvent(new Event('change', { bubbles: true }))
  expect(app.store.get().keySignature).toBe(2)
  expect(root.innerHTML.split('class="n-acc n-keysig"').length - 1).toBe(2)
  app.store.undo()
  expect(sel.value).toBe('0')
})

test('keys typed into the tuning select are not treated as tab entry', () => {
  const { root, app } = mount()
  const sel = root.querySelector('select[data-action="tuning"]') as HTMLSelectElement
  sel.dispatchEvent(new KeyboardEvent('keydown', { key: '5', bubbles: true, cancelable: true }))
  expect(app.store.canUndo()).toBe(false)
})

test('toolbar button does the same as its key', () => {
  const { app, root } = mount()
  ;(root.querySelector('[data-key="-"]') as HTMLButtonElement).click()
  expect(app.store.get().measures[0]!.voices[0]!.beats[0]!.duration.value).toBe(8)
})
