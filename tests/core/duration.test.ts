import { durationTicks, measureCapacity, measureFill, TICKS_PER_QUARTER } from '../../src/core/duration'
import { emptyMeasure, type Beat } from '../../src/core/model'

const q = (): Beat => ({ id: 'b', duration: { value: 4, dots: 0 }, rest: true, notes: [] })

test('durationTicks', () => {
  expect(TICKS_PER_QUARTER).toBe(960)
  expect(durationTicks({ value: 1, dots: 0 })).toBe(3840)
  expect(durationTicks({ value: 4, dots: 0 })).toBe(960)
  expect(durationTicks({ value: 8, dots: 1 })).toBe(720)
  expect(durationTicks({ value: 4, dots: 2 })).toBe(1680)
  expect(durationTicks({ value: 8, dots: 0, tuplet: { n: 3, of: 2 } })).toBe(320)
})

test('measureCapacity', () => {
  expect(measureCapacity({ num: 4, den: 4 })).toBe(3840)
  expect(measureCapacity({ num: 9, den: 8 })).toBe(4320)
  expect(measureCapacity({ num: 7, den: 8 })).toBe(3360)
})

test('measureFill: under, full, over', () => {
  const m = emptyMeasure()
  const ts = { num: 4, den: 4 }
  m.voices[0]!.beats = [q(), q(), q()]
  expect(measureFill(m, ts)).toBe('under')
  m.voices[0]!.beats = [q(), q(), q(), q()]
  expect(measureFill(m, ts)).toBe('full')
  m.voices[0]!.beats = [q(), q(), q(), q(), q()]
  expect(measureFill(m, ts)).toBe('over')
})
