import type { Gray } from '../../../src/plugins/tabFromImage/video/detect'
import type { FrameAnswer, FrameBar } from '../../../src/plugins/tabFromImage/video/frames'
import { parseBeats } from '../../../src/plugins/tabFromImage/beatText'
import { checkStrings, drawnColumns } from '../../../src/plugins/tabFromImage/video/strings'

const FONT: Record<string, string[]> = {
  0: ['###', '#.#', '#.#', '#.#', '###'], 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['###', '..#', '###', '#..', '###'], 3: ['###', '..#', '###', '..#', '###'],
  4: ['#.#', '#.#', '###', '..#', '..#'], 5: ['###', '#..', '###', '..#', '###'], 6: ['###', '#..', '###', '#.#', '###'], 7: ['###', '..#', '..#', '..#', '..#'],
  8: ['###', '#.#', '###', '#.#', '###'], 9: ['###', '#.#', '###', '..#', '###'],
}
const GAP = 25, TOP = 60, STEP = 50
/** Draws bars of eight places; a place is notes like '3/12' or '1/5+2/7', or '' for nothing. */
function draw(bars: string[][], o: { paper?: number; ink?: number; hide?: number } = {}): Gray {
  const { paper = 250, ink = 20 } = o, width = bars.length * (STEP * 8 + 20) + 20, height = 260, data = new Uint8Array(width * height).fill(paper)
  const put = (x: number, y: number, v = ink) => { if (x >= 0 && x < width && y >= 0 && y < height) data[y * width + x] = v }
  for (let s = 0; s < 6; s++) for (let x = 0; x < width; x++) put(x, TOP + s * GAP, Math.round((paper + ink) / 2))
  bars.forEach((places, b) => {
    const left = 10 + b * (STEP * 8 + 20)
    for (let y = TOP; y <= TOP + 5 * GAP; y++) for (let k = 0; k < 2; k++) put(left + k, y)
    places.forEach((place, i) => place.split('+').filter(Boolean).forEach(n => {
      const [s, fret] = n.split('/') as [string, string], y0 = TOP + (Number(s) - 1) * GAP - 8, x0 = left + 25 + i * STEP
      for (let y = -1; y < 16; y++) for (let x = -3; x < fret.length * 12 + 1; x++) put(x0 + x, y0 + y, paper)
      ;[...fret].forEach((d, k) => FONT[d]!.forEach((row, j) => [...row].forEach((c, r) => {
        if (c === '#') for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) put(x0 + k * 12 + r * 3 + x, y0 + j * 3 + y)
      })))
    }))
  })
  if (o.hide !== undefined) for (let y = 20; y < 230; y++) for (let x = 0; x < 30; x++) put(10 + 25 + o.hide * STEP - 8 + x, y, Math.round(paper * 0.4 + ink * 0.6))
  return { width, height, data }
}
function answer(bars: string[]): FrameAnswer {
  const total = bars.length * (STEP * 8 + 20) + 20
  return { hasTab: true, readable: true, tuning: null, timeSignature: null, confidence: 'high', bars: bars.map((t, b): FrameBar => ({
    beats: parseBeats(t)!, left: (10 + b * (STEP * 8 + 20)) / total, right: (10 + (b + 1) * (STEP * 8 + 20)) / total, cutLeft: false, cutRight: false })) }
}
const text = (a: FrameAnswer) => a.bars.map(b => b.beats.map(x => x.notes.map(n => `${n.string}/${n.fret}`).join('+') || 'r').join(' '))
const eighths = (places: string[]) => places.map(p => '8:' + (p || 'r')).join(' ')
const ONE = ['4/3', '1/8', '5/0', '1/0', '5/3', '5/2', '3/0', '1/5'], TWO = ['5/10', '2/7', '3/8', '4/2', '1/12', '4/12', '4/7', '1/3']

