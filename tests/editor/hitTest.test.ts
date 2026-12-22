import { hitTest } from '../../src/editor/hitTest'
import { layoutTab, staffTop, tabTop, TAB } from '../../src/render/tabLayout'
import { scoreWith } from '../render/helpers'

const layout = layoutTab(scoreWith(4, 8), 700)
const at = (x: number, y: number) => hitTest(layout, 6, x, y)

test('a click on any string of any beat gives that beat and string', () => {
  for (const sys of layout.systems) for (const bb of sys.beats) for (let s = 0; s < 6; s++) {
    expect(at(bb.x + 5, tabTop(sys) + s * TAB.stringGap + 4)).toEqual({ ref: bb.ref, beat: bb.beat, string: s })
  }
})

test('a click just outside the strings picks the nearest one', () => {
  const sys = layout.systems[0]!, bb = sys.beats[2]!
  expect(at(bb.x, tabTop(sys) - 6)!.string).toBe(0)
  expect(at(bb.x, tabTop(sys) + 5 * TAB.stringGap + 30)!.string).toBe(5)
})

test('a click in the notation gives the beat and leaves the string alone', () => {
  const sys = layout.systems[1]!, bb = sys.beats[3]!
  expect(at(bb.x, staffTop(sys) + 10)).toEqual({ ref: bb.ref, beat: bb.beat, string: null })
})

test('the bar padding picks the nearest beat of the same bar', () => {
  const sys = layout.systems[0]!, m = sys.measures[1]!
  expect(at(m.x + 1, tabTop(sys))).toMatchObject({ ref: m.ref, beat: 0 })
  expect(at(m.x + m.width - 1, tabTop(sys))).toMatchObject({ ref: m.ref, beat: 7 })
})

test('a click on empty space gives nothing', () => {
  const sys = layout.systems[0]!, last = sys.measures.at(-1)!
  expect(at(last.x + last.width + 20, tabTop(sys))).toBeNull()
  expect(at(5, tabTop(sys))).toBeNull()
  expect(at(200, layout.height + 50)).toBeNull()
})
