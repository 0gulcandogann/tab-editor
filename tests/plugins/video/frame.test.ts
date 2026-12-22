import { around, dragged, sidesAt } from '../../../src/plugins/tabFromImage/video/frame'

const r = { x: 0.4, y: 0.2, w: 0.2, h: 0.1 }
const near = (a: object, b: object) => { for (const [k, v] of Object.entries(b)) expect((a as Record<string, number>)[k], k).toBeCloseTo(v as number, 6) }

test('the view has a little room around the frame and stays inside the picture', () => {
  near(around(r), { x: 0.384, y: 0.165, w: 0.232, h: 0.17 })
  near(around({ x: 0, y: 0.95, w: 1, h: 0.05 }), { x: 0, y: 0.9325, w: 1, h: 0.0675 })
})

test('a point near an edge or corner takes hold of it, inside moves, outside does nothing', () => {
  const f = { left: 100, top: 50, right: 300, bottom: 150 }
  expect(sidesAt({ x: 102, y: 100 }, f, 8)).toEqual({ l: true, r: false, t: false, b: false })
  expect(sidesAt({ x: 305, y: 146 }, f, 8)).toEqual({ l: false, r: true, t: false, b: true })
  expect(sidesAt({ x: 200, y: 100 }, f, 8)).toEqual({ l: true, r: true, t: true, b: true })
  expect(sidesAt({ x: 50, y: 100 }, f, 8)).toBeNull()
})

test('dragging sizes or moves the frame, never past the picture or to nothing', () => {
  const side = (o: object) => ({ l: false, r: false, t: false, b: false, ...o })
  near(dragged(r, side({ l: true }), -0.1, 0.3), { x: 0.3, y: 0.2, w: 0.3, h: 0.1 })
  near(dragged(r, side({ r: true, b: true }), 0.9, 0.9), { x: 0.4, y: 0.2, w: 0.6, h: 0.8 })
  near(dragged(r, side({ l: true }), 0.5, 0), { x: 0.58, y: 0.2, w: 0.02, h: 0.1 })
  near(dragged(r, side({ l: true, r: true, t: true, b: true }), 0.9, -0.9), { x: 0.8, y: 0, w: 0.2, h: 0.1 })
})
