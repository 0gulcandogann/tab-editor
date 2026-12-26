import { applyEdit } from '../../src/core/edits'
import { validateScore } from '../../src/core/format'
import { createScore, type Score } from '../../src/core/model'
import { asText } from './asText'
import { TUNINGS } from '../../src/core/tuning'
import {
  AnswerError, TAB_SCHEMA, answerToMeasures, insertDraft, nextDraftName, parseAnswer, type TabAnswer,
} from '../../src/plugins/tabFromImage/answer'

/** what the AI sends has its beats as text */
const parse = (a: unknown) => parseAnswer(asText(a))
type RawBeat = TabAnswer['bars'][number]['beats'][number]
const beat = (b: Partial<RawBeat>): RawBeat =>
  ({ duration: '1/8', dotted: false, triplet: false, rest: false, palmMute: false, notes: [], ...b })
const answer = (a: Partial<TabAnswer>): TabAnswer => ({
  readable: true, reason: null, tuning: null, timeSignature: null, confidence: 'high',
  bars: [{ beats: [beat({ notes: [{ string: 6, fret: 0, techniques: [] }] })] }],
  ...a,
})

test('a readable answer becomes measures with every technique mapped', () => {
  const a = answer({ bars: [{ beats: [beat({ notes: [
    { string: 3, fret: 5, techniques: ['hammer'] },
    { string: 2, fret: 7, techniques: ['slide', 'vibrato'] },
    { string: 1, fret: 9, bend: 'full', techniques: [] },
    { string: 4, fret: 0, techniques: ['dead'] },
    { string: 5, fret: 2, techniques: ['tie', 'pull'] },
  ] })] }] })
  const { measures } = answerToMeasures(parse(a), createScore())
  const notes = measures[0]!.voices[0]!.beats[0]!.notes
  const on = (s: number) => notes.find(n => n.string === s)!
  expect(on(2)).toMatchObject({ fret: 5, hammerPull: true })
  expect(on(1)).toMatchObject({ fret: 7, slide: 'to-next', vibrato: true })
  expect(on(0)).toMatchObject({ fret: 9, bend: { semitones: 2 } })
  expect(on(3)).toMatchObject({ fret: 0, dead: true })
  expect(on(4)).toMatchObject({ fret: 2, tieFromPrev: true, hammerPull: true })
})

test('string 1 is the highest string and frets are kept exactly', () => {
  const a = answer({ bars: [{ beats: [beat({ notes: [{ string: 1, fret: 12, techniques: [] }, { string: 6, fret: 3, techniques: [] }] })] }] })
  const notes = answerToMeasures(parse(a), createScore()).measures[0]!.voices[0]!.beats[0]!.notes
  expect(notes).toEqual(expect.arrayContaining([
    expect.objectContaining({ string: 0, fret: 12 }),
    expect.objectContaining({ string: 5, fret: 3 }),
  ]))
})

test('dotted and triplet durations, rests and palm mute convert', () => {
  const a = answer({ timeSignature: { num: 3, den: 4 }, bars: [{ beats: [
    beat({ duration: '1/4', dotted: true, notes: [{ string: 6, fret: 0, techniques: [] }] }),
    beat({ duration: '1/8', triplet: true, palmMute: true, notes: [{ string: 6, fret: 0, techniques: [] }] }),
    beat({ duration: '1/2', rest: true }),
  ] }] })
  const m = answerToMeasures(parse(a), createScore()).measures[0]!
  const [b1, b2, b3] = m.voices[0]!.beats
  expect(m.timeSignature).toEqual({ num: 3, den: 4 })
  expect(b1!.duration).toEqual({ value: 4, dots: 1 })
  expect(b2!.duration).toEqual({ value: 8, dots: 0, tuplet: { n: 3, of: 2 } })
  expect(b2!.palmMute).toBe(true)
  expect(b3).toMatchObject({ rest: true, notes: [], duration: { value: 2, dots: 0 } })
})

