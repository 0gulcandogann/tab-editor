import { layoutTab } from '../../src/render/tabLayout'
import { renderTabSvg } from '../../src/render/tabSvg'
import { applyEdit } from '../../src/core/edits'
import { createScore } from '../../src/core/model'
import { initialCursor } from '../../src/editor/cursor'
import { scoreWith } from './helpers'

const render = (s = createScore(), cursor = initialCursor() as ReturnType<typeof initialCursor> | null) =>
  renderTabSvg(s, layoutTab(s, 1000), cursor)
const count = (svg: string, needle: string) => svg.split(needle).length - 1

test('svg contains fret text and one cursor rect at the cursor beat', () => {
  const s0 = createScore()
  const s = applyEdit(s0, { type: 'setNote', measureId: s0.measures[0]!.id, beat: 0, string: 2, fret: 7 })
  const svg = render(s)
  expect(svg.startsWith('<svg')).toBe(true)
  expect(svg).toContain('>7<')
  expect(count(svg, 'class="t-cur"')).toBe(1)
})

test('cursor is drawn on an empty string too, and not at all when null', () => {
  expect(count(render(), 'class="t-cur"')).toBe(1)
  expect(count(render(createScore(), null), 'class="t-cur"')).toBe(0)
})

test('over-full measure is flagged', () => {
  const s = scoreWith(1, 10) // ten eighths in 4/4
  expect(render(s)).toContain('t-over')
  expect(render(scoreWith(1, 8))).not.toContain('t-over')
})

test('dead note renders ×, not the fret; old letter marks and per-beat PM text are gone', () => {
  const s0 = createScore()
  const measureId = s0.measures[0]!.id
  let s = applyEdit(s0, { type: 'setNote', measureId, beat: 0, string: 0, fret: 5 })
  s = applyEdit(s, { type: 'toggleNoteFlag', measureId, beat: 0, string: 0, flag: 'dead' })
  const dead = render(s, null)
  expect(dead).toContain('>×<')
  expect(dead).not.toContain('>5<')
  s = applyEdit(s, { type: 'toggleNoteFlag', measureId, beat: 0, string: 0, flag: 'dead' })
  s = applyEdit(s, { type: 'toggleNoteFlag', measureId, beat: 0, string: 0, flag: 'hammerPull' })
  s = applyEdit(s, { type: 'toggleNoteFlag', measureId, beat: 0, string: 0, flag: 'vibrato' })
  s = applyEdit(s, { type: 'togglePalmMute', measureId, beat: 0 })
  const svg = render(s, null)
  expect(svg).not.toContain('class="t-mark" x')
  expect(svg).not.toContain('>h<')
  expect(svg).not.toContain('>PM<')
  expect(svg).toContain('>P.M.<')
})

test('tied note renders in parentheses; time signature and TAB clef are drawn', () => {
  const s0 = createScore()
  const measureId = s0.measures[0]!.id
  let s = applyEdit(s0, { type: 'setNote', measureId, beat: 0, string: 1, fret: 3 })
  s = applyEdit(s, { type: 'toggleNoteFlag', measureId, beat: 0, string: 1, flag: 'tieFromPrev' })
  const svg = render(s, null)
  expect(svg).toContain('>(3)<')
  expect(count(svg, 'class="t-ts"')).toBe(2)
  expect(svg).toContain('>T<')
})

test('svg has no hard-coded colors', () => {
  expect(render()).not.toMatch(/fill="#|stroke="#/)
})

test('the rhythm under the tab is beamed like the notation, and a triplet has one number', () => {
  const s = scoreWith(1, 8), beats = s.measures[0]!.voices[0]!.beats
  beats.forEach((b, i) => { b.rest = false; b.notes = [{ string: 2, fret: i }] })
  const plain = render(s, null)
  expect(count(plain, 'class="t-beam"')).toBe(count(plain, 'class="n-beam"'))
  expect(count(plain, 'class="t-flag"')).toBe(0)
  beats.splice(3)
  beats.forEach(b => { b.duration = { value: 8, dots: 0, tuplet: { n: 3, of: 2 } } })
  const three = render(s, null)
  expect(count(three, 'class="t-mark"')).toBe(1)
  expect(count(three, 'class="t-tuplet"')).toBe(1)
  beats.splice(1)
  expect(count(render(s, null), 'class="t-flag"')).toBe(1)
})
