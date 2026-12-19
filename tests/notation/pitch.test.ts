import { keyAlter, spell, staffStep, writtenPitch, SHARP_ORDER, FLAT_ORDER } from '../../src/notation/pitch'
import { createScore } from '../../src/core/model'
import { TUNINGS } from '../../src/core/tuning'

test('writtenPitch is one octave above sounding', () => {
  const s = createScore()
  expect(writtenPitch(s, 5, 0)).toBe(52)
  expect(writtenPitch(createScore({ tuning: TUNINGS['Drop C'] }), 5, 0)).toBe(48)
})

test('spell white keys and octaves', () => {
  expect(spell(60, 0)).toEqual({ letter: 0, octave: 4, alter: 0 })
  expect(spell(64, 0)).toEqual({ letter: 2, octave: 4, alter: 0 })
  expect(spell(48, 0)).toEqual({ letter: 0, octave: 3, alter: 0 })
  expect(spell(71, 0)).toEqual({ letter: 6, octave: 4, alter: 0 })
})

test('black keys: sharps in sharp/neutral keys, flats in flat keys', () => {
  expect(spell(66, 0)).toEqual({ letter: 3, octave: 4, alter: 1 })
  expect(spell(66, 2)).toEqual({ letter: 3, octave: 4, alter: 1 })
  expect(spell(70, -1)).toEqual({ letter: 6, octave: 4, alter: -1 })
  expect(spell(61, -3)).toEqual({ letter: 1, octave: 4, alter: -1 })
  expect(spell(59 + 12, -1)).toEqual({ letter: 6, octave: 4, alter: 0 })
})

test('key orders', () => {
  expect(SHARP_ORDER).toEqual([3, 0, 4, 1, 5, 2, 6])
  expect(FLAT_ORDER).toEqual([6, 2, 5, 1, 4, 0, 3])
})

test('keyAlter', () => {
  expect(keyAlter(3, 1)).toBe(1)
  expect(keyAlter(0, 1)).toBe(0)
  expect(keyAlter(0, 2)).toBe(1)
  expect(keyAlter(6, -1)).toBe(-1)
  expect(keyAlter(2, -2)).toBe(-1)
  expect(keyAlter(5, -2)).toBe(0)
  expect(keyAlter(3, 0)).toBe(0)
})

test('staffStep', () => {
  expect(staffStep({ letter: 2, octave: 4, alter: 0 })).toBe(0)
  expect(staffStep({ letter: 3, octave: 5, alter: 0 })).toBe(8)
  expect(staffStep({ letter: 0, octave: 4, alter: 0 })).toBe(-2)
  expect(staffStep({ letter: 0, octave: 3, alter: 0 })).toBe(-9)
})

test('keys with 6-7 accidentals spell E#, B#, Cb, Fb', () => {
  expect(spell(65, 6)).toEqual({ letter: 2, octave: 4, alter: 1 })   // E#4 in F# major
  expect(spell(65, 5)).toEqual({ letter: 3, octave: 4, alter: 0 })   // F4 in B major
  expect(spell(60, 7)).toEqual({ letter: 6, octave: 3, alter: 1 })   // B#3 in C# major
  expect(spell(59, -6)).toEqual({ letter: 0, octave: 4, alter: -1 }) // Cb4 in Gb major
  expect(spell(64, -7)).toEqual({ letter: 3, octave: 4, alter: -1 }) // Fb4 in Cb major
  expect(spell(64, -6)).toEqual({ letter: 2, octave: 4, alter: 0 })  // E4 in Gb major
})
