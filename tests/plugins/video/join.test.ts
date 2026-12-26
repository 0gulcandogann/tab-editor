import { AnswerError, answerToMeasures, insertDraft, nextDraftName } from '../../../src/plugins/tabFromImage/answer'
import { asText } from '../asText'
import type { Kept } from '../../../src/plugins/tabFromImage/video/detect'
import { FRAMES_SCHEMA, parseFrames, type FrameAnswer, type FrameBar } from '../../../src/plugins/tabFromImage/video/frames'
import { joinFrames, pickFrames } from '../../../src/plugins/tabFromImage/video/join'
import { createScore } from '../../../src/core/model'

const parse = (raw: unknown, n: number) => parseFrames(asText(raw), n)

/** A bar that can be told apart by its fret. */
const bar = (fret: number, at: Partial<FrameBar> = {}): FrameBar => ({
  beats: [{ duration: '1/1', dotted: false, triplet: false, rest: false, palmMute: false, notes: [{ string: 6, fret, bend: 'none', techniques: [] }] }],
  left: 0, right: 0.5, cutLeft: false, cutRight: false, ...at,
})
const frame = (bars: FrameBar[], o: Partial<FrameAnswer> = {}): FrameAnswer => ({ hasTab: true, readable: true, tuning: null, timeSignature: null, bars, confidence: 'high', ...o })
const kept = (t: number, how: Kept['how'] = 'page', shift = 0): Kept => ({ t, how, shift, rows: null, sameAs: null })
const frets = (r: ReturnType<typeof joinFrames>) => r.answer.bars.map(b => (b.beats[0]!.rest ? '-' : b.beats[0]!.notes[0]!.fret))

test('pages append, and a bar repeated on the next page stays', () => {
  const r = joinFrames([{ kept: kept(0, 'start'), answer: frame([bar(1), bar(2)]) }, { kept: kept(4), answer: frame([bar(2), bar(3)]) }], 6)
  expect(frets(r)).toEqual([1, 2, 2, 3])
  expect(r.check).toEqual([])
})

/** A scrolling tab with bars 0.4 wide; frame n is scrolled by 0.5 n. */
function scrolled(all: number[], shifts: number[], jitter = 0.03) {
  let off = 0
  return shifts.map((s, i) => {
    off += s
    const bars = all.flatMap((f, b) => {
      const l = b * 0.4 - off, r = l + 0.4
      if (r <= 0.04 || l >= 0.96) return []
      const j = (b % 2 ? 1 : -1) * jitter
      const cutLeft = l < -0.001, cutRight = r > 1.001
      return [bar(cutLeft || cutRight ? 23 : f, { left: Math.max(0, l + j), right: Math.min(1, r + j), cutLeft, cutRight })]
    })
    return { kept: kept(i * 3, i ? 'scroll' : 'start', s), answer: frame(bars) }
  })
}

test('scroll frames count a bar seen twice once, also when all bars are the same riff', () => {
  expect(frets(joinFrames(scrolled([1, 2, 3, 4, 5, 6], [0, 0.5, 0.5, 0.4]), 6))).toEqual([1, 2, 3, 4, 5, 6])
  expect(frets(joinFrames(scrolled([5, 5, 5, 5, 5, 5], [0, 0.5, 0.5, 0.4]), 6))).toEqual([5, 5, 5, 5, 5, 5])
})

test('a complete bar replaces the cut reading of it, in either order', () => {
  const cutFirst = joinFrames([
    { kept: kept(0, 'start'), answer: frame([bar(1, { left: 0, right: 0.6 }), bar(9, { left: 0.6, right: 1, cutRight: true })]) },
    { kept: kept(3, 'scroll', 0.5), answer: frame([bar(8, { left: 0, right: 0.1, cutLeft: true }), bar(2, { left: 0.1, right: 0.7 })]) },
  ], 6)
  expect(frets(cutFirst)).toEqual([1, 2])
  expect(cutFirst.check).toEqual([])
})

