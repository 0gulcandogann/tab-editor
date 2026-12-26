import { parseBeats } from '../../src/plugins/tabFromImage/beatText'
import { beatsText } from './asText'

test('a bar written as text becomes its beats', () => {
  expect(parseBeats('8:3/12 4.m:6/0+5/2 16t:r 2:1/5')).toEqual([
    { duration: '1/8', dotted: false, triplet: false, rest: false, palmMute: false, notes: [{ string: 3, fret: 12, bend: 'none', techniques: [] }] },
    { duration: '1/4', dotted: true, triplet: false, rest: false, palmMute: true, notes: [{ string: 6, fret: 0, bend: 'none', techniques: [] }, { string: 5, fret: 2, bend: 'none', techniques: [] }] },
    { duration: '1/16', dotted: false, triplet: true, rest: true, palmMute: false, notes: [] },
    { duration: '1/2', dotted: false, triplet: false, rest: false, palmMute: false, notes: [{ string: 1, fret: 5, bend: 'none', techniques: [] }] },
  ])
})

test('marks after the fret become techniques and bends, in any order', () => {
  const note = (t: string) => parseBeats(`8:${t}`)?.[0]!.notes[0]
  expect(note('2/12tb(1/2)rs')).toEqual({ string: 2, fret: 12, bend: '1/2', techniques: ['tie', 'release', 'slide'] })
  expect(note('2/8B(full)')).toEqual({ string: 2, fret: 8, bend: 'full', techniques: ['prebend'] })
  expect(note('1/5b(3/2)v')).toEqual({ string: 1, fret: 5, bend: '1 1/2', techniques: ['vibrato'] })
  expect(note('5/xl')).toEqual({ string: 5, fret: 0, bend: 'none', techniques: ['dead', 'letRing'] })
  expect(note('3/9hpiogn')?.techniques).toEqual(['hammer', 'pull', 'slideIn', 'slideOut', 'ghost', 'harmonic'])
})

test('text that is not a bar gives null, never half a bar', () => {
  for (const bad of ['', '  ', '8', '8:', '5:3/2', '8:3/2 what', '8:3/2b(huge)', '8:3-2', '8:3/2+', '8:3/2z', 'r']) expect(parseBeats(bad), bad).toBeNull()
  // harmless extras are forgiven
  expect(parseBeats(' 8:3/2   8:r | ')).toHaveLength(2)
})

test('writing and reading give the same beats', () => {
  const text = '8:5/7 8:4/5h 8:4/7 4.:3/7vb(full)r 8m:6/0+5/2 4:r'
  expect(parseBeats(beatsText(parseBeats(text)!))).toEqual(parseBeats(text))
})

test('other clear spellings of the same thing are read too', () => {
  const note = (t: string) => parseBeats(`8:${t}`)?.[0]!.notes[0]
  expect(note('3/7b(full)vr')).toMatchObject({ bend: 'full', techniques: ['vibrato', 'release'] })
  expect(note('3/7b(1 1/2)')).toMatchObject({ bend: '1 1/2' })
  expect(note('3/7b')).toMatchObject({ bend: 'full' })
  expect(note('5/X')).toMatchObject({ techniques: ['dead'] })
  expect(note('5/(7)v')).toMatchObject({ fret: 7, techniques: ['ghost', 'vibrato'] })
  expect(parseBeats('8:R, 8mt:3/2, 8t.:3/2')).toMatchObject([{ rest: true }, { triplet: true, palmMute: true }, { triplet: true, dotted: true }])
  // a release of nothing is not clear
  expect(note('3/7r')).toBeUndefined()
  expect(parseBeats('8..:3/2')).toBeNull()
})

test('the marks of the picking hand and the small notes', () => {
  const note = (t: string) => parseBeats(`8:${t}`)?.[0]!.notes[0]
  expect(note('2/7a(5)')).toEqual({ string: 2, fret: 7, bend: 'none', techniques: [], grace: { fret: 5 } })
  expect(note('2/7as(5)b(full)')).toEqual({ string: 2, fret: 7, bend: 'full', techniques: [], grace: { fret: 5, slide: true } })
  expect(note('2/7k(9)TH')).toEqual({ string: 2, fret: 7, bend: 'none', techniques: ['tap', 'pinch'], trill: 9 })
  expect(parseBeats('4.p32:2/7')?.[0]).toMatchObject({ duration: '1/4', dotted: true, tremolo: 32 })
  expect(parseBeats('4p16m:2/7')?.[0]).toMatchObject({ palmMute: true, tremolo: 16 })
  for (const bad of ['4p5:2/7', '4:2/7a()', '4:2/7a(5', '4:2/7k(999)', '4p:2/7']) expect(parseBeats(bad), bad).toBeNull()
})