test('finds every number with its string, on light and on dark paper', () => {
  for (const colours of [{}, { paper: 15, ink: 235 }]) {
    const found = drawnColumns(draw([ONE, TWO], colours), 6)!
    expect(found.map(c => c.notes.map(n => n.string).join('+'))).toEqual([...ONE, ...TWO].map(n => n[0]))
    expect(found.slice(8).map(c => c.notes[0]!.wide)).toEqual(TWO.map(n => n.length > 3))
  }
})
test('a picture with another number of lines is left alone', () => {
  expect(drawnColumns(draw([ONE]), 7)).toBeNull()
  const a = answer([eighths(ONE)])
  expect(checkStrings(a, { width: 300, height: 100, data: new Uint8Array(30000).fill(200) }, 6)).toEqual({ answer: a, moved: 0 })
})
test('right strings stay as they are', () => {
  const a = answer([eighths(ONE), eighths(TWO)]), r = checkStrings(a, draw([ONE, TWO]), 6)
  expect(r.moved).toBe(0)
  expect(text(r.answer)).toEqual(text(a))
})
test('notes on the string beside the right one are put back, several in one bar too', () => {
  const wrong = ['5/3', '1/8', '6/0', '1/0', '6/3', '6/2', '3/0', '1/5']
  const r = checkStrings(answer([eighths(wrong), eighths(TWO)]), draw([ONE, TWO]), 6)
  expect(r.moved).toBe(4)
  expect(text(r.answer)).toEqual([ONE.join(' '), TWO.join(' ')])
})
test('a tied note goes with the note it rings on from; its length and marks stay', () => {
  const r = checkStrings(answer(['4:3/9v 8:3/9t 8:2/7 4:5/3 4:1/5', eighths(TWO)]), draw([['2/9', '', '', '2/7', '5/3', '', '1/5', ''], TWO]), 6)
  expect(text(r.answer)[0]).toBe('2/9 2/9 2/7 5/3 1/5')
  expect(r.answer.bars[0]!.beats[0]).toMatchObject({ duration: '1/4', notes: [{ fret: 9, techniques: ['vibrato'] }] })
})
test('one note of a chord is moved, the others stay', () => {
  const r = checkStrings(answer(['4:6/3+5/2 4:1/5+3/7 2:4/2']), draw([['6/3+5/2', '', '1/5+2/7', '', '4/2', '', '', '']]), 6)
  expect(text(r.answer)).toEqual(['6/3+5/2 1/5+2/7 4/2'])
})
test('a number hidden by the playhead does not push its neighbours onto other strings', () => {
  const places = ['3/9', '2/9', '2/12', '1/5', '1/7', '4/2', '3/2', '1/3'], a = answer([eighths(places)])
  const r = checkStrings(a, draw([places], { hide: 0 }), 6)
  expect(r.moved).toBe(0)
})
test('a bar with a note too many or too few is not touched', () => {
  const extra = answer([eighths(['4/3', '1/8', '6/0', '1/0', '2/9', '5/3', '5/2', '3/0', '1/5'])])
  expect(checkStrings(extra, draw([ONE]), 6).moved).toBe(0)
})
test('when most notes seem to be on other strings it is the lines that were not found right', () => {
  const lower = ONE.map(n => `${Number(n[0]) + 1}${n.slice(1)}`)
  expect(checkStrings(answer([eighths(lower)]), draw([ONE]), 6).moved).toBe(0)
})
test('a tied note does not take the place of the wrong note before it', () => {
  const places = ['2/10', '', '2/8', '', '2/5', '', '2/7', '']
  const r = checkStrings(answer(['8:2/10 8:2/10t 8:3/8 8:2/8t 8:2/5 8:2/5t 8:2/7 8:2/7t']), draw([places]), 6)
  expect(text(r.answer)[0]).toBe('2/10 2/10 2/8 2/8 2/5 2/5 2/7 2/7')
})
test('a whole bar on the string beside the right one is put back, with the note tied over into it', () => {
  const one = ['2/9', '', '2/12', '', '1/5', '', '2/7', ''], two = ['2/7', '2/8', '', '', '', '', '2/10', '']
  const r = checkStrings(answer(['4:2/9 4:2/12 4:1/5 4:2/7', '8:1/7t 8:1/8v 2:1/8t 4:1/10', eighths(TWO)]), draw([one, two, TWO]), 6)
  expect(text(r.answer)).toEqual(['2/9 2/12 1/5 2/7', '2/7 2/8 2/8 2/10', TWO.join(' ')])
})
test('a tied note that is not drawn again stays on the string it rings on', () => {
  const r = checkStrings(answer(['4:2/9 4:3/9t 4:1/5 4:2/7']), draw([['2/9', '', '', '', '1/5', '', '2/7', '']]), 6)
  expect(text(r.answer)[0]).toBe('2/9 2/9 1/5 2/7')
})
test('a tied note is not pulled to a string the picture does not confirm', () => {
  // the 7 under the playhead may be on any string; the tied one is drawn again on string 1
  const r = checkStrings(answer([eighths(TWO), '4:4/2 4:2/5 4:3/3 4:2/7', '4:1/7t 4:1/8 4:2/5 4:3/2']),
    draw([TWO, ['4/2', '', '2/5', '', '3/3', '', '', ''], ['1/7', '', '1/8', '', '2/5', '', '3/2', '']]), 6)
  expect(text(r.answer)[2]).toBe('1/7 1/8 2/5 3/2')
})
test('a hidden number and a bend arrow on another string do not make up for each other', () => {
  const places = ['3/9', '2/7', '4/5', '4/7', '3/7', '3/5', '4/7', '4/5'], picture = draw([places, TWO], { hide: 2 })
  // the arrow of the bend goes up from the 7 and crosses string 1
  for (let y = 40; y < TOP + GAP - 10; y++) for (let k = 0; k < 3; k++) picture.data[y * picture.width + 10 + 25 + STEP + 20 + k] = 20
  const a = answer([eighths(places).replace('2/7', '2/7b(full)'), eighths(TWO)]), r = checkStrings(a, picture, 6)
  expect(r.moved).toBe(0)
  expect(text(r.answer)).toEqual(text(a))
})
test('a note is never moved further than to the next string', () => {
  const far = ['4/3', '1/8', '5/0', '4/0', '5/3', '5/2', '3/0', '1/5']
  expect(checkStrings(answer([eighths(far), eighths(TWO)]), draw([ONE, TWO]), 6).moved).toBe(0)
})
test('lines found one string off do not move a riff that goes up and down', () => {
  const riff = ['3/5', '4/7', '3/5', '4/7', '3/5', '4/7', '3/5', '4/7'], seen = riff.map(n => `${Number(n[0]) + 1}${n.slice(1)}`)
  expect(checkStrings(answer([1, 2, 3, 4].map(() => eighths(riff))), draw([1, 2, 3, 4].map(() => seen)), 6).moved).toBe(0)
})
