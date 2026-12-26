import { createScore, type Beat, type Note, type Score } from '../../src/core/model'
import { layoutTab } from '../../src/render/tabLayout'
import { renderTabSvg } from '../../src/render/tabSvg'

let id = 0
const beat = (notes: Note[], extra: Partial<Beat> = {}): Beat => ({ id: `b${id++}`, rest: false, duration: { value: 8, dots: 0 }, notes, ...extra })
/** One measure per list of beats. */
function song(...bars: Beat[][]): Score {
  const s = createScore()
  const sec = s.sections[0]!
  s.measures = bars.map((beats, i) => ({ id: `m${i}`, voices: [{ beats }], ...(i === 0 ? { timeSignature: { num: 4, den: 4 } } : {}) }))
  sec.measureIds = s.measures.map(m => m.id)
  return s
}
const svg = (s: Score, width = 3000) => renderTabSvg(s, layoutTab(s, width), null)
const count = (text: string, needle: string) => text.split(needle).length - 1
const texts = (text: string, cls: string) => [...text.matchAll(new RegExp(`class="${cls}(?: [^"]*)?"[^>]*>([^<]*)<`, 'g'))].map(m => m[1])

test('a full bend draws one t-bend and a label "full"; ½ and ¼ bends label "½" and "¼"', () => {
  const out = svg(song([
    beat([{ string: 1, fret: 7, bend: { semitones: 2 } }]),
    beat([{ string: 1, fret: 9, bend: { semitones: 1 } }]),
    beat([{ string: 0, fret: 12, bend: { semitones: 0.5 } }]),
  ]))
  expect(count(out, 'class="t-bend"')).toBe(3)
  expect(texts(out, 't-blbl')).toEqual(['full', '½', '¼'])
})

test('bend and release, and pre-bend, draw their own shapes', () => {
  const out = svg(song([
    beat([{ string: 1, fret: 8, bend: { semitones: 2, release: true } }]),
    beat([{ string: 1, fret: 10, bend: { semitones: 2, pre: true } }]),
  ]))
  expect(count(out, 'class="t-bend-release"')).toBe(1)
  expect(count(out, 'class="t-prebend"')).toBe(1)
  expect(texts(out, 't-blbl')).toEqual(['full', 'full'])
})

test('two bent notes in one beat draw two arrows and one label', () => {
  const out = svg(song([beat([{ string: 1, fret: 8, bend: { semitones: 2 } }, { string: 2, fret: 9, bend: { semitones: 2 } }])]))
  expect(count(out, 'class="t-bend"')).toBe(2)
  expect(texts(out, 't-blbl')).toEqual(['full'])
})

test('hammer-on to a higher fret labels H, to a lower fret P; a chain 5h7p5 draws two arcs', () => {
  const out = svg(song([
    beat([{ string: 3, fret: 5, hammerPull: true }]),
    beat([{ string: 3, fret: 7, hammerPull: true }]),
    beat([{ string: 3, fret: 5 }]),
  ]))
  expect(count(out, 'class="t-slur"')).toBe(2)
  expect(texts(out, 't-hp')).toEqual(['H', 'P'])
})

test('a hammer-on or slide on the last beat of a system draws a short mark and stays inside the system', () => {
  const s = song(
    [beat([{ string: 3, fret: 5 }]), beat([{ string: 3, fret: 7, hammerPull: true, slide: 'to-next' }])],
    [beat([{ string: 3, fret: 9 }])],
  )
  const layout = layoutTab(s, 200) // one measure per system
  expect(layout.systems.length).toBe(2)
  const out = renderTabSvg(s, layout, null)
  const sys = layout.systems[0]!
  const end = sys.measures[sys.measures.length - 1]!
  const right = end.x + end.width
  for (const cls of ['t-slur', 't-slide']) {
    const d = new RegExp(`class="${cls}"[^>]*`).exec(out)![0]
    const xs = [...d.matchAll(/(-?\d+(?:\.\d+)?)[ ,](-?\d+(?:\.\d+)?)/g)].map(m => Number(m[1]))
    expect(Math.max(...xs), cls).toBeLessThanOrEqual(right + 1)
  }
})

