// @vitest-environment jsdom
import { mountApp, type App } from '../../src/ui/app'
import { layoutTab, TAB, tabTop } from '../../src/render/tabLayout'

let app: App, root: HTMLElement, time = 0
beforeEach(() => { localStorage.clear(); document.body.innerHTML = ''; root = document.createElement('div'); document.body.append(root); app = mountApp(root) })
afterEach(() => app.destroy())
const key = (k: string, o: KeyboardEventInit = {}) => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))
const paste = () => document.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true }))
const layout = () => layoutTab(app.store.get(), 900, { slots: true })
/** where a beat is on a string (0-5) */
const at = (ref: number, beat: number, string = 0) => { const sys = layout().systems.find(s => s.beats.some(b => b.ref === ref))!; return { x: sys.beats.find(b => b.ref === ref && b.beat === beat)!.x, y: tabTop(sys) + string * TAB.stringGap } }
const slot = (ref: number, string = 0) => { const sys = layout().systems.find(s => s.measures.some(m => m.ref === ref))!; return { x: sys.measures.find(m => m.ref === ref)!.slot!.x, y: tabTop(sys) + string * TAB.stringGap } }
type P = { x: number; y: number }
function mouse(type: string, p: P, o: MouseEventInit = {}, el: EventTarget = root.querySelector('svg.tab')!) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'mouseup' ? 0 : 1, clientX: p.x, clientY: p.y, ...o })
  Object.defineProperty(e, 'timeStamp', { value: time }); el.dispatchEvent(e); return e
}
const click = (p: P, o: MouseEventInit = {}) => { time += 1000; mouse('mousedown', p, o); mouse('mouseup', p, o) }
const twice = (p: P) => { click(p); time += 100; mouse('mousedown', p); mouse('mouseup', p) }
const drag = (a: P, b: P, o: MouseEventInit = {}) => { time += 1000; mouse('mousedown', a, o); mouse('mousemove', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, o); mouse('mousemove', b, o); mouse('mouseup', b, o) }
const right = (p: P) => mouse('contextmenu', p, { button: 2, buttons: 2 })
const menu = (label: string) => [...root.querySelectorAll<HTMLButtonElement>('.ctx button')].find(b => b.firstChild?.textContent?.startsWith(label))!
const show = () => app.store.get().measures.map(m => m.voices[0]!.beats.map(b => (b.rest ? 'r' : b.notes.map(n => `${n.fret}@${n.string}`).join('+'))).join(' '))
const pos = () => root.querySelector('.pos')!.textContent
/** one bar: a power chord, then 5 7 9 */
function riff() { click(at(0, 0, 5)); key('0'); key('ArrowUp'); key('2'); for (const f of ['5', '7', '9']) { key('ArrowRight'); key(f) } }