test('two complete readings that differ: the later wins and the bar is in check', () => {
  const r = joinFrames([
    { kept: kept(0, 'start'), answer: frame([bar(1, { left: 0, right: 0.5 }), bar(7, { left: 0.5, right: 1 })]) },
    { kept: kept(3, 'scroll', 0.5), answer: frame([bar(8, { left: 0, right: 0.5 }), bar(3, { left: 0.5, right: 1 })]) },
  ], 6)
  expect(frets(r)).toEqual([1, 8, 3])
  expect(r.check).toEqual([2])
})

test('a frame without tab is skipped; an unreadable one leaves an empty bar with its time', () => {
  const r = joinFrames([
    { kept: kept(0, 'start'), answer: frame([], { hasTab: false }) },
    { kept: kept(4), answer: frame([bar(1)]) },
    { kept: kept(34), answer: frame([], { readable: false }) },
    { kept: kept(40), answer: frame([bar(2)]) },
  ], 6)
  expect(frets(r)).toEqual([1, '-', 2])
  expect(r.unread).toEqual([{ t: 34, bar: 2, item: 2 }])
})

test('an unreadable frame inside a scroll keeps its place', () => {
  const s = scrolled([1, 2, 3, 4, 5, 6], [0, 0.5, 0.5, 0.4])
  s[2]!.answer = frame([], { readable: false })
  const r = joinFrames(s, 6)
  expect(r.unread).toHaveLength(1)
  expect(frets(r)[r.unread[0]!.bar - 1]).toBe('-')
  expect(frets(r).filter(f => f !== '-' && f !== 23)).toEqual([1, 2, 3, 5, 6])
})

test('fret 30 in one bar empties that bar only', () => {
  const r = joinFrames([{ kept: kept(2, 'start'), answer: frame([bar(1), bar(30), bar(3)]) }], 6)
  expect(frets(r)).toEqual([1, '-', 3])
  expect(r.unread).toEqual([{ t: 2, bar: 2, item: 0 }])
})

test('no readable frame throws AnswerError; a different string count is reported by the song check', () => {
  expect(() => joinFrames([{ kept: kept(0, 'start'), answer: frame([], { readable: false }) }], 6)).toThrow(AnswerError)
  expect(() => joinFrames([{ kept: kept(0, 'start'), answer: frame([], { hasTab: false }) }], 6)).toThrow(AnswerError)
  const seven = joinFrames([{ kept: kept(0, 'start'), answer: frame([bar(1)], { tuning: ['E', 'B', 'G', 'D', 'A', 'E', 'B'] }) }], 6)
  expect(() => answerToMeasures(seven.answer, createScore())).toThrow('The image has 7 strings; the song has 6. Choose a tuning with 7 strings at the top first.')
})

test('the lowest confidence and the first tuning and meter shown are used', () => {
  const r = joinFrames([
    { kept: kept(0, 'start'), answer: frame([bar(1)]) },
    { kept: kept(4), answer: frame([bar(2)], { confidence: 'low', tuning: ['D', 'A', 'F', 'C', 'G', 'C'], timeSignature: { num: 7, den: 8 } }) },
  ], 6)
  expect(r.answer).toMatchObject({ confidence: 'low', tuning: ['D', 'A', 'F', 'C', 'G', 'C'], timeSignature: { num: 7, den: 8 } })
})

test('switching frames off keeps the distance of a scroll and the start of a run', () => {
  const all = [kept(0, 'start'), kept(3, 'scroll', 0.4), kept(6, 'scroll', 0.3), kept(9, 'page')]
  expect(pickFrames(all, [true, false, true, true])).toEqual([all[0], { ...all[2], shift: 0.7 }, all[3]])
  expect(pickFrames(all, [false, true, true, false])).toEqual([{ ...all[1], how: 'page', shift: 0 }, all[2]])
})

