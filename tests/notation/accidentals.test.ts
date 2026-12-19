import { measureAccidentals } from '../../src/notation/accidentals'
import type { Spelled } from '../../src/notation/pitch'

const F4: Spelled = { letter: 3, octave: 4, alter: 0 }
const Fs4: Spelled = { ...F4, alter: 1 }
const B4: Spelled = { letter: 6, octave: 4, alter: 0 }

test('F# then F# in the same measure: sign once', () => {
  expect(measureAccidentals([[Fs4], [Fs4]], 0)).toEqual([['sharp'], [null]])
})
test('F# then F natural shows natural', () => {
  expect(measureAccidentals([[Fs4], [F4]], 0)).toEqual([['sharp'], ['natural']])
})
test('key of G: F# needs no sign, F natural does, then F# again needs a sharp', () => {
  expect(measureAccidentals([[Fs4], [F4], [Fs4]], 1)).toEqual([[null], ['natural'], ['sharp']])
})
test('different octave is tracked separately', () => {
  expect(measureAccidentals([[Fs4], [{ ...Fs4, octave: 5 }]], 0)).toEqual([['sharp'], ['sharp']])
})
test('F major: Bb shows nothing, B natural shows natural', () => {
  expect(measureAccidentals([[{ ...B4, alter: -1 }], [B4]], -1)).toEqual([[null], ['natural']])
})
test('chords keep note order; rests (empty beats) are fine', () => {
  const C4: Spelled = { letter: 0, octave: 4, alter: 0 }
  expect(measureAccidentals([[C4, Fs4], [], [Fs4, C4]], 0)).toEqual([[null, 'sharp'], [], [null, null]])
})
