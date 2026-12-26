/** What a bar of notation looks like, apart from where it stands: the drawing and the room it needs both come from here. */
import type { Beat, Score, TimeSig } from '../core/model'
import { measureAccidentals, type Accidental } from './accidentals'
import { beamGroups } from './beaming'
import { beatGeometry, NOTATION, stepY, type BeatGeom } from './geometry'
import { clefShift, spell, staffStep, writtenPitch, type Spelled } from './pitch'

const { headRy, stemLen } = NOTATION
export interface BeatShape {
  spelled: Spelled[]
  accidentals: Accidental[]
  /** null for a rest */
  geom: BeatGeom | null
  stepOfString: Map<number, number>
  deadSteps: Set<number>
  /** the beam it hangs on; y from the top staff line */
  beam?: { up: boolean; y: number }
  /** highest and lowest ink of notes, stems and signs, from the top staff line; not set for rests */
  top?: number
  bottom?: number
}
export interface BarShape { beats: BeatShape[]; groups: number[][] }

export function barShape(score: Score, beats: Beat[], ts: TimeSig): BarShape {
  const k = score.keySignature, shift = clefShift(score)
  const spelled = beats.map(b => (!b.rest ? b.notes.map(n => spell(writtenPitch(score, n.string, n.fret), k)) : []))
  const accs = measureAccidentals(spelled, k)
  const shapes = beats.map((beat, i): BeatShape => {
    const sp = spelled[i]!, stepOfString = new Map<number, number>(), deadSteps = new Set<number>()
    beat.notes.forEach((n, j) => {
      if (!sp[j]) return
      const st = staffStep(sp[j]) + shift
      stepOfString.set(n.string, st)
      if (n.dead) deadSteps.add(st)
    })
    const geom = sp.length ? beatGeometry(sp.map((s, j) => ({ spelled: s, accidental: accs[i]![j] ?? null })), beat.duration.value, 0, shift) : null
    return { spelled: sp, accidentals: accs[i] ?? [], geom, stepOfString, deadSteps }
  })
  const high = (s: BeatShape) => s.geom!.heads[s.geom!.heads.length - 1]!.y, low = (s: BeatShape) => s.geom!.heads[0]!.y
  // a beamed group shares one stem direction and one flat beam
  const groups = beamGroups(beats, ts).filter(g => g.length > 1 && g.every(i => shapes[i]!.geom))
  for (const g of groups) {
    const all = g.map(i => shapes[i]!), up = all.filter(s => s.geom!.stemUp).length * 2 >= all.length
    const y = up ? Math.min(...all.map(high)) - stemLen : Math.max(...all.map(low)) + stemLen
    for (const s of all) s.beam = { up, y }
  }
  shapes.forEach((s, i) => {
    if (!s.geom) return
    const beat = beats[i]!, up = s.beam?.up ?? s.geom.stemUp, stem = beat.duration.value < 2 ? null : s.beam?.y ?? (up ? high(s) - stemLen : low(s) + stemLen)
    s.top = Math.min(high(s) - headRy, stem ?? Infinity)
    s.bottom = Math.max(low(s) + headRy, stem ?? -Infinity)
    for (const n of beat.notes) if (n.grace) {
      const y = stepY(staffStep(spell(writtenPitch(score, n.string, n.grace.fret), k)) + shift)
      s.top = Math.min(s.top, y - 18)
      s.bottom = Math.max(s.bottom, y + 6)
    }
    if (beat.notes.some(n => n.trill)) s.top = Math.min(0, s.top) - 17
    else if (beat.duration.tuplet) s.top = Math.min(0, s.top) - 14
  })
  return { beats: shapes, groups }
}
