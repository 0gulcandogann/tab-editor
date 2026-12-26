import { layoutTab, tabTop, staffTop, keySigWidth, TAB } from '../../src/render/tabLayout'
import { renderNotationSvg } from '../../src/render/notationSvg'
import { renderTabSvg } from '../../src/render/tabSvg'
import { NOTATION } from '../../src/notation/geometry'
import { applyEdit, type Edit } from '../../src/core/edits'
import { createScore, type DurationValue, type Score } from '../../src/core/model'
import { TUNINGS } from '../../src/core/tuning'

const count = (svg: string, needle: string) => svg.split(needle).length - 1

/** One measure filled with `n` beats of `value`, each a note on (string, fret) unless rest. */
function measureOf(n: number, value: DurationValue, note: { string: number; fret: number } | null, opts: { tuning?: number[] } = {}): Score {
  let s = createScore(opts)
  const measureId = s.measures[0]!.id
  const edits: Edit[] = [{ type: 'setDuration', measureId, beat: 0, duration: { value, dots: 0 } }]
  for (let i = 1; i < n; i++) edits.push({ type: 'insertBeat', measureId, at: i, duration: { value, dots: 0 } })
  if (note) for (let i = 0; i < n; i++) edits.push({ type: 'setNote', measureId, beat: i, ...note })
  s = edits.reduce(applyEdit, s)
  return s
}
const svgOf = (s: Score) => renderNotationSvg(s, layoutTab(s, 2000), null)

test('layout: notation block above tab', () => {
  const s = createScore()
  const sys = layoutTab(s, 1000).systems[0]!
  expect(staffTop(sys)).toBe(sys.y + sys.above)
  expect(tabTop(sys)).toBeGreaterThan(staffTop(sys) + 4 * NOTATION.lineGap + 40)
})

test('key signature width shifts the first measure right', () => {
  expect(keySigWidth(0)).toBe(0)
  expect(keySigWidth(1)).toBe(0) // behind the clef there is room for one or two signs
  expect(keySigWidth(7)).toBeGreaterThan(keySigWidth(-5))
  const s = applyEdit(createScore(), { type: 'setKeySignature', keySignature: 3 })
  expect(layoutTab(s, 1000).systems[0]!.measures[0]!.x).toBe(TAB.clefWidth + keySigWidth(3))
})

test('renders 5 staff lines, a clef and the first time signature', () => {
  const svg = svgOf(createScore())
  expect(count(svg, 'class="n-line"')).toBe(5)
  expect(count(svg, 'class="n-clef"')).toBe(1)
  expect(count(svg, 'class="n-ts"')).toBe(2)
})

test('Drop C open low string: 4 ledger lines and the head stays above the tab', () => {
  const s = measureOf(1, 4, { string: 5, fret: 0 }, { tuning: TUNINGS['Drop C'] })
  const layout = layoutTab(s, 2000)
  const svg = renderNotationSvg(s, layout, null)
  expect(count(svg, 'class="n-ledger"')).toBe(4)
  const cy = Number(svg.match(/class="n-head"[^>]*cy="([\d.]+)"/)?.[1] ?? svg.match(/cy="([\d.]+)"[^>]*class="n-head"/)?.[1])
  expect(cy).toBeGreaterThan(0)
  expect(cy + NOTATION.headRy).toBeLessThan(tabTop(layout.systems[0]!) - layout.systems[0]!.band)
})

test('8 eighths in 4/4 → 4 beams, 0 flags; one lone eighth → 1 flag', () => {
  const svg = svgOf(measureOf(8, 8, { string: 0, fret: 0 }))
  expect(count(svg, 'class="n-beam"')).toBe(4)
  expect(count(svg, 'class="n-flag"')).toBe(0)
  const lone = svgOf(measureOf(1, 8, { string: 0, fret: 0 }))
  expect(count(lone, 'class="n-flag"')).toBe(1)
  expect(count(lone, 'class="n-beam"')).toBe(0)
})

test('sixteenths get a secondary beam', () => {
  const svg = svgOf(measureOf(4, 16, { string: 0, fret: 0 }))
  expect(count(svg, 'class="n-beam"')).toBe(1)
  expect(count(svg, 'class="n-beam2"')).toBe(3)
})

test('9/8 with 9 eighths → 3 beams', () => {
  const s = measureOf(9, 8, { string: 0, fret: 0 })
  s.measures[0]!.timeSignature = { num: 9, den: 8 }
  expect(count(svgOf(s), 'class="n-beam"')).toBe(3)
})

test('F# twice in a measure → one sharp sign', () => {
  // Standard E, high E string fret 2 = F#5 sounding → written F#6; use G string fret 11 = F#4 sounding → F#5 written
  const svg = svgOf(measureOf(2, 4, { string: 2, fret: 11 }))
  expect(count(svg, 'class="n-acc"')).toBe(1)
})

