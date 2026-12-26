import { applyEdit, type Edit } from '../../src/core/edits'
import { createScore, type Score } from '../../src/core/model'
import { readingOrder } from '../../src/core/order'
import { handleKey } from '../../src/editor/keymap'
import { layoutTab, REPEAT_PAD, TAB } from '../../src/render/tabLayout'
import { renderTabSvg } from '../../src/render/tabSvg'

const apply = (s: Score, ...e: Edit[]) => e.reduce(applyEdit, s)
const count = (svg: string, needle: string) => svg.split(needle).length - 1
const svgOf = (s: Score) => renderTabSvg(s, layoutTab(s, 3000), null)

/** Riff 1 (2 measures) → Verse → Riff 1 again. */
function song(): Score {
  let s = createScore()
  const riff = s.sections[0]!.id
  s = apply(s,
    { type: 'addMeasure', sectionId: riff, at: 1, measureId: 'R2' },
    { type: 'addSection', sectionId: 'V', name: 'Verse', measureId: 'V1', placementId: 'PV', at: 1 },
    { type: 'placeSection', sectionId: riff, placementId: 'PR2', at: 2 })
  return s
}

test('each placement draws its section label; a linked section gets ⛓ on every placement', () => {
  const svg = svgOf(song())
  expect(count(svg, 'class="s-label"')).toBe(3)
  expect(svg).toContain('>Riff 1<')
  expect(svg).toContain('>Verse<')
  expect(count(svg, 'class="s-linked"')).toBe(2)
})

test('repeat ×3 draws start/end repeat signs on both staves and one ×3, measures drawn once', () => {
  let s = createScore()
  s = apply(s, { type: 'setRepeat', placementId: s.songOrder[0]!.id, repeat: 3 })
  const layout = layoutTab(s, 3000)
  expect(layout.systems.flatMap(x => x.measures)).toHaveLength(1)
  const svg = renderTabSvg(s, layout, null)
  expect(count(svg, 'class="s-rep-thick"')).toBe(4)
  expect(count(svg, 'class="s-rep-dot"')).toBe(4 * 2) // 4 signs (start/end × 2 staves), 2 dots each
  expect(count(svg, 'class="s-rep-count"')).toBe(1)
  expect(svg).toContain('>×3<')
})

test('placement boundary without repeat draws a double barline on both staves', () => {
  const svg = svgOf(song())
  expect(count(svg, 'class="s-double"')).toBe(2 * 2) // 2 boundaries (Riff→Verse, Verse→Riff) × 2 staves
})

test('linked editing: a fret set at the second placement appears twice in the SVG', () => {
  let s = song()
  const refs = readingOrder(s)
  const second = refs.findIndex((r, i) => i > 0 && r.placementId === 'PR2')
  s = apply(s, { type: 'setNote', measureId: refs[second]!.measureId, beat: 0, string: 0, fret: 17 })
  expect(count(svgOf(s), '>17<')).toBe(2)
})

test('repeat padding widens only the first/last measure of a repeated placement', () => {
  let s = song()
  const plain = layoutTab(s, 3000).systems[0]!.measures.map(m => m.width)
  s = apply(s, { type: 'setRepeat', placementId: s.songOrder[0]!.id, repeat: 2 })
  const rep = layoutTab(s, 3000).systems[0]!.measures.map(m => m.width)
  expect(rep[0]! - plain[0]!).toBe(REPEAT_PAD)
  expect(rep[1]! - plain[1]!).toBe(REPEAT_PAD)
  expect(rep.slice(2)).toEqual(plain.slice(2))
  expect(TAB.measurePad).toBe(14)
})

test('cursor →: last beat of a ×3 placement moves to the next placement', () => {
  let s = song()
  s = apply(s, { type: 'setRepeat', placementId: s.songOrder[0]!.id, repeat: 3 })
  // make both Riff measures full (4 quarters) so → does not insert a beat
  for (const id of s.sections[0]!.measureIds) for (let b = 1; b < 4; b++) s = apply(s, { type: 'insertBeat', measureId: id, at: b, duration: { value: 4, dots: 0 } })
  const r = handleKey(s, { ref: 1, beat: 3, string: 0, duration: { value: 4, dots: 0 } }, null, { key: 'ArrowRight', ctrl: false, shift: false, alt: false, time: 0 })
  expect(r.cursor.ref).toBe(2)
  expect(readingOrder(s)[r.cursor.ref]!.placementId).toBe('PV')
})

test('with a very high first note the label stands over it and the bar number beside it', () => {
  let s = createScore()
  s = apply(s, { type: 'setNote', measureId: s.measures[0]!.id, beat: 0, string: 0, fret: 24 })
  const svg = svgOf(s)
  const ly = Number(svg.match(/class="s-label" x="[-\d.]+" y="([-\d.]+)"/)![1])
  const [, nx, ny] = svg.match(/class="n-measure" x="([-\d.]+)" y="([-\d.]+)"/)!.map(Number) as [number, number, number]
  const [, hx, hy] = svg.match(/class="n-head(?:-open)?" cx="([\d.]+)" cy="([\d.]+)"/)!.map(Number) as [number, number, number]
  expect(ly).toBeGreaterThan(8)
  expect(ly).toBeLessThan(hy - 4)
  expect(ny).toBeGreaterThan(ly)
  expect(nx + 18).toBeLessThan(hx - 8) // three digits still fit before its ledger lines
})

test('the section label stays above an up-stem beam of a wide chord, the bar number left of it', () => {
  let s = createScore()
  const m = s.measures[0]!.id
  s = apply(s,
    { type: 'setDuration', measureId: m, beat: 0, duration: { value: 8, dots: 0 } },
    { type: 'insertBeat', measureId: m, at: 1, duration: { value: 8, dots: 0 } },
    { type: 'setNote', measureId: m, beat: 0, string: 5, fret: 0 },
    { type: 'setNote', measureId: m, beat: 0, string: 0, fret: 12 },
    { type: 'setNote', measureId: m, beat: 1, string: 5, fret: 0 })
  const svg = svgOf(s)
  const beamY = Number(svg.match(/class="n-beam" x="[-\d.]+" y="([-\d.]+)"/)![1])
  const ly = Number(svg.match(/class="s-label" x="[-\d.]+" y="([-\d.]+)"/)![1])
  const ny = Number(svg.match(/class="n-measure" x="[-\d.]+" y="([-\d.]+)"/)![1])
  expect(ny).toBeGreaterThan(ly)
  expect(ly).toBeLessThan(beamY - 2)
  expect(ly).toBeGreaterThan(0)
})

test('a name longer than its short section is cut before the next name, and stays readable on hover', () => {
  let s = createScore()
  s = apply(s, { type: 'renameSection', sectionId: s.sections[0]!.id, name: 'A very long name for one empty bar of music' },
    { type: 'addSection', sectionId: 'V', name: 'Verse', measureId: 'V1', placementId: 'PV', at: 1 })
  const svg = svgOf(s), labels = [...svg.matchAll(/class="s-label" x="([\d.]+)" y="[-\d.]+">(?:<title>([^<]*)<\/title>)?([^<]*)</g)]
  expect(labels).toHaveLength(2)
  const [, x, title, shown] = labels[0]!
  expect(shown).toMatch(/…$/)
  expect(title).toBe('A very long name for one empty bar of music')
  expect(Number(x) + shown!.length * 6.6).toBeLessThan(Number(labels[1]![1]))
  // the last one on the line has room
  expect(labels[1]![3]).toBe('Verse')
  expect(labels[1]![2]).toBeUndefined()
})