test('a tuning in note names becomes MIDI pitches; an unknown name gives null and a warning', () => {
  const dropC = answerToMeasures(parse(answer({ tuning: ['D', 'A', 'F', 'C', 'G', 'C'] })), createScore())
  expect(dropC.tuning).toEqual(TUNINGS['Drop C'])
  const dropD = answerToMeasures(parse(answer({ tuning: ['e', 'B', 'G', 'D', 'A', 'D'] })), createScore())
  expect(dropD.tuning).toEqual(TUNINGS['Drop D'])
  const flats = answerToMeasures(parse(answer({ tuning: ['Eb', 'Bb', 'Gb', 'Db', 'Ab', 'Eb'] })), createScore())
  expect(flats.tuning).toEqual([63, 58, 54, 49, 44, 39])
  const bad = answerToMeasures(parse(answer({ tuning: ['E', 'B', 'G', 'D', 'A', 'Q'] })), createScore())
  expect(bad.tuning).toBeNull()
  expect(bad.warnings).toContain('The tuning in the image could not be read.')
})

test("readable:false throws AnswerError with the model's reason", () => {
  expect(() => answerToMeasures(parse(answer({ readable: false, reason: 'There is no tab in this picture.', bars: [] })), createScore()))
    .toThrow(new AnswerError('There is no tab in this picture.'))
})

test('fret 30, string 7 on six strings, zero bars or an empty non-rest beat throw AnswerError', () => {
  const run = (a: TabAnswer) => () => answerToMeasures(parse(a), createScore())
  expect(run(answer({ bars: [{ beats: [beat({ notes: [{ string: 1, fret: 30, techniques: [] }] })] }] }))).toThrow(AnswerError)
  expect(run(answer({ bars: [] }))).toThrow(AnswerError)
  expect(run(answer({ bars: [{ beats: [beat({ notes: [] })] }] }))).toThrow(AnswerError)
  expect(run(answer({ bars: [{ beats: [] }] }))).toThrow(AnswerError)
  expect(() => parse({ readable: true })).toThrow(AnswerError)
  expect(() => parse('not an object')).toThrow(AnswerError)
})

test('a string count different from the song throws "The image has 7 strings; the song has 6. Choose a tuning with 7 strings at the top first."', () => {
  const seven = answer({
    tuning: ['E', 'B', 'G', 'D', 'A', 'E', 'B'],
    bars: [{ beats: [beat({ notes: [{ string: 7, fret: 0, techniques: [] }] })] }],
  })
  expect(() => answerToMeasures(parse(seven), createScore()))
    .toThrow(new AnswerError('The image has 7 strings; the song has 6. Choose a tuning with 7 strings at the top first.'))
  const noTuning = answer({ bars: [{ beats: [beat({ notes: [{ string: 7, fret: 0, techniques: [] }] })] }] })
  expect(() => answerToMeasures(parse(noTuning), createScore())).toThrow(AnswerError)
})

function apply(score: Score, edits: ReturnType<typeof insertDraft>) {
  return edits.reduce((s, e) => applyEdit(s, e), score)
}

test('insertDraft places a new section after the given placement, or at the end, and passes validateScore', () => {
  const score = createScore()
  const two = applyEdit(score, { type: 'addSection', sectionId: 'S2', name: 'Verse', measureId: 'M2', placementId: 'P2', at: 1 })
  const { measures } = answerToMeasures(parse(answer({
    bars: [{ beats: [beat({ notes: [{ string: 6, fret: 0, techniques: [] }] })] }, { beats: [beat({ duration: '1/1', rest: true })] }],
  })), two)

  const after = apply(two, insertDraft(two, measures, two.songOrder[0]!.id))
  expect(after.songOrder.map(p => after.sections.find(s => s.id === p.sectionId)!.name)).toEqual(['Riff 1', 'From image', 'Verse'])
  const draft = after.sections.find(s => s.name === 'From image')!
  expect(draft.measureIds).toHaveLength(2)
  expect(() => validateScore(JSON.parse(JSON.stringify(after)))).not.toThrow()

  const atEnd = apply(two, insertDraft(two, measures, null))
  expect(atEnd.sections.find(s => s.id === atEnd.songOrder.at(-1)!.sectionId)!.name).toBe('From image')
})