test('key signature sharps are drawn with n-keysig', () => {
  const s = applyEdit(createScore(), { type: 'setKeySignature', keySignature: 2 })
  expect(count(svgOf(s), 'class="n-acc n-keysig"')).toBe(2)
})

test('rest renders n-rest and no head', () => {
  const svg = svgOf(createScore())
  expect(svg).toContain('n-rest')
  expect(svg).not.toContain('n-head')
})

test('half note has an open head', () => {
  expect(svgOf(measureOf(1, 2, { string: 0, fret: 0 }))).toContain('class="n-head-open"')
})

test('tied note draws an n-tie', () => {
  let s = measureOf(2, 4, { string: 1, fret: 3 })
  s = applyEdit(s, { type: 'toggleNoteFlag', measureId: s.measures[0]!.id, beat: 1, string: 1, flag: 'tieFromPrev' })
  expect(count(svgOf(s), 'class="n-tie"')).toBe(1)
})

test('cursor column is highlighted', () => {
  const s = createScore()
  expect(count(renderNotationSvg(s, layoutTab(s, 1000), { ref: 0, beat: 0, string: 0, duration: { value: 4, dots: 0 } }), 'class="n-cursor"')).toBe(1)
})

test('tab svg includes the notation and has no hard-coded colors', () => {
  const s = measureOf(4, 8, { string: 0, fret: 1 })
  const svg = renderTabSvg(s, layoutTab(s, 1000), null)
  expect(svg).toContain('n-line')
  expect(svg).not.toMatch(/fill="#|stroke="#/)
})

test('key signature glyphs sit on the right staff steps (sharps F C G D A E B, flats B E A D G C F)', () => {
  const ys = (k: number) => {
    const s = applyEdit(createScore(), { type: 'setKeySignature', keySignature: k })
    const layout = layoutTab(s, 1000)
    const top = staffTop(layout.systems[0]!)
    const svg = renderNotationSvg(s, layout, null)
    return [...svg.matchAll(/class="n-acc n-keysig"[^>]*y="([-\d.]+)"/g)].map(m => Number(m[1]) - top - 4)
  }
  const y = (step: number) => (8 - step) * 4
  expect(ys(7)).toEqual([8, 5, 9, 6, 3, 7, 4].map(y))
  expect(ys(-7)).toEqual([4, 7, 3, 6, 2, 5, 1].map(y))
})

test('fret 24 on the high E string stays inside the first system', () => {
  const s = measureOf(1, 4, { string: 0, fret: 24 })
  const svg = svgOf(s)
  const cy = Number(svg.match(/class="n-head"[^>]*cy="([-\d.]+)"/)![1])
  expect(cy - NOTATION.headRy).toBeGreaterThanOrEqual(0)
  const num = Number(svg.match(/class="n-measure"[^>]*y="([-\d.]+)"/)![1])
  expect(num).toBeLessThan(layoutTab(s, 2000).systems[0]!.above)
})

function twoNotes(first: Partial<import('../../src/core/model').Note>, secondFret: number | null): Score {
  let s = createScore()
  const measureId = s.measures[0]!.id
  const edits: Edit[] = [
    { type: 'setDuration', measureId, beat: 0, duration: { value: 4, dots: 0 } },
    { type: 'insertBeat', measureId, at: 1, duration: { value: 4, dots: 0 } },
    { type: 'setNote', measureId, beat: 0, string: 2, fret: 5 },
  ]
  if (secondFret !== null) edits.push({ type: 'setNote', measureId, beat: 1, string: 2, fret: secondFret })
  s = edits.reduce(applyEdit, s)
  Object.assign(s.measures[0]!.voices[0]!.beats[0]!.notes[0]!, first)
  return s
}

test('a hammer-on draws one n-slur between the two heads', () => {
  expect(count(svgOf(twoNotes({ hammerPull: true }, 7)), 'class="n-slur"')).toBe(1)
  expect(count(svgOf(twoNotes({}, 7)), 'class="n-slur"')).toBe(0)
})

test('a slide to the next note draws one n-slide line', () => {
  expect(count(svgOf(twoNotes({ slide: 'to-next' }, 7)), 'class="n-slide"')).toBe(1)
})

test('a hammer-on on the last beat of the song draws a short slur and does not throw', () => {
  const s = twoNotes({}, null)
  Object.assign(s.measures[0]!.voices[0]!.beats[1]!, { rest: false, notes: [{ string: 2, fret: 7, hammerPull: true, slide: 'to-next' }] })
  const out = svgOf(s)
  expect(count(out, 'class="n-slur"')).toBe(1)
  expect(count(out, 'class="n-slide"')).toBe(1)
})