test('slide up and slide down lines go opposite ways; slide in and slide out draw their short lines', () => {
  const out = svg(song([
    beat([{ string: 3, fret: 5, slide: 'to-next' }]), beat([{ string: 3, fret: 7, slide: 'to-next' }]), beat([{ string: 3, fret: 5 }]),
    beat([{ string: 3, fret: 7, slideIn: true, slide: 'out' }]),
  ]))
  const lines = [...out.matchAll(/class="t-slide" x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/g)].map(m => Number(m[4]) - Number(m[2]))
  expect(lines).toHaveLength(2)
  expect(Math.sign(lines[0]!)).toBe(-1) // rising: y goes up
  expect(Math.sign(lines[1]!)).toBe(1)
  expect(count(out, 'class="t-slidein"')).toBe(1)
  expect(count(out, 'class="t-slideout"')).toBe(1)
})

test('five palm-muted beats draw one "P.M." label and one dashed line; a gap starts a second run', () => {
  const pm = (on: boolean) => beat([{ string: 5, fret: 0 }], on ? { palmMute: true } : {})
  const out = svg(song([pm(true), pm(true), pm(true), pm(true), pm(true), pm(false), pm(true), pm(true)]))
  expect(texts(out, 't-extlbl')).toEqual(['P.M.', 'P.M.'])
  expect(count(out, 'class="t-ext"')).toBe(2)
})

test('let ring and P.M. together sit on separate lines', () => {
  const out = svg(song([beat([{ string: 5, fret: 0, letRing: true }], { palmMute: true }), beat([{ string: 4, fret: 2, letRing: true }], { palmMute: true })]))
  const ys = [...out.matchAll(/class="t-extlbl" x="[\d.]+" y="([\d.]+)"[^>]*>([^<]*)</g)].map(m => [m[2], Number(m[1])] as const)
  expect(ys.map(y => y[0]).sort()).toEqual(['P.M.', 'let ring'])
  expect(ys[0]![1]).not.toBe(ys[1]![1])
})

test('vibrato draws a t-vib path; ghost shows (5); harmonic shows ‹12› and one N.H.', () => {
  const out = svg(song([
    beat([{ string: 1, fret: 10, vibrato: true }]),
    beat([{ string: 2, fret: 5, ghost: true }]),
    beat([{ string: 1, fret: 12, harmonic: true }, { string: 2, fret: 12, harmonic: true }]),
  ]))
  expect(count(out, 'class="t-vib"')).toBe(1)
  expect(out).toContain('>(5)<')
  expect(out).toContain('>‹12›<')
  expect(texts(out, 't-nh')).toEqual(['N.H.'])
})

test('a note with every technique set renders without throwing', () => {
  const all: Note = {
    string: 1, fret: 7, tieFromPrev: true, hammerPull: true, slideIn: true, slide: 'to-next', bend: { semitones: 3, release: true, pre: true },
    vibrato: true, dead: true, ghost: true, letRing: true, harmonic: true,
  }
  expect(() => svg(song([beat([all], { palmMute: true })]))).not.toThrow()
  // and with nothing after it in the song
  // a dead note does not bend; the other marks are still drawn
  expect(svg(song([beat([all])]))).toContain('t-slur')
  expect(svg(song([beat([{ ...all, dead: false }])]))).toContain('t-blbl')
})

test('a one-beat let ring or P.M. shows only its label, with no line or tick', () => {
  const out = svg(song([beat([{ string: 5, fret: 0, letRing: true }]), beat([{ string: 5, fret: 3 }])]))
  expect(texts(out, 't-extlbl')).toEqual(['let ring'])
  expect(count(out, 'class="t-ext"')).toBe(0)
  expect(count(out, 'class="t-tick"')).toBe(0)
})

test('a slide in is not drawn when the previous note already slides into this one', () => {
  const out = svg(song([beat([{ string: 3, fret: 9, slide: 'to-next' }]), beat([{ string: 3, fret: 5, slideIn: true }])]))
  expect(count(out, 'class="t-slide"')).toBe(1)
  expect(count(out, 'class="t-slidein"')).toBe(0)
})

