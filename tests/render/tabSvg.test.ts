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
