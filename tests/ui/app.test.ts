// @vitest-environment jsdom
import { mountApp } from '../../src/ui/app'
import { layoutTab, tabTop, TAB } from '../../src/render/tabLayout'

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
  // only real plugin panels: no placeholder cards for features that do not exist
  expect(root.querySelectorAll('.plugins .plug:not(.panel)')).toHaveLength(0)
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

test('toolbar and panel buttons do not take focus on mousedown (so Space cannot re-click them)', () => {
  const { root } = mount()
  for (const sel of ['[data-key="p"]', '[data-panel-toggle="left"]']) {
    const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    root.querySelector(sel)!.dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
  }
})

test('the theme choice in Settings switches data-theme and stores it', () => {
  const { root } = mount()
  expect(document.documentElement.dataset.theme).toBe('light')
  // only in Settings, not in the top bar as well
  expect(root.querySelector('.topbar [data-action="theme"]')).toBeNull()
  ;(root.querySelector('[data-action="settings"]') as HTMLButtonElement).click()
  const dark = root.querySelector<HTMLInputElement>('.seg input[value="dark"]')!
  dark.checked = true; dark.dispatchEvent(new Event('change'))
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

test('time select sets 7/8 at the cursor measure and follows the cursor', () => {
  const { root, app } = mount()
  const sel = root.querySelector('select[data-action="time"]') as HTMLSelectElement
  expect(sel.value).toBe('4/4')
  press('Enter', { ctrlKey: true }) // bar 2
  sel.value = '7/8'
  sel.dispatchEvent(new Event('change', { bubbles: true }))
  const s = app.store.get()
  expect(s.measures.find(m => m.id === s.sections[0]!.measureIds[1])!.timeSignature).toEqual({ num: 7, den: 8 })
  expect(sel.value).toBe('7/8')
  press('ArrowLeft', { ctrlKey: true })
  expect(sel.value).toBe('4/4')
})

test('time other… accepts 11/16 and rejects 4/3', () => {
  const { root, app } = mount()
  const sel = root.querySelector('select[data-action="time"]') as HTMLSelectElement
  sel.value = 'other'
  sel.dispatchEvent(new Event('change', { bubbles: true }))
  let input = root.querySelector<HTMLInputElement>('input[data-role="time-input"]')!
  input.value = '4/3'
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  expect(input.getAttribute('aria-invalid')).toBe('true')
  expect(root.querySelector('input[data-role="time-input"]')).not.toBeNull()
  input.value = '11/16'
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  expect(app.store.get().measures[0]!.timeSignature).toEqual({ num: 11, den: 16 })
  expect(root.querySelector('input[data-role="time-input"]')).toBeNull()
  const sel2 = root.querySelector('select[data-action="time"]') as HTMLSelectElement
  expect(sel2.value).toBe('11/16')
  sel2.value = 'other'
  sel2.dispatchEvent(new Event('change', { bubbles: true }))
  input = root.querySelector<HTMLInputElement>('input[data-role="time-input"]')!
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(root.querySelector('input[data-role="time-input"]')).toBeNull()
  expect(app.store.get().measures[0]!.timeSignature).toEqual({ num: 11, den: 16 })
})

test('removing the placement under the cursor keeps the cursor valid and keys still work', () => {
  const { root, app } = mount()
  const sec = app.store.get().sections[0]!.id
  app.store.apply([
    { type: 'addSection', sectionId: 'V', name: 'Verse', measureId: 'V1', placementId: 'PV', at: 1 },
    { type: 'addMeasure', sectionId: 'V', at: 1, measureId: 'V2' },
  ])
  press('ArrowRight', { ctrlKey: true }); press('ArrowRight', { ctrlKey: true }) // bar 3 = Verse m2
  ;(root.querySelector('.sec[data-placement="PV"] [data-op="remove"]') as HTMLElement).click()
  expect(root.querySelector('.status .pos')!.textContent).toMatch(/^bar 1 ·/)
  press('5')
  expect(app.store.get().measures.find(m => m.id === app.store.get().sections.find(s => s.id === sec)!.measureIds[0])!.voices[0]!.beats[0]!.notes[0]!.fret).toBe(5)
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

/** Ctrl+key; for V it acts like a browser: the keydown, then (unless cancelled) a paste event. */
function ctrlKey(k: string) {
  const down = new KeyboardEvent('keydown', { key: k, ctrlKey: true, bubbles: true, cancelable: true })
  document.dispatchEvent(down)
  if (k === 'v' && !down.defaultPrevented) {
    ;(document.activeElement ?? document.body).dispatchEvent(new Event('paste', { bubbles: true, cancelable: true }))
  }
  return down
}
const barCount = (root: HTMLElement) => root.querySelectorAll('svg.tab .t-bar').length
function typeBars(n: number) {
  // n bars with fret i+1 on the first beat
  for (let i = 0; i < n; i++) {
    if (i > 0) ctrlKey('Enter')
    press(String(i + 1))
  }
}
const firstFrets = (root: HTMLElement) => [...root.querySelectorAll('svg.tab .t-num, svg.tab .t-curtxt')].map(e => e.textContent)

test('Ctrl+C then Ctrl+V pastes the bars after the cursor; paste twice works', () => {
  const { root } = mount()
  typeBars(2)
  ctrlKey('ArrowLeft')
  press('ArrowRight', { shiftKey: true })
  ctrlKey('c')
  ctrlKey('ArrowRight')
  ctrlKey('v')
  ctrlKey('v')
  expect(firstFrets(root)).toEqual(['1', '2', '1', '2', '1', '2'])
  expect(root.querySelector('.status .pos')!.textContent).toMatch(/^bar 6 ·/)
})

test('Ctrl+X removes the bars and Ctrl+V puts them back elsewhere; one undo per action', () => {
  const { root } = mount()
  typeBars(3)
  ctrlKey('ArrowLeft'); ctrlKey('ArrowLeft') // bar 1
  press('ArrowRight', { shiftKey: true }); press('ArrowLeft', { shiftKey: true }) // bar 1 alone
  ctrlKey('x')
  expect(firstFrets(root)).toEqual(['2', '3'])
  ctrlKey('ArrowRight')
  ctrlKey('v')
  expect(firstFrets(root)).toEqual(['2', '3', '1'])
  ctrlKey('z')
  expect(firstFrets(root)).toEqual(['2', '3'])
  ctrlKey('z')
  expect(firstFrets(root)).toEqual(['1', '2', '3'])
})

test('status shows "3 bars selected"', () => {
  const { root } = mount()
  typeBars(3)
  ctrlKey('a')
  expect(root.querySelector('.status .pos')!.textContent).toContain('3 bars selected')
  press('Escape')
  expect(root.querySelector('.status .pos')!.textContent).not.toContain('selected')
})

test('undo that removes measures drops an invalid selection', () => {
  const { root } = mount()
  typeBars(3)
  press('ArrowLeft', { shiftKey: true }) // anchor bar 3, cursor bar 2
  expect(root.querySelector('.status .pos')!.textContent).toContain('2 bars selected')
  for (let i = 0; i < 10; i++) ctrlKey('z') // back to one bar: the anchor points past it
  expect(root.querySelector('.status .pos')!.textContent).not.toContain('selected')
  expect(barCount(root)).toBeGreaterThan(0)
})

test('undo/redo and a sidebar jump clear the selection', () => {
  const { root } = mount()
  typeBars(3)
  const pos = () => root.querySelector('.status .pos')!.textContent
  ctrlKey('a')
  ctrlKey('z')
  expect(pos()).not.toContain('selected')
  ctrlKey('a')
  ctrlKey('y')
  expect(pos()).not.toContain('selected')
  ctrlKey('a')
  ;(root.querySelector('.sec .sec-name') as HTMLElement).click()
  expect(pos()).not.toContain('selected')
})

test('Ctrl+V is not cancelled on keydown, so a paste the page did not take still pastes bars', () => {
  const { root } = mount()
  typeBars(2)
  ctrlKey('ArrowLeft')
  press('ArrowRight', { shiftKey: true })
  ctrlKey('c')
  ctrlKey('ArrowRight')
  const down = ctrlKey('v')
  expect(down.defaultPrevented).toBe(false)
  expect(firstFrets(root)).toEqual(['1', '2', '1', '2'])
})

test('a paste that something else already took (an image for a panel) does not paste bars', () => {
  const { root } = mount()
  typeBars(2)
  ctrlKey('ArrowLeft')
  press('ArrowRight', { shiftKey: true })
  ctrlKey('c')
  ctrlKey('ArrowRight')
  const take = (e: Event) => e.preventDefault()
  window.addEventListener('paste', take, { capture: true })
  try {
    ctrlKey('v')
  } finally {
    window.removeEventListener('paste', take, { capture: true })
  }
  expect(firstFrets(root)).toEqual(['1', '2'])
})

test('the bend button shows the amount of the cursor note; ghost, let ring and harmonic buttons exist', () => {
  const { root } = mount()
  const bendBtn = () => root.querySelector<HTMLButtonElement>('.toolbar [data-key="b"]')!.textContent
  expect(bendBtn()).toBe('b bend')
  press('7')
  press('b'); expect(bendBtn()).toBe('b full')
  press('b'); expect(bendBtn()).toBe('b ½')
  for (const k of ['g', 'i', 'n']) expect(root.querySelector(`.toolbar [data-key="${k}"]`)).not.toBeNull()
})

function clickTab(root: HTMLElement, x: number, y: number, mods: MouseEventInit = {}) {
  root.querySelector('svg.tab')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, ...mods }))
}
const pos = (root: HTMLElement) => root.querySelector('.status .pos')!.textContent

test('clicking a string moves the cursor there and typing writes on it', () => {
  const { root, app } = mount()
  const layout = layoutTab(app.store.get(), 900, { slots: true })
  const sys = layout.systems[0]!, bb = sys.beats[0]!
  clickTab(root, bb.x, tabTop(sys) + 2 * TAB.stringGap)
  expect(pos(root)).toBe('bar 1 · beat 1 · string 3')
  press('7')
  expect(app.store.get().measures[0]!.voices[0]!.beats[0]!.notes).toEqual([{ string: 2, fret: 7 }])
})

test('shift+click selects bars, a plain click drops the selection, a right click keeps it', () => {
  const { root, app } = mount()
  typeBars(3)
  const layout = layoutTab(app.store.get(), 900, { slots: true })
  const beatOf = (ref: number) => {
    const sys = layout.systems.find(s => s.beats.some(b => b.ref === ref))!
    return { x: sys.beats.find(b => b.ref === ref)!.x, y: tabTop(sys) }
  }
  clickTab(root, beatOf(0).x, beatOf(0).y)
  clickTab(root, beatOf(2).x, beatOf(2).y, { shiftKey: true })
  expect(pos(root)).toContain('3 bars selected')
  clickTab(root, beatOf(1).x, beatOf(1).y, { button: 2 })
  expect(pos(root)).toContain('3 bars selected')
  clickTab(root, beatOf(1).x, beatOf(1).y) // inside the selection it might be the start of a drag
  window.dispatchEvent(new MouseEvent('mouseup', { button: 0, clientX: beatOf(1).x, clientY: beatOf(1).y }))
  expect(pos(root)).toBe('bar 2 · beat 1 · string 1')
})

test('the side panels are closed and opened from the top bar, the keyboard and the palette', () => {
  const { root } = mount()
  const btn = (side: string) => root.querySelector<HTMLButtonElement>(`[data-panel-toggle="${side}"]`)!
  const side = root.querySelector<HTMLElement>('.side')!, plugins = root.querySelector<HTMLElement>('.plugins')!
  expect(btn('left').getAttribute('aria-expanded')).toBe('true')
  btn('left').click()
  expect(side.hidden).toBe(true)
  expect(btn('left').getAttribute('aria-expanded')).toBe('false')
  expect(btn('left').title).toBe('Show sections (Ctrl+B)')
  press('5') // the keys still go to the song
  expect(root.innerHTML).toContain('>5<')
  press('b', { ctrlKey: true })
  expect(side.hidden).toBe(false)
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, altKey: true, bubbles: true, cancelable: true }))
  expect(plugins.hidden).toBe(true)
  btn('right').click()
  expect(plugins.hidden).toBe(false)
  expect(btn('right').title).toBe('Hide plugins (Ctrl+Alt+B)')
  press('k', { ctrlKey: true })
  expect(root.textContent).toContain('Show or hide sections')
})

