// @vitest-environment jsdom
import { applyEdit } from '../../src/core/edits'
import { effectiveTimeSig, meters } from '../../src/core/order'
import { initialCursor } from '../../src/editor/cursor'
import { layoutTab } from '../../src/render/tabLayout'
import { drawTab, renderTabSvg } from '../../src/render/tabSvg'
import { scoreWith } from './helpers'

test('only the lines that changed are drawn again, and the result is the same as drawing everything', () => {
  let s = scoreWith(12, 8)
  const el = document.createElement('div'), ref = document.createElement('div'), draw = (c = initialCursor()) => { const l = layoutTab(s, 700); drawTab(el, s, l, c); ref.innerHTML = renderTabSvg(s, l, c); expect(el.innerHTML).toBe(ref.innerHTML) }
  draw()
  const svg = el.firstChild, lines = [...el.querySelectorAll('svg > g')], first = lines.map(l => l.firstChild)
  expect(lines.length).toBeGreaterThan(3)
  draw({ ...initialCursor(), beat: 3 })
  expect(el.firstChild).toBe(svg); expect(lines.map((l, i) => l.firstChild === first[i])).toEqual(lines.map((_, i) => i > 0))
  s = applyEdit(s, { type: 'setNote', measureId: s.measures.at(-1)!.id, beat: 0, string: 2, fret: 7 }); draw()
  for (let i = 0; i < 6; i++) s = applyEdit(s, { type: 'addMeasure', sectionId: s.sections[0]!.id, at: 1 }) // another height
  draw(); expect(el.firstChild).not.toBe(svg)
  el.innerHTML = ''; draw() // emptied by someone else
})
test('the meters in one go are those of each bar', () => {
  let s = scoreWith(6, 2)
  s = applyEdit(s, { type: 'setTimeSignature', measureId: s.sections[0]!.measureIds[2]!, timeSignature: { num: 6, den: 8 } })
  expect(meters(s)).toEqual(s.sections[0]!.measureIds.map((_, i) => effectiveTimeSig(s, i)))
})
