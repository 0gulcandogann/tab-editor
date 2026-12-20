import { applyEdit } from '../../src/core/edits'
import { createScore } from '../../src/core/model'
import { initialCursor } from '../../src/editor/cursor'
import { layoutTab } from '../../src/render/tabLayout'
import { renderTabSvg } from '../../src/render/tabSvg'

test('selected measures are tinted on both staves', () => {
  let s = createScore()
  for (let i = 1; i < 3; i++) s = applyEdit(s, { type: 'addMeasure', sectionId: s.sections[0]!.id, at: i, measureId: `M${i}` })
  const layout = layoutTab(s, 1200)
  const count = (svg: string) => (svg.match(/class="s-sel"/g) ?? []).length
  expect(count(renderTabSvg(s, layout, { ...initialCursor(), ref: 2, anchor: 1 }))).toBe(4)
  expect(count(renderTabSvg(s, layout, initialCursor()))).toBe(0)
})
