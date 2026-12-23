/** The mouse in the score: pointing, selecting by dragging, carrying beats and notes about, and where a click adds something. */
import type { Score } from '../core/model'
import { beatAt, beatRange, inRange, moveBeats, noteToString, type Spot } from '../editor/beats'
import type { Edit } from '../core/edits'
import type { Cursor } from '../editor/cursor'
import { hitTest, slotAt } from '../editor/hitTest'
import { collapse, selectedRange } from '../editor/selection'
import { halfBox } from '../render/techniques'
import { TAB, tabTop, type TabLayout } from '../render/tabLayout'

export interface PointerDeps {
  editor: HTMLElement
  scroller: HTMLElement
  score(): Score
  layout(): TabLayout | null
  cursor(): Cursor
  /** shows the cursor there, without scrolling */
  point(c: Cursor): void
  apply(edits: Edit[], c: Cursor): void
  /** a click on a +: a beat at the end of the bar, or a new bar after the last one */
  add(ref: number, string: number, bar: boolean): void
  menu(x: number, y: number, onBeat: boolean): void
  frets(x: number, y: number): void
  /** the wheel with Alt: one fret up or down */
  nudge(by: number): void
  signal: AbortSignal
}
type Hit = Spot & { string: number | null }
type Drag =
  /** pressed on a beat: becomes a selection, or carries the number to another string */
  | { is: 'press' | 'select' | 'string'; x: number; y: number; at: Hit; onNote: boolean; to?: number }
  /** pressed on what is selected (or with Ctrl): carries the beats */
  | { is: 'hold' | 'carry'; x: number; y: number; at: Hit; to?: Hit }

const FAR = 4, TWICE_MS = 400, EDGE = 28

