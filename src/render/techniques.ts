/**
 * Playing techniques drawn the way Guitar Pro draws them: bend arrows with their amount, H/P arcs,
 * slide lines, a wavy vibrato, and one dashed line for a run of P.M. or let ring. Everything is
 * drawn for one system at a time; a mark whose next note is on the next system is drawn short.
 */
import { bendLabel } from '../core/edits'
import type { Beat, Note, Score } from '../core/model'
import { readingOrder } from '../core/order'
import type { BeatBox, System } from './tabLayout'

const r = (n: number) => Math.round(n * 10) / 10

/**
 * Fixed rows of the band above the top string, as distances above it. They never move while typing,
 * and all of them clear a number box on the top string (which reaches 7 px above it).
 */
export const ROWS = { harmonic: 13, vibrato: 27, palmMute: 37, letRing: 47, bendTip: 56 }
/** Horizontal gap between the arrows of notes bent together. */
const CHORD_STEP = 10

/** Text shown for a note's number. */
export function fretLabel(n: Note): string {
  if (n.dead) return '×'
  let t = String(n.fret)
  if (n.harmonic) t = `‹${t}›`
  if (n.tieFromPrev || n.ghost) t = `(${t})`
  return t
}

/** Half the width of the paper box behind a note's number. */
export const halfBox = (n: Note) => Math.max(14, fretLabel(n).length * 8) / 2

const arrowUp = (x: number, y: number) => `<path class="t-head" d="M${r(x)} ${r(y)} L${r(x - 3.6)} ${r(y + 7)} L${r(x + 3.6)} ${r(y + 7)} Z"/>`
const arrowDown = (x: number, y: number) => `<path class="t-head" d="M${r(x)} ${r(y)} L${r(x - 3.6)} ${r(y - 7)} L${r(x + 3.6)} ${r(y - 7)} Z"/>`
function label(cls: string, x: number, y: number, text: string, anchor = 'middle'): string {
  const frac = cls === 't-blbl' && text !== 'full' && text !== '2' ? ' t-bfrac' : ''
  return `<text class="${cls}${frac}" x="${r(x)}" y="${r(y)}" text-anchor="${anchor}">${text}</text>`
}

interface Placed { bb: BeatBox; beat: Beat }

