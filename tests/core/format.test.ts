import { applyEdit, type Edit } from '../../src/core/edits'
import { FormatError, parseScore, validateScore, serializeScore } from '../../src/core/format'
import { createScore, type Score } from '../../src/core/model'

const apply = (s: Score, ...e: Edit[]) => e.reduce(applyEdit, s)

function richScore(): Score {
  let s = createScore()
  const sec = s.sections[0]!.id
  const m0 = s.measures[0]!.id
  s = apply(s,
    { type: 'addMeasure', sectionId: sec, at: 1, measureId: 'M2' },
    { type: 'setNote', measureId: m0, beat: 0, string: 5, fret: 3 },
    { type: 'setTimeSignature', measureId: 'M2', timeSignature: { num: 7, den: 8 } },
    { type: 'addSection', sectionId: 'V', name: 'Verse <&>', measureId: 'V1', placementId: 'PV', at: 1 },
    { type: 'placeSection', sectionId: sec, placementId: 'P3', at: 2 },
    { type: 'setRepeat', placementId: 'PV', repeat: 3 },
    { type: 'setKeySignature', keySignature: -2 },
  )
  s = structuredClone(s)
  s.capo = 2
  s.meta = { title: 'Song', artist: 'Me' }
  const beat = s.measures[0]!.voices[0]!.beats[0]!
  beat.palmMute = true
  beat.duration = { value: 8, dots: 1, tuplet: { n: 3, of: 2 } }
  beat.notes = [{ string: 5, fret: 3, tieFromPrev: true, hammerPull: true, slide: 'to-next', bend: { semitones: 1, release: true }, vibrato: true, dead: true, ghost: true, letRing: true, harmonic: true }]
  return s
}

test('round trip: a song with linked sections, repeats, meters, capo, key and every note flag', () => {
  const s = richScore()
  expect(parseScore(serializeScore(s))).toEqual(s)
})

test('serializeScore is pretty JSON with a trailing newline', () => {
  const text = serializeScore(createScore())
  expect(text.endsWith('}\n')).toBe(true)
  expect(text).toContain('\n  "formatVersion": 1')
})

const broken = (f: (o: any) => void) => { const o = JSON.parse(serializeScore(createScore())); f(o); return JSON.stringify(o) }

test.each([
  ['not json', '{'],
  ['not an object', '[]'],
  ['newer version', broken(o => (o.formatVersion = 2))],
  ['missing measure', broken(o => (o.sections[0].measureIds = ['nope']))],
  ['unknown section', broken(o => (o.songOrder[0].sectionId = 'nope'))],
  ['bad fret', broken(o => (o.measures[0].voices[0].beats[0] = { id: 'b', rest: false, duration: { value: 4, dots: 0 }, notes: [{ string: 0, fret: 30 }] }))],
  ['bad string', broken(o => (o.measures[0].voices[0].beats[0] = { id: 'b', rest: false, duration: { value: 4, dots: 0 }, notes: [{ string: 6, fret: 1 }] }))],
  ['bad duration', broken(o => (o.measures[0].voices[0].beats[0].duration = { value: 3, dots: 0 }))],
  ['no placements', broken(o => (o.songOrder = []))],
  ['bad repeat', broken(o => (o.songOrder[0].repeat = 0))],
  ['duplicate ids', broken(o => o.measures.push(o.measures[0]))],
  ['bad tuning', broken(o => (o.tuning = []))],
  ['bad key', broken(o => (o.keySignature = 9))],
])('parseScore refuses %s with a FormatError', (_, text) => {
  expect(() => parseScore(text)).toThrow(FormatError)
})

test('newer files say so', () => {
  expect(() => parseScore(broken(o => (o.formatVersion = 2)))).toThrow(/newer version of tab\.editor/)
})

test('parseScore drops unknown fields and fills missing meta', () => {
  const text = broken(o => { o.extra = 1; delete o.meta; o.measures[0].voices[0].beats[0].junk = true })
  const s = parseScore(text) as any
  expect(s.extra).toBeUndefined()
  expect(s.meta).toEqual({ title: '', artist: '' })
  expect(s.measures[0].voices[0].beats[0].junk).toBeUndefined()
})

test.each([
  ['a measure in two sections', broken(o => o.sections.push({ id: 'S2', name: 'B', measureIds: [o.measures[0].id] }))],
  ['a measure twice in a section', broken(o => o.sections[0].measureIds.push(o.measures[0].id))],
  ['a blank section name', broken(o => (o.sections[0].name = '   '))],
  ['two notes on one string', broken(o => (o.measures[0].voices[0].beats[0] = { id: 'b', rest: false, duration: { value: 4, dots: 0 }, notes: [{ string: 1, fret: 1 }, { string: 1, fret: 2 }] }))],
])('parseScore refuses %s (the editor assumes otherwise)', (_, text) => {
  expect(() => parseScore(text)).toThrow(FormatError)
})

test('a beat with notes is never a rest', () => {
  const s = parseScore(broken(o => (o.measures[0].voices[0].beats[0].notes = [{ string: 0, fret: 1 }])))
  expect(s.measures[0]!.voices[0]!.beats[0]!.rest).toBe(false)
})

test('validateScore accepts a Score object and refuses the same things parseScore does', () => {
  const s = createScore()
  expect(validateScore(structuredClone(s))).toEqual(s)
  const bad = structuredClone(s) as any
  bad.sections.push({ id: 'S2', name: 'B', measureIds: [s.measures[0]!.id] })
  expect(() => validateScore(bad)).toThrow(FormatError)
  expect(() => validateScore('not an object')).toThrow(FormatError)
})

test('a file made to freeze the app is refused, and a huge name is cut', () => {
  const s = JSON.parse(serializeScore(createScore())), m = s.measures[0]
  const many = structuredClone(s)
  for (let i = 0; i < 10_000; i++) { const c = structuredClone(m); c.id = `m${i}`; c.voices[0].beats[0].id = `b${i}`; many.measures.push(c); many.sections[0].measureIds.push(c.id) }
  expect(() => parseScore(JSON.stringify(many))).toThrow('too long')
  // few bars, played very often
  const often = structuredClone(s)
  for (let i = 0; i < 10_000; i++) often.songOrder.push({ id: `p${i}`, sectionId: often.sections[0].id, repeat: 1 })
  expect(() => parseScore(JSON.stringify(often))).toThrow('too long')
  const full = structuredClone(s)
  for (let i = 0; i < 300_000; i++) full.measures[0].voices[0].beats.push({ id: `n${i}`, duration: { value: 64, dots: 0 }, rest: true, notes: [] })
  expect(() => parseScore(JSON.stringify(full))).toThrow('too long')
  s.sections[0].name = 'x'.repeat(100_000)
  expect(parseScore(JSON.stringify(s)).sections[0]!.name).toHaveLength(300)
})