test('the chord under the cursor is copied and pasted with a click between', () => {
  riff(); expect(show()).toEqual(['2@4+0@5 5@4 7@4 9@4'])
  click(at(0, 0, 3)); key('c', { ctrlKey: true }); click(at(0, 2, 1)); paste()
  expect(show()).toEqual(['2@4+0@5 5@4 2@4+0@5 9@4'])
  // again: it goes on behind, and one undo takes one paste back
  paste(); expect(show()).toEqual(['2@4+0@5 5@4 2@4+0@5 2@4+0@5'])
  key('z', { ctrlKey: true }); expect(show()).toEqual(['2@4+0@5 5@4 2@4+0@5 9@4'])
  click(at(0, 1)); key('x', { ctrlKey: true }); expect(show()).toEqual(['2@4+0@5 r 2@4+0@5 9@4'])
})
test('a click on the + adds a beat on that string, in a full song a bar; a double click opens the frets', () => {
  click(at(0, 0, 2)); key('5')
  click(slot(0, 3)); expect(show()).toEqual(['5@2 r']); expect(pos()).toBe('bar 1 · beat 2 · string 4')
  key('7'); click(slot(0)); click(slot(0)); expect(show()).toEqual(['5@2 7@3 r r'])
  click(slot(0, 1)); expect(show()).toEqual(['5@2 7@3 r r', 'r']); expect(pos()).toBe('bar 2 · beat 1 · string 2')
  twice(at(1, 0, 4)); const frets = [...root.querySelectorAll<HTMLButtonElement>('.frets button')]
  expect(frets.slice(0, 25).map(b => b.textContent)).toEqual(Array.from({ length: 25 }, (_, i) => String(i)))
  frets[12]!.click(); expect(show()[1]).toBe('12@4'); expect(root.querySelector('.frets')).toBeNull()
})
test('dragging selects beats; a tool, Delete and the status are for all of them', () => {
  riff(); drag(at(0, 1, 0), at(0, 3, 0))
  expect(pos()).toBe('bar 1 · beat 4 · string 1 · 3 beats selected')
  root.querySelector<HTMLButtonElement>('.tool[data-key="p"]')!.click()
  expect(app.store.get().measures[0]!.voices[0]!.beats.map(b => !!b.palmMute)).toEqual([false, true, true, true]); expect(pos()).toContain('3 beats')
  key('Delete'); expect(show()).toEqual(['2@4+0@5 r r r'])
  click(at(0, 0)); expect(pos()).not.toContain('selected')
})
test('selected beats are carried elsewhere, with Ctrl a copy; Escape lets go', () => {
  riff(); drag(at(0, 0, 0), at(0, 1, 0)); drag(at(0, 0, 0), at(0, 2, 0))
  expect(show()).toEqual(['r r 2@4+0@5 5@4']); expect(pos()).toContain('2 beats selected')
  key('z', { ctrlKey: true }); expect(show()).toEqual(['2@4+0@5 5@4 7@4 9@4'])
  drag(at(0, 0, 0), at(0, 3, 0), { ctrlKey: true }); expect(show()).toEqual(['2@4+0@5 5@4 7@4 2@4+0@5'])
  time += 1000; mouse('mousedown', at(0, 3), {}); mouse('mousemove', at(0, 1)); key('Escape'); mouse('mouseup', at(0, 1))
  expect(show()).toEqual(['2@4+0@5 5@4 7@4 2@4+0@5'])
})
test('a number is dragged to another string', () => {
  riff(); drag(at(0, 1, 4), at(0, 1, 2)); expect(show()).toEqual(['2@4+0@5 5@2 7@4 9@4']); expect(pos()).toContain('string 3')
  drag(at(0, 2, 4), at(0, 2, 5), { shiftKey: false }); expect(show()[0]).toContain('7@5')
})
test('the right-click menu: on the beat, on the selection, and closed by a click elsewhere', () => {
  riff(); expect(right(at(0, 1, 4)).defaultPrevented).toBe(true); expect(pos()).toContain('beat 2')
  expect(menu('Paste').disabled).toBe(true); menu('Copy beat').click(); expect(root.querySelector('.ctx')).toBeNull()
  right(at(0, 3, 0)); menu('Paste beat').click(); expect(show()).toEqual(['2@4+0@5 5@4 7@4 5@4'])
  right(at(0, 0)); menu('Insert a beat before').click(); expect(show()[0]).toBe('r 2@4+0@5 5@4 7@4 5@4')
  drag(at(0, 1, 0), at(0, 2, 0)); right(at(0, 2)); menu('Delete 2 beats').click(); expect(show()[0]).toBe('r 7@4 5@4')
  right(at(0, 1)); root.querySelector<HTMLButtonElement>('.ctx-lengths [title="1/8"]')!.click(); expect(app.store.get().measures[0]!.voices[0]!.beats.map(b => b.duration.value)).toEqual([4, 8, 4])
  right(at(0, 1)); mouse('mousedown', { x: 1, y: 1 }, {}, document.body); expect(root.querySelector('.ctx')).toBeNull()
  // a key closes it and still reaches the song
  right(at(0, 1, 4)); key('3'); expect(root.querySelector('.ctx')).toBeNull(); expect(show()[0]).toBe('r 3@4 5@4')
  right(at(0, 1)); menu('Select this bar').click(); expect(pos()).toContain('1 bar selected')
})
test('Alt and the wheel change the fret, as one step to undo; the bar number selects the bar', () => {
  riff(); const before = show()
  const wheel = (dy: number) => { const p = at(0, 1, 4); root.querySelector('svg.tab')!.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, altKey: true, deltaY: dy, clientX: p.x, clientY: p.y })) }
  wheel(-1); wheel(-1); expect(show()[0]).toBe('2@4+0@5 7@4 7@4 9@4'); key('z', { ctrlKey: true }); expect(show()).toEqual(before)
  mouse('mousedown', { x: 0, y: 0 }, {}, root.querySelector('.n-measure')!); expect(pos()).toContain('1 bar selected')
})
test('Ctrl+V pastes once, whether or not the browser sends a paste event', async () => {
  riff(); click(at(0, 1)); key('c', { ctrlKey: true }); click(at(0, 2))
  key('v', { ctrlKey: true }); paste(); await new Promise(r => setTimeout(r, 300))
  expect(show()).toEqual(['2@4+0@5 5@4 5@4 9@4'])
  click(at(0, 0)); key('v', { ctrlKey: true }); await new Promise(r => setTimeout(r, 300))
  expect(show()).toEqual(['5@4 5@4 5@4 9@4'])
})
