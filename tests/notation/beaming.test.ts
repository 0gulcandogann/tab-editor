import { beamGroups, beamWindows } from '../../src/notation/beaming'
import type { Beat, DurationValue } from '../../src/core/model'

const b = (value: DurationValue, rest = false): Beat => ({ id: 'x', duration: { value, dots: 0 }, rest, notes: rest ? [] : [{ string: 0, fret: 0 }] })
const many = (n: number, v: DurationValue) => Array.from({ length: n }, () => b(v))

test('windows', () => {
  expect(beamWindows({ num: 4, den: 4 })).toEqual([960, 960, 960, 960])
  expect(beamWindows({ num: 6, den: 8 })).toEqual([1440, 1440])
  expect(beamWindows({ num: 9, den: 8 })).toEqual([1440, 1440, 1440])
  expect(beamWindows({ num: 7, den: 8 })).toEqual([960, 960, 1440])
  expect(beamWindows({ num: 5, den: 8 })).toEqual([960, 1440])
  expect(beamWindows({ num: 2, den: 2 })).toEqual([960, 960, 960, 960])
  expect(beamWindows({ num: 6, den: 16 })).toEqual([960, 480])
})

test('4/4 eighths beam in pairs per quarter', () => {
  expect(beamGroups(many(8, 8), { num: 4, den: 4 })).toEqual([[0, 1], [2, 3], [4, 5], [6, 7]])
})

test('4/4 sixteenths beam in fours', () => {
  expect(beamGroups([...many(4, 16), b(8), b(8)], { num: 4, den: 4 })).toEqual([[0, 1, 2, 3], [4, 5]])
})

test('6/8 → 3+3 and 9/8 → 3+3+3', () => {
  expect(beamGroups(many(6, 8), { num: 6, den: 8 })).toEqual([[0, 1, 2], [3, 4, 5]])
  expect(beamGroups(many(9, 8), { num: 9, den: 8 })).toEqual([[0, 1, 2], [3, 4, 5], [6, 7, 8]])
})

test('7/8 → 2+2+3', () => {
  expect(beamGroups(many(7, 8), { num: 7, den: 8 })).toEqual([[0, 1], [2, 3], [4, 5, 6]])
})

test('a rest breaks the beam; a lone eighth is left out (gets a flag)', () => {
  expect(beamGroups([b(8), b(8, true), b(8), b(8), b(4), b(4)], { num: 4, den: 4 })).toEqual([[2, 3]])
})

test('quarters and halves never beam', () => {
  expect(beamGroups([b(4), b(4), b(2)], { num: 4, den: 4 })).toEqual([])
})

test('over-full measure: extra beats form a trailing window', () => {
  expect(beamGroups(many(10, 8), { num: 4, den: 4 })).toEqual([[0, 1], [2, 3], [4, 5], [6, 7], [8, 9]])
})