export function mountScorePointer(d: PointerDeps): void {
  const { editor, scroller, signal } = d
  let drag: Drag | null = null, last: { t: number; x: number; y: number } | null = null, scroll: ReturnType<typeof setInterval> | undefined, mouse = { x: 0, y: 0 }
  // the place under the mouse, or where the carried thing will land
  const mark = document.createElement('div')
  mark.className = 'score-mark'
  mark.hidden = true
  scroller.append(mark)

  const inScore = (x: number, y: number) => { const b = editor.querySelector('svg.tab')?.getBoundingClientRect(); return b ? { x: x - b.left, y: y - b.top } : null }
  const hitAt = (x: number, y: number): Hit | null => { const p = inScore(x, y), l = d.layout(); return p && l ? hitTest(l, d.score().tuning.length, p.x, p.y) : null }
  const boxOf = (s: Spot) => { const sys = d.layout()?.systems.find(y => y.beats.some(b => b.ref === s.ref && b.beat === s.beat)); const b = sys?.beats.find(o => o.ref === s.ref && o.beat === s.beat); return sys && b ? { sys, b } : null }
  function show(s: Spot, string: number | null, cls: string) {
    const o = boxOf(s), svg = editor.querySelector('svg.tab')
    if (!o || !svg) { mark.hidden = true; return }
    const a = svg.getBoundingClientRect(), v = scroller.getBoundingClientRect(), rows = d.score().tuning.length - 1
    const top = tabTop(o.sys) + (string ?? 0) * TAB.stringGap, h = string === null ? rows * TAB.stringGap : 0, w = string === null ? o.b.width : 18
    mark.className = `score-mark ${cls}`
    mark.hidden = false
    Object.assign(mark.style, { left: `${a.left - v.left + scroller.scrollLeft + o.b.x - w / 2}px`, top: `${a.top - v.top + scroller.scrollTop + top - 9}px`, width: `${w}px`, height: `${h + 18}px` })
  }
  const place = (c: Cursor, h: Hit): Cursor => ({ ...collapse(c), ref: h.ref, beat: h.beat, string: h.string ?? c.string })
  function end() { drag = null; mark.hidden = true; clearInterval(scroll); scroll = undefined; editor.classList.remove('carrying') }

  editor.addEventListener('mousedown', e => {
    if (e.button !== 0) return
    const p = inScore(e.clientX, e.clientY), l = d.layout()
    if (!p || !l) return
    e.preventDefault() // no text selection in the score
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur() // keys go to the score again
    end()
    const c = d.cursor(), again = !!last && !e.shiftKey && e.timeStamp - last.t < TWICE_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 6
    last = again ? null : { t: e.timeStamp, x: e.clientX, y: e.clientY }
    const bar = (e.target as Element).closest?.('.n-measure')
    if (bar instanceof SVGElement && bar.dataset.ref) {
      const ref = Number(bar.dataset.ref)
      d.point({ ...collapse(c), ref, beat: 0, anchor: e.shiftKey ? (c.anchor ?? c.ref) : ref })
      return
    }
    const slot = slotAt(l, d.score().tuning.length, p.x, p.y)
    if (slot && !e.shiftKey) { d.add(slot.ref, slot.string, slot.bar); return }
    const at = hitTest(l, d.score().tuning.length, p.x, p.y)
    if (!at) { if (c.anchor !== undefined || c.from) d.point(collapse(c)); return }
    if (again) { d.point(place(c, at)); if (at.string !== null) d.frets(e.clientX, e.clientY); return }
    if (e.shiftKey) { d.point({ ...place(c, at), anchor: c.anchor ?? c.ref }); return }
    const r = beatRange(c), bars = selectedRange(c), held = r ? inRange(r, at) : !!bars && at.ref >= bars.from && at.ref <= bars.to
    if (held || e.ctrlKey || e.metaKey) {
      if (!held) d.point(place(c, at))
      drag = { is: 'hold', x: e.clientX, y: e.clientY, at }
      return
    }
    d.point(place(c, at))
    const note = beatAt(d.score(), at)?.notes.find(n => n.string === at.string), b = boxOf(at)?.b
    drag = { is: 'press', x: e.clientX, y: e.clientY, at, onNote: !!note && !!b && Math.abs(p.x - b.x) <= Math.max(10, halfBox(note)) }
  }, { signal })

  function follow(x: number, y: number, ctrl: boolean, pitch: boolean) {
    if (!drag) return
    const dx = Math.abs(x - drag.x), dy = Math.abs(y - drag.y), h = hitAt(x, y)
    if (drag.is === 'press' && Math.max(dx, dy) >= FAR) drag.is = drag.onNote && dy > dx ? 'string' : 'select'
    if (drag.is === 'hold' && Math.max(dx, dy) >= FAR) { drag.is = 'carry'; editor.classList.add('carrying') }
    if (drag.is === 'select' && h) {
      const c = d.cursor()
      if (c.ref !== h.ref || c.beat !== h.beat) d.point({ ...collapse(c), ref: h.ref, beat: h.beat, from: { ref: drag.at.ref, beat: drag.at.beat } })
    } else if (drag.is === 'string') {
      const p = inScore(x, y), o = boxOf(drag.at)
      if (!p || !o) return
      drag.to = Math.max(0, Math.min(d.score().tuning.length - 1, Math.round((p.y - tabTop(o.sys)) / TAB.stringGap)))
      const ok = drag.to === d.cursor().string || !!noteToString(d.score(), d.cursor(), drag.to, pitch)
      show(drag.at, drag.to, ok ? 'drop' : 'drop no')
    } else if (drag.is === 'carry') {
      if (h) { drag.to = h; show(h, null, ctrl ? 'drop copy' : 'drop') } else { delete drag.to; mark.hidden = true }
    }
  }
  window.addEventListener('mousemove', e => {
    mouse = { x: e.clientX, y: e.clientY }
    if (drag) {
      if (e.buttons === 0) { end(); return } // released outside the window
      follow(e.clientX, e.clientY, e.ctrlKey || e.metaKey, e.shiftKey)
      const v = scroller.getBoundingClientRect(), by = e.clientY < v.top + EDGE ? -14 : e.clientY > v.bottom - EDGE ? 14 : 0
      clearInterval(scroll)
      scroll = by && drag.is !== 'press' && drag.is !== 'hold' ? setInterval(() => { scroller.scrollTop += by; follow(mouse.x, mouse.y, e.ctrlKey || e.metaKey, e.shiftKey) }, 30) : undefined
      return
    }
    const over = editor.contains(e.target as Node), p = over ? inScore(e.clientX, e.clientY) : null, l = d.layout()
    const h = p && l && !slotAt(l, d.score().tuning.length, p.x, p.y) ? hitTest(l, d.score().tuning.length, p.x, p.y) : null
    if (h && h.string !== null) show(h, h.string, 'hover')
    else mark.hidden = true
  }, { signal })
  window.addEventListener('mouseup', e => {
    const now = drag
    if (!now || e.button !== 0) return
    follow(e.clientX, e.clientY, e.ctrlKey || e.metaKey, e.shiftKey)
    end()
    const c = d.cursor()
    if (now.is === 'hold') d.point(place(c, now.at)) // only a click: the selection is over
    if (now.is === 'string' && now.to !== undefined) { const r = noteToString(d.score(), c, now.to, e.shiftKey); if (r) d.apply(r.edits, r.cursor) }
    if (now.is === 'carry' && now.to) { const r = moveBeats(d.score(), c, now.to, e.ctrlKey || e.metaKey); if (r) d.apply(r.edits, r.cursor) }
  }, { signal })
  window.addEventListener('keydown', e => { if (drag && e.key === 'Escape') { end(); e.preventDefault(); e.stopPropagation() } }, { signal, capture: true })
  window.addEventListener('blur', end, { signal })

  editor.addEventListener('contextmenu', e => {
    e.preventDefault()
    end()
    const h = hitAt(e.clientX, e.clientY), c = d.cursor(), r = beatRange(c), bars = selectedRange(c)
    // on something selected it is for all of that, elsewhere for the beat under the mouse
    if (h && !(r ? inRange(r, h) : bars && h.ref >= bars.from && h.ref <= bars.to)) d.point(place(c, h))
    d.menu(e.clientX, e.clientY, !!h && h.string !== null)
  }, { signal })
  editor.addEventListener('wheel', e => {
    if (!e.altKey) return
    e.preventDefault()
    const h = hitAt(e.clientX, e.clientY)
    if (!h || h.string === null || !beatAt(d.score(), h)?.notes.some(n => n.string === h.string)) return
    const c = d.cursor()
    if (c.ref !== h.ref || c.beat !== h.beat || c.string !== h.string || c.from || c.anchor !== undefined) d.point(place(c, h))
    d.nudge(e.deltaY < 0 ? 1 : -1)
  }, { signal, passive: false })
}