// ---- review fixes: fixed rows in the band, chords, widths
import { tabTop, beatWidth } from '../../src/render/tabLayout'
const topOf = (s: Score) => tabTop(layoutTab(s, 3000).systems[0]!)
const labelY = (out: string, text: string) => {
  const m = new RegExp(`y="([\\d.]+)"[^>]*>${text.replace('.', '\\.')}<`).exec(out)
  return m ? Number(m[1]) : NaN
}

test('P.M., let ring, N.H. and vibrato sit on their own rows, clear of a top-string number box', () => {
  const s = song([
    beat([{ string: 0, fret: 0 }, { string: 5, fret: 0 }], { palmMute: true }),
    beat([{ string: 0, fret: 12, harmonic: true, letRing: true, vibrato: true }]),
  ])
  const top = topOf(s)
  const out = svg(s)
  const ys = { pm: labelY(out, 'P.M.'), lr: labelY(out, 'let ring'), nh: labelY(out, 'N.H.') }
  for (const y of Object.values(ys)) expect(y).toBeLessThanOrEqual(top - 9)
  expect(new Set(Object.values(ys)).size).toBe(3)
  // the P.M. line is drawn after the number boxes would not matter: it is above them
  const lineY = Number(/class="t-ext"[^>]*y1="([\d.]+)"/.exec(out)?.[1] ?? NaN)
  expect(Number.isNaN(lineY) || lineY < top - 9).toBe(true)
})

test('the let ring row does not move when P.M. appears elsewhere in the system', () => {
  const ring = beat([{ string: 3, fret: 2, letRing: true }])
  const a = svg(song([ring, beat([{ string: 5, fret: 0 }])]))
  const b = svg(song([ring, beat([{ string: 5, fret: 0 }], { palmMute: true })]))
  expect(labelY(a, 'let ring')).toBe(labelY(b, 'let ring'))
})

test('a chord bent by different amounts shows each amount, on separate arrows', () => {
  const out = svg(song([beat([{ string: 1, fret: 8, bend: { semitones: 1 } }, { string: 2, fret: 9, bend: { semitones: 2 } }])]))
  expect(texts(out, 't-blbl')).toEqual(['½', 'full'])
  const xs = [...out.matchAll(/class="t-bend" d="M[\d.]+ [\d.]+ C[\d.]+ [\d.]+, ([\d.]+)/g)].map(m => Number(m[1]))
  expect(new Set(xs).size).toBe(2)
})

test('a two-digit ghost or harmonic beat is wide enough for its box', () => {
  expect(beatWidth(beat([{ string: 0, fret: 12, ghost: true }]))).toBeGreaterThanOrEqual(32 + 8)
  expect(beatWidth(beat([{ string: 0, fret: 5, ghost: true }]))).toBe(beatWidth(beat([{ string: 0, fret: 5 }])))
})

test('a vibrato after a bend stays inside its beat', () => {
  const s = song([beat([{ string: 1, fret: 12, bend: { semitones: 2 }, vibrato: true }]), beat([{ string: 1, fret: 10, vibrato: true }])])
  const layout = layoutTab(s, 3000)
  const [b0, b1] = layout.systems[0]!.beats
  const out = renderTabSvg(s, layout, null)
  const firstVib = /class="t-vib" d="M([\d.]+) [\d.]+((?: q2 -4 4 0 q2 4 4 0)+)"/.exec(out)!
  const end = Number(firstVib[1]) + (firstVib[2]!.match(/q2 -4/g)!.length * 8)
  expect(end).toBeLessThanOrEqual(b0!.x + b0!.width / 2 + 2)
  expect(end).toBeLessThan(b1!.x - b1!.width / 2 + 4)
})

test('a pull-off or a slide at the end of a line knows the note on the next line', () => {
  const s = song([beat([{ string: 1, fret: 3, hammerPull: true }])]), sec = s.sections[0]!
  s.measures.push({ id: 'next', voices: [{ beats: [beat([{ string: 1, fret: 0 }])] }] })
  sec.measureIds.push('next')
  const l = layoutTab(s, 150)
  expect(l.systems).toHaveLength(2)
  expect(texts(renderTabSvg(s, l, null), 't-hp')).toEqual(['P'])
})