/** Every technique mark of one system. `top` is the top string's y. */
export function renderTechniques(score: Score, sys: System, top: number, yOf: (s: number) => number): string {
  const refs = readingOrder(score), here = new Set(sys.measures.map(m => refs[m.ref]!.measureId)), byId = new Map(score.measures.filter(m => here.has(m.id)).map(m => [m.id, m]))
  const beats: Placed[] = sys.beats.map(bb => ({ bb, beat: byId.get(refs[bb.ref]!.measureId)!.voices[0]!.beats[bb.beat]! }))
  const sysRight = sys.measures.length ? sys.measures[sys.measures.length - 1]!.x + sys.measures[sys.measures.length - 1]!.width : 0
  const peak = top - ROWS.bendTip
  const vibY = top - ROWS.vibrato
  let out = ''

  // runs of P.M. and let ring: one label, a dashed line, an end tick
  const runs = (has: (b: Beat) => boolean, text: string, y: number) => {
    let i = 0
    while (i < beats.length) {
      if (!has(beats[i]!.beat)) { i++; continue }
      let j = i
      while (j + 1 < beats.length && has(beats[j + 1]!.beat)) j++
      const x1 = beats[i]!.bb.x - 8
      const x2 = beats[j]!.bb.x + beats[j]!.bb.width / 2 - 3
      const lineFrom = x1 + text.length * 6 + 6
      out += label('t-extlbl', x1, y + 3.5, text, 'start')
      // a run too short for its line shows the label alone
      if (x2 > lineFrom + 6) {
        out += `<line class="t-ext" x1="${r(lineFrom)}" x2="${r(x2)}" y1="${r(y)}" y2="${r(y)}"/>`
        out += `<line class="t-tick" x1="${r(x2)}" x2="${r(x2)}" y1="${r(y - 4)}" y2="${r(y + 4)}"/>`
      }
      i = j + 1
    }
  }
  runs(b => !!b.palmMute, 'P.M.', top - ROWS.palmMute)
  runs(b => b.notes.some(n => n.letRing), 'let ring', top - ROWS.letRing)

  beats.forEach(({ bb, beat }, i) => {
    const next = beats[i + 1]
    // bends: an arrow per bent note, side by side; one label when they bend alike, else one each
    const bent = beat.notes.filter(n => n.bend && !n.dead).sort((a, b) => a.string - b.string)
    const alike = new Set(bent.map(n => bendLabel(n.bend!.semitones))).size <= 1
    let bendEnd: number | null = null
    bent.forEach((n, k) => {
      const b = n.bend!
      const y = yOf(n.string)
      const tip = peak
      const arrowX = b.pre ? bb.x + k * CHORD_STEP : bb.x + halfBox(n) + 9 + k * CHORD_STEP
      const text = alike
        ? (k === 0 ? label('t-blbl', arrowX + ((bent.length - 1) * CHORD_STEP) / 2, peak - 5, bendLabel(b.semitones)) : '')
        : label('t-blbl', arrowX, peak - 5 - k * 12, bendLabel(b.semitones))
      if (b.pre) {
        const px = arrowX
        out += `<line class="t-prebend" x1="${r(px)}" x2="${r(px)}" y1="${r(y - 8)}" y2="${r(tip + 7)}"/>` + arrowUp(px, tip) + text
        bendEnd = px
        if (b.release) {
          const rx = px + 18
          out += `<path class="t-release" d="M${r(px + 1)} ${r(tip + 2)} C${r(px + 8)} ${r(tip + 2)}, ${r(rx)} ${r(tip + 10)}, ${r(rx)} ${r(y - 16)}"/>` + arrowDown(rx, y - 9)
        }
        return
      }
      const x0 = bb.x + halfBox(n)
      const ex = arrowX
      const up = `M${r(x0)} ${r(y)} C${r(x0 + 6)} ${r(y)}, ${r(ex)} ${r(y - 6)}, ${r(ex)} ${r(tip + 7)}`
      if (b.release) {
        const rx = ex + 11
        out += `<path class="t-bend-release" d="${up} M${r(ex + 1)} ${r(tip + 2)} C${r(ex + 8)} ${r(tip + 2)}, ${r(rx)} ${r(tip + 10)}, ${r(rx)} ${r(y - 16)}"/>` + arrowUp(ex, tip) + arrowDown(rx, y - 9) + text
      } else {
        out += `<path class="t-bend" d="${up}"/>` + arrowUp(ex, tip) + text
      }
      bendEnd = ex
    })

    // vibrato: a wavy line over the beat, starting at the bend's arrow head when it bends
    if (beat.notes.some(n => n.vibrato)) {
      const x1 = bendEnd !== null ? bendEnd + 3 : bb.x - bb.width / 2 + 4
      const x2 = bendEnd !== null ? Math.min(x1 + 16, bb.x + bb.width / 2 + 2) : Math.max(x1 + 16, bb.x + bb.width / 2 - 2)
      let d = `M${r(x1)} ${r(vibY)}`
      for (let x = x1; x + 8 <= x2 + 0.01; x += 8) d += ' q2 -4 4 0 q2 4 4 0'
      out += `<path class="t-vib" d="${d}"/>`
    }

    if (beat.notes.some(n => n.harmonic)) out += label('t-nh', bb.x, top - ROWS.harmonic + 3.5, 'N.H.')

    const prev = beats[i - 1]
    for (const n of beat.notes) {
      const y = yOf(n.string)
      const hb = halfBox(n)
      const to = next?.beat.notes.find(m => m.string === n.string)
      // the other end of an arc or slide: the next note on this string, or a short way to the right
      const endX = to ? next!.bb.x - halfBox(to) : Math.min(bb.x + hb + 14, sysRight - 1)
      if (n.hammerPull) {
        const x1 = bb.x, x2 = to ? next!.bb.x : endX
        const mid = (x1 + x2) / 2
        out += `<path class="t-slur" d="M${r(x1 + 2)} ${r(y - 9)} Q${r(mid)} ${r(y - 22)} ${r(x2 - 2)} ${r(y - 9)}"/>`
        out += label('t-hp', mid, y - 19, !to || to.fret >= n.fret ? 'H' : 'P')
      }
      if (n.slide === 'to-next') {
        const rising = !to || to.fret > n.fret
        out += `<line class="t-slide" x1="${r(bb.x + hb + 1)}" y1="${r(y + (rising ? 4 : -4))}" x2="${r(endX - 1)}" y2="${r(y + (rising ? -4 : 4))}"/>`
      }
      if (n.slide === 'out') out += `<line class="t-slideout" x1="${r(bb.x + hb + 2)}" y1="${r(y - 2)}" x2="${r(bb.x + hb + 12)}" y2="${r(y + 6)}"/>`
      const slidIntoFromPrev = prev?.beat.notes.some(m => m.string === n.string && m.slide === 'to-next')
      if (n.slideIn && !slidIntoFromPrev) out += `<line class="t-slidein" x1="${r(bb.x - hb - 12)}" y1="${r(y + 6)}" x2="${r(bb.x - hb - 2)}" y2="${r(y - 2)}"/>`
    }
  })
  return out
}