test('nextDraftName counts up past existing From image sections', () => {
  const score = createScore()
  expect(nextDraftName(score)).toBe('From image')
  const one = applyEdit(score, { type: 'addSection', sectionId: 'A', name: 'From image', measureId: 'MA', placementId: 'PA', at: 1 })
  expect(nextDraftName(one)).toBe('From image 2')
  const two = applyEdit(one, { type: 'addSection', sectionId: 'B', name: 'From image 2', measureId: 'MB', placementId: 'PB', at: 2 })
  expect(nextDraftName(two)).toBe('From image 3')
})

test('TAB_SCHEMA is strict: additionalProperties false and every property required at every level', () => {
  const walk = (node: unknown, path: string): void => {
    if (!node || typeof node !== 'object') return
    const o = node as Record<string, unknown>
    if (o.type === 'object' || (Array.isArray(o.type) && o.type.includes('object'))) {
      expect(o.additionalProperties, path).toBe(false)
      expect([...(o.required as string[])].sort(), path).toEqual(Object.keys(o.properties as object).sort())
    }
    for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`)
  }
  walk(TAB_SCHEMA, 'schema')
  expect((TAB_SCHEMA as { type: string }).type).toBe('object')
})

const oneNote = (n: TabAnswer['bars'][number]['beats'][number]['notes'][number]) =>
  answerToMeasures(parse(answer({ bars: [{ beats: [beat({ notes: [n] })] }] })), createScore()).measures[0]!.voices[0]!.beats[0]!.notes[0]!

test('bend amounts map to semitones; release and prebend on a bent note', () => {
  const amounts = (['1/4', '1/2', 'full', '1 1/2', '2'] as const).map(bend => oneNote({ string: 2, fret: 7, bend, techniques: [] }).bend?.semitones)
  expect(amounts).toEqual([0.5, 1, 2, 3, 4])
  expect(oneNote({ string: 2, fret: 7, bend: 'full', techniques: ['release'] }).bend).toEqual({ semitones: 2, release: true })
  expect(oneNote({ string: 2, fret: 7, bend: '1/2', techniques: ['prebend'] }).bend).toEqual({ semitones: 1, pre: true })
  // release or prebend without a bend is ignored
  expect(oneNote({ string: 2, fret: 7, bend: 'none', techniques: ['release', 'prebend'] }).bend).toBeUndefined()
})

test('ghost, letRing, harmonic, slideIn and slideOut map to the note; slide plus slideIn keeps both', () => {
  expect(oneNote({ string: 2, fret: 5, bend: 'none', techniques: ['ghost', 'letRing', 'harmonic'] })).toMatchObject({ ghost: true, letRing: true, harmonic: true })
  expect(oneNote({ string: 2, fret: 5, bend: 'none', techniques: ['slideIn', 'slide'] })).toMatchObject({ slideIn: true, slide: 'to-next' })
  expect(oneNote({ string: 2, fret: 5, bend: 'none', techniques: ['slideOut'] }).slide).toBe('out')
  expect(() => parse(answer({ bars: [{ beats: [beat({ notes: [{ string: 2, fret: 5, bend: 'huge' as never, techniques: [] }] })] }] }))).toThrow(AnswerError)
})

test('a bar whose text cannot be read is left empty and named; the rest of the paid answer is kept', () => {
  const raw = { readable: true, reason: null, tuning: null, timeSignature: null, confidence: 'high', bars: [{ beats: '8:3/2 8:3/4' }, { beats: 'what?' }, { beats: '4:3/5' }] }
  const { measures, warnings } = answerToMeasures(parseAnswer(raw), createScore())
  expect(measures.map(m => m.voices[0]!.beats.map(b => (b.rest ? '-' : b.notes[0]!.fret)))).toEqual([[2, 4], ['-'], [5]])
  expect(warnings.join()).toContain('Bar 2 could not be read')
  expect(() => parseAnswer({ ...raw, bars: [{ beats: 'what?' }] })).toThrow(AnswerError)
})
test('an answer that says there is no tab gives its reason, whatever its bars hold', () => {
  const raw = { readable: false, reason: 'A person playing.', tuning: null, timeSignature: null, confidence: 'low', bars: [{ beats: '' }] }
  expect(() => answerToMeasures(parseAnswer(raw), createScore())).toThrow('A person playing.')
})