describe('the page follows the cursor', () => {
  /** jsdom has no layout: the pane is 600 high, the score starts 100 below its top and moves with the scrolling */
  function tall() {
    const m = mount(), main = m.root.querySelector<HTMLElement>('.scroll')!
    let top = 0
    Object.defineProperty(main, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => { top = Math.max(0, v) } })
    const box = (t: number, h: number) => ({ top: t, bottom: t + h, height: h, left: 0, right: 900, width: 900, x: 0, y: t, toJSON: () => '' })
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this === main ? box(50, 600) : this.matches('svg.tab') ? box(150 - top, 5000) : box(0, 0)
    })
    // two sections of 40 bars: several lines each
    m.app.store.apply([{ type: 'addSection', name: 'Solo', sectionId: 's2', placementId: 'p2', measureId: 'm2', at: 1 }])
    for (const sectionId of [m.app.store.get().sections[0]!.id, 's2']) for (let i = 0; i < 39; i++) {
      m.app.store.apply([{ type: 'addMeasure', sectionId, at: 1, measureId: `${sectionId}-${i}` }])
    }
    return { ...m, main, scrolled: () => top, sys: (ref: number) => layoutTab(m.app.store.get(), 900, { slots: true }).systems.find(s => s.measures.some(b => b.ref === ref))! }
  }
  afterEach(() => { vi.restoreAllMocks() })

  test('a click on a section brings its first line to the top', () => {
    const { root, scrolled, sys } = tall()
    ;[...root.querySelectorAll<HTMLElement>('.sec-name')].find(s => s.textContent === 'Solo')!.click()
    expect(sys(40).y).toBeGreaterThan(400)
    expect(scrolled()).toBeCloseTo(sys(40).y + 100 - 16, 0)
    // the first section shows from the very top, with the toolbar
    root.querySelector<HTMLElement>('.sec-name')!.click()
    expect(scrolled()).toBe(0)
  })

  test('moving down by keys scrolls just enough, moving inside the view does not scroll', () => {
    const { main, scrolled, sys } = tall()
    press('ArrowRight', { ctrlKey: true })
    expect(scrolled()).toBe(0)
    let n = 1
    while (sys(n) === sys(0) || sys(n).y === sys(0).y) { press('ArrowRight', { ctrlKey: true }); n++ }
    const s = sys(n)
    expect(100 + s.y - scrolled()).toBeGreaterThanOrEqual(0)
    expect(scrolled()).toBeGreaterThan(0)
    // scrolled away by hand: typing comes back to the cursor, a panel that opens does not
    main.scrollTop = 3000
    document.querySelector<HTMLButtonElement>('[data-panel-toggle="right"]')!.click()
    expect(scrolled()).toBe(3000)
    press('5')
    expect(scrolled()).toBeLessThan(1000)
  })
})

test('the toolbar shows what the note under the cursor has, and the length as the note it is', () => {
  const { root } = mount()
  const on = () => [...root.querySelectorAll<HTMLElement>('.tool[aria-pressed="true"]')].map(b => b.dataset.key)
  const press = (key: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  const length = () => root.querySelector<HTMLElement>('[data-role="duration"]')!
  expect(on()).toEqual(['r']) // an empty bar is a rest
  press('5'); press('p'); press('h'); press('v')
  expect(on()).toEqual(['p', 'h', 'v'])
  // a quarter note has a stem and no flag, an eighth has one
  expect(length().textContent).toBe('1/4'); expect(length().querySelectorAll('.flag')).toHaveLength(0)
  press('=') ; press('-'); press('-')
  expect(length().textContent).toBe('1/8'); expect(length().querySelectorAll('.flag')).toHaveLength(1)
  press('.'); expect(on()).toContain('.')
  expect(root.querySelector<HTMLElement>('.tool[data-key="p"]')!.title).toBe('Palm mute (P)')
})
