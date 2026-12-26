import { createScore, type Beat, type Note, type Score } from '../../src/core/model'
import { TUNINGS } from '../../src/core/tuning'
import { exportStyles } from '../../src/render/exportSvg'
import { layoutTab, TECH_BAND } from '../../src/render/tabLayout'
import { renderTabSvg } from '../../src/render/tabSvg'

function song(beats: Partial<Beat>[], tuning = TUNINGS['Standard E']!, keySignature = 0): Score {
  const s = createScore({ tuning })
  s.keySignature = keySignature
  s.measures[0]!.voices[0]!.beats = beats.map((b, i) => ({ id: `b${i}`, duration: { value: 4, dots: 0 }, rest: false, notes: [], ...b }))
  return s
}
const draw = (s: Score) => renderTabSvg(s, layoutTab(s, 900), null)
const note = (n: Partial<Note>): Note => ({ string: 2, fret: 7, ...n })

test('each new technique has its sign in tab and notation', () => {
  const svg = draw(song([
    { notes: [note({ grace: { fret: 5 } })] }, { notes: [note({ trill: { fret: 9 } })] }, { notes: [note({ tap: true, pinch: true })], tremolo: 32 }, { notes: [note({})], whammy: { semitones: -3, back: true } },
  ]))
  expect(svg).toMatch(/class="t-small"[^>]*>5</)
  expect(svg).toMatch(/class="t-small"[^>]*>\(9\)</)
  expect(svg).toContain('>tr<')
  expect(svg).toContain('>T P.H.<')
  expect(svg.match(/class="t-trem"/g)).toHaveLength(3)
  expect(svg.match(/class="n-trem"/g)).toHaveLength(3)
  expect(svg).toMatch(/class="t-barlbl"[^>]*>-1½</)
})
test('small numbers get room: a note with them never reaches into the next beat', () => {
  const wide = layoutTab(song([{ notes: [note({ fret: 12, grace: { fret: 10 } })] }, { notes: [note({ fret: 12, trill: { fret: 14 }, bend: { semitones: 2 } })] }, { notes: [note({})] }]), 900).systems[0]!.beats
  expect(wide[0]!.width).toBeGreaterThan(55)
  expect(wide[1]!.width).toBeGreaterThan(70)
  expect(wide[2]!.width).toBe(30)
})
test('the marks stay inside the band above the strings, so no line moves', () => {
  const plain = song([{ notes: [note({})] }]), full = song([{ notes: [note({ letRing: true, trill: { fret: 9 }, tap: true, bend: { semitones: 1 } })], whammy: { semitones: 4 }, palmMute: true }])
  expect(layoutTab(full, 900).height).toBe(layoutTab(plain, 900).height)
  const svg = draw(full), top = layoutTab(full, 900).systems[0]!.y, ys = [...svg.matchAll(/class="t-(?:barlbl|blbl|tr|nh)[^"]*" x="[\d.]+" y="([\d.]+)"/g)].map(m => Number(m[1]))
  const string1 = Number(/class="t-line" x1="0" x2="[\d.]+" y1="([\d.]+)"/.exec(svg)![1])
  expect(ys.length).toBeGreaterThan(2)
  for (const y of ys) { expect(y - 9).toBeGreaterThanOrEqual(string1 - TECH_BAND); expect(y).toBeLessThan(string1) }
  expect(top).toBe(0)
})
test('a bass is written in the bass clef: its open E stands on the ledger line under it', () => {
  const s = song([{ notes: [{ string: 3, fret: 0 }] }], TUNINGS['Bass']!), svg = draw(s)
  expect(svg).toContain('𝄢')
  expect(svg).not.toContain('𝄞')
  expect(svg.match(/class="n-ledger"/g)).toHaveLength(1)
  expect(draw(song([{ notes: [{ string: 5, fret: 0 }] }]))).toContain('𝄞')
})
test('seven and eight strings are drawn with all their lines, and the lowest note stays between staff and tab', () => {
  for (const [name, lines] of [['7 strings, drop A', 7], ['8 strings, drop E', 8]] as const) {
    const s = song([{ notes: [{ string: lines - 1, fret: 0 }] }], TUNINGS[name]!), svg = draw(s)
    expect(svg.match(/class="t-line"/g)).toHaveLength(lines)
    const head = Number(/<ellipse class="n-head"[^>]* cy="([\d.]+)"/.exec(svg)![1]), string1 = Number(/class="t-line"[^>]* y1="([\d.]+)"/.exec(svg)![1])
    expect(head + 5).toBeLessThan(string1 - TECH_BAND + 1)
  }
})
test('a grace note gets the accidental its key asks for', () => {
  const at = (key: number) => draw(song([{ notes: [note({ string: 0, fret: 3, grace: { fret: 2 } })] }], undefined, key)).match(/class="n-gacc"[^>]*>(.)/)?.[1]
  expect(at(0)).toBe('♯') // F♯ in C
  expect(at(1)).toBeUndefined() // F♯ is in G
})
test('exported pictures know the new signs', () => {
  for (const c of ['.t-small', '.t-trem', '.n-trem', '.t-bar-move', '.t-barlbl', '.t-tr', '.n-gacc']) expect(exportStyles()).toContain(c)
})