test('FRAMES_SCHEMA is strict at every level, and answers are checked', () => {
  const walk = (node: unknown, path: string): void => {
    if (!node || typeof node !== 'object') return
    const o = node as Record<string, unknown>
    if (o.type === 'object' || (Array.isArray(o.type) && o.type.includes('object'))) {
      expect(o.additionalProperties, path).toBe(false)
      expect([...(o.required as string[])].sort(), path).toEqual(Object.keys(o.properties as object).sort())
    }
    for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`)
  }
  walk(FRAMES_SCHEMA, 'schema')
  const ok = { frames: [frame([bar(1)])] }
  expect(parse(ok, 1)).toEqual(ok.frames)
  expect(() => parse(ok, 2)).toThrow(AnswerError)
  expect(() => parse({ frames: [{ ...frame([]), bars: 'no' }] }, 1)).toThrow(AnswerError)
  expect(parse({ frames: [frame([bar(1, { left: -3, right: 9 })])] }, 1)[0]!.bars[0]).toMatchObject({ left: 0, right: 1 })
})

test('sections from a video are named From video, counted apart from images', () => {
  const s = createScore()
  expect(nextDraftName(s, 'From video')).toBe('From video')
  s.sections[0]!.name = 'From video'
  expect(nextDraftName(s, 'From video')).toBe('From video 2')
  expect(nextDraftName(s)).toBe('From image')
  expect(insertDraft(s, [], null, 'From video')[0]).toMatchObject({ type: 'addSection', name: 'From video 2' })
})

test('one slip onto a string the song lacks empties one bar; a whole tab on it is another string count', () => {
  const on7 = (): FrameBar => { const b = bar(1); b.beats[0]!.notes[0]!.string = 7; return b }
  expect(frets(joinFrames([{ kept: kept(0, 'start'), answer: frame([bar(1), on7(), bar(3), bar(4), bar(5)]) }], 6))).toEqual([1, '-', 3, 4, 5])
  const seven = joinFrames([{ kept: kept(0, 'start'), answer: frame([on7(), bar(2)]) }], 6)
  expect(() => answerToMeasures(seven.answer, createScore())).toThrow('The image has 7 strings; the song has 6. Choose a tuning with 7 strings at the top first.')
})

test('a bar too wide for any frame is there once and is in check', () => {
  // bars 0.8 wide, frames 0.5 apart: bar 2 spans 0.8-1.6, whole in no frame
  const r = joinFrames([
    { kept: kept(0, 'start'), answer: frame([bar(1, { left: 0, right: 0.8 }), bar(21, { left: 0.8, right: 1, cutRight: true })]) },
    { kept: kept(3, 'scroll', 0.5), answer: frame([bar(11, { left: 0, right: 0.3, cutLeft: true }), bar(22, { left: 0.3, right: 1, cutRight: true })]) },
    { kept: kept(6, 'scroll', 0.5), answer: frame([bar(23, { left: 0, right: 0.6, cutLeft: true }), bar(3, { left: 0.6, right: 1, cutRight: true })]) },
  ], 6)
  expect(frets(r)).toEqual([1, 22, 3])
  expect(r.check).toEqual([2, 3])
})

test('bars of one picture keep their reading order even when their positions are off', () => {
  const r = joinFrames([
    { kept: kept(0, 'start'), answer: frame([bar(1, { left: 0, right: 0.4 }), bar(2, { left: 0.4, right: 0.8 })]) },
    { kept: kept(3, 'scroll', 0.4), answer: frame([bar(2, { left: 0, right: 0.4 }), bar(3, { left: 0.7, right: 1 }), bar(4, { left: 0.45, right: 0.6 })]) },
  ], 6)
  expect(frets(r)).toEqual([1, 2, 3, 4])
})

const long = (fret: number, durations: FrameBar['beats'][number]['duration'][], at: Partial<FrameBar>) => bar(fret, { ...at, beats: durations.map(duration => ({ ...bar(fret).beats[0]!, duration })) })

test('of two readings of a bar, the one that fills the bar is kept, whichever came first', () => {
  const right: FrameBar['beats'][number]['duration'][] = ['1/2', '1/2'], wrong: typeof right = ['1/2', '1/4']
  for (const [a, b] of [[right, wrong], [wrong, right]] as const) {
    const r = joinFrames([
      { kept: kept(0, 'start'), answer: frame([bar(1, { left: 0, right: 0.5 }), long(2, [...a], { left: 0.5, right: 1 })]) },
      { kept: kept(3, 'scroll', 0.5), answer: frame([long(2, [...b], { left: 0, right: 0.5 }), bar(3, { left: 0.5, right: 1 })]) },
    ], 6)
    expect(r.answer.bars[1]!.beats.map(x => x.duration)).toEqual(right)
    expect(r.check).toEqual([2])
  }
})

test('a bar that is too short or too long for the meter is in check; a pickup, the last bar and an unknown meter are not', () => {
  const at = (i: number) => ({ left: i * 0.2, right: i * 0.2 + 0.2 })
  const one = (bars: FrameBar[], o: Partial<FrameAnswer> = {}) => joinFrames([{ kept: kept(0, 'start'), answer: frame(bars, o) }], 6).check
  expect(one([long(1, ['1/4'], at(0)), bar(2, at(1)), long(3, ['1/2', '1/4'], at(2)), bar(4, at(3)), long(5, ['1/2'], at(4))])).toEqual([3])
  // most bars disagree with 4/4: the meter was not read, not the bars
  expect(one([1, 2, 3, 4].map((f, i) => long(f, ['1/2', '1/4'], at(i))))).toEqual([])
  expect(one([1, 2, 3, 4].map((f, i) => long(f, ['1/2', '1/4'], at(i))), { timeSignature: { num: 3, den: 4 } })).toEqual([])
})

test('a bar whose text cannot be read is one empty bar, not a failed answer', () => {
  const raw = { frames: [{ ...frame([]), bars: [{ left: 0, right: 0.5, cut: '', beats: '8:3/2 8:3/2 4:3/2 2:3/2' }, { left: 0.5, right: 1, cut: 'R', beats: 'eighth on 3' }] }] }
  const [f] = parseFrames(raw, 1)
  expect(f!.bars.map(b => [b.beats.length, b.cutLeft, b.cutRight])).toEqual([[4, false, false], [0, false, true]])
  const r = joinFrames([{ kept: kept(0, 'start'), answer: f! }], 6)
  expect(r.unread.map(u => u.bar)).toEqual([2])
})

test('without a time signature 4/4 is only believed when most bars fit it', () => {
  const beats = (...d: FrameBar['beats'][number]['duration'][]): FrameBar['beats'] => d.map(duration => ({ ...bar(5).beats[0]!, duration }))
  const three = beats('1/4', '1/4', '1/4'), four = beats('1/2', '1/4', '1/4')
  // a waltz: the reading that comes to 4/4 is the wrong one, the later one is kept as before
  const first = frame([bar(0, { beats: three, left: 0, right: 0.3 }), bar(0, { beats: three, left: 0.3, right: 0.6 }), bar(0, { beats: four, left: 0.6, right: 0.9 })])
  const second = frame([bar(0, { beats: three, left: 0.1, right: 0.4 }), bar(0, { beats: three, left: 0.4, right: 0.7 })])
  const r = joinFrames([{ kept: kept(0, 'start'), answer: first }, { kept: kept(2, 'scroll', 0.5), answer: second }], 6)
  expect(r.answer.bars.map(b => b.beats.length)).toEqual([3, 3, 3, 3])
  expect(r.answer.bars[2]!.beats.map(b => b.duration)).toEqual(['1/4', '1/4', '1/4'])
})
