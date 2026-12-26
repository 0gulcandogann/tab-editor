/** Working on beats: selecting some, copying, pasting over what is there, moving, and changing many at once. */
import { durationTicks, measureCapacity } from '../core/duration'
import { applyEdit, BEND_STEPS, MAX_FRET, okFret, setFlag, TREMOLO_STEPS, WHAMMY_STEPS, type Edit, type NoteFlag } from '../core/edits'
import { newId, type Beat, type Duration, type DurationValue, type Note, type Score, type Tremolo, type Whammy } from '../core/model'
import { effectiveTimeSig, readingOrder } from '../core/order'
import type { Cursor } from './cursor'
import { collapse, selectedRange } from './selection'

export interface Spot { ref: number; beat: number }
interface Place extends Spot { measureId: string }

const EPS = 1e-6
const before = (a: Spot, b: Spot) => a.ref < b.ref || (a.ref === b.ref && a.beat < b.beat)

/** The first and last selected beat in reading order, or null when no beats are selected. */
export function beatRange(c: Cursor): { from: Spot; to: Spot } | null {
  if (!c.from) return null
  const at = { ref: c.ref, beat: c.beat }
  if (c.from.ref === at.ref && c.from.beat === at.beat) return null
  return before(c.from, at) ? { from: c.from, to: at } : { from: at, to: c.from }
}
export const inRange = (r: { from: Spot; to: Spot }, s: Spot) => !before(s, r.from) && !before(r.to, s)

/** The beats a command is for: the selected beats, every beat of the selected bars, or the one under the cursor. Each once. */
export function targets(score: Score, c: Cursor): Place[] {
  const bars = selectedRange(c), beats = beatRange(c), refs = readingOrder(score), seen = new Set<string>(), out: Place[] = []
  const from = bars?.from ?? beats?.from.ref ?? c.ref, to = bars?.to ?? beats?.to.ref ?? c.ref
  for (let ref = from; ref <= to; ref++) {
    const measureId = refs[ref]?.measureId, list = score.measures.find(m => m.id === measureId)?.voices[0]?.beats ?? []
    list.forEach((_, beat) => {
      const s = { ref, beat }, key = `${measureId} ${beat}`
      if (seen.has(key) || !(bars || (beats ? inRange(beats, s) : beat === c.beat))) return
      seen.add(key)
      out.push({ ...s, measureId: measureId! })
    })
  }
  return out
}

const beatsOf = (score: Score, measureId: string) => score.measures.find(m => m.id === measureId)!.voices[0]!.beats
export const beatAt = (score: Score, s: Spot): Beat | undefined => {
  const id = readingOrder(score)[s.ref]?.measureId
  return score.measures.find(m => m.id === id)?.voices[0]?.beats[s.beat]
}
/** Rewrites the given beats, bar by bar; null takes a beat out. */
function change(score: Score, places: Place[], fn: (b: Beat) => Beat | null): Edit[] {
  return [...new Set(places.map(p => p.measureId))].map(measureId => {
    const at = new Set(places.filter(p => p.measureId === measureId).map(p => p.beat))
    return { type: 'setBeats', measureId, beats: beatsOf(score, measureId).flatMap((b, i) => (at.has(i) ? (fn(b) ?? []) : b)) }
  })
}
const asRest = (b: Beat): Beat => ({ id: b.id, duration: b.duration, rest: true, notes: [] })

export const copyBeats = (score: Score, c: Cursor): Beat[] => targets(score, c).map(p => structuredClone(beatsOf(score, p.measureId)[p.beat]!))
/** The beats become rests, so that what follows stays where it is. */
export const clearBeats = (score: Score, c: Cursor): Edit[] => change(score, targets(score, c), asRest)
export function removeBeats(score: Score, c: Cursor): { edits: Edit[]; cursor: Cursor } {
  const places = targets(score, c), first = places[0]!, edits = change(score, places, () => null)
  const left = beatsOf(edits.reduce(applyEdit, score), first.measureId).length
  return { edits, cursor: { ...collapse(c), ref: first.ref, beat: Math.max(0, Math.min(first.beat - 1, left - 1)) } }
}

const VALUES: DurationValue[] = [1, 2, 4, 8, 16, 32, 64]
/** Rests that together last `ticks`; a rest that no note length gives is left out. */
export function restsFor(ticks: number): Beat[] {
  const fill = (extra: Partial<Duration>) => {
    const out: Beat[] = []
    let left = ticks
    for (const value of VALUES) {
      const duration: Duration = { value, dots: 0, ...extra }, t = durationTicks(duration)
      while (left > EPS && t <= left + EPS) { out.push({ id: newId(), duration, rest: true, notes: [] }); left -= t }
    }
    return { out, left }
  }
  const plain = fill({})
  if (plain.left <= EPS) return plain.out
  const triplets = fill({ tuplet: { n: 3, of: 2 } })
  return triplets.left <= EPS ? triplets.out : plain.out
}

/**
 * Puts the beats over what is there, starting at the cursor or the selection (`after`: behind the cursor).
 * They take the time they last from the beats they cover, so the rest of the bar keeps its place, and run on
 * into the next bars; past the end of the song a bar is added. `first` is where they start.
 */
export function pasteBeats(score: Score, c: Cursor, clip: Beat[], after = false): { edits: Edit[]; cursor: Cursor; first: Spot } | null {
  const refs = readingOrder(score), places = targets(score, c)
  const start = places[0]
  if (!clip.length || !start) return null
  const work = new Map<string, Beat[]>(), added: Edit[] = []
  let ref = start.ref, { measureId } = start, i = start.beat + (after ? 1 : 0), owed = 0
  let beats = [...beatsOf(score, measureId)], cap = measureCapacity(effectiveTimeSig(score, ref))
  work.set(measureId, beats)
  const time = (list: Beat[]) => list.reduce((t, b) => t + durationTicks(b.duration), 0)
  let first: { measureId: string; beat: number } | null = null
  const section = (id: string) => score.sections.find(s => s.measureIds.includes(id))

  const nextBar = () => {
    const next = refs[ref + 1]
    if (next && work.has(next.measureId)) { i = beats.length; return } // a repeated bar is not written twice
    if (next) {
      ref++
      measureId = next.measureId
      beats = [...beatsOf(score, measureId)]
      cap = measureCapacity(effectiveTimeSig(score, ref))
    } else {
      const sec = section(measureId) ?? section(refs[ref]!.measureId)!, before = added.length
      const id = newId()
      added.push({ type: 'addMeasure', sectionId: sec.id, at: sec.measureIds.length + before, measureId: id })
      measureId = id
      beats = []
    }
    work.set(measureId, beats)
    i = 0
    owed = 0
  }

  clip.forEach((src, k) => {
    if (i > 0 && time(beats.slice(0, i)) >= cap - EPS) nextBar()
    const b = structuredClone(src)
    b.id = newId()
    b.notes = b.notes.filter(n => n.string < score.tuning.length)
    if (k === 0) b.notes.forEach(n => delete n.tieFromPrev) // tied to a note that is not here
    if (!b.notes.length) { b.rest = true; delete b.palmMute; delete b.tremolo; delete b.whammy }
    first ??= { measureId, beat: i }
    const under = time(beats) < cap - EPS
    beats.splice(i++, 0, b)
    owed += durationTicks(b.duration)
    while (owed > EPS && i < beats.length) {
      const old = beats[i]!, t = durationTicks(old.duration)
      beats.splice(i, 1)
      if (t > owed + EPS) {
        // half covered: the rest of its time stays empty, unless it only filled up an open bar
        if (!(old.rest && under && i === beats.length)) beats.splice(i, 0, ...restsFor(t - owed))
        owed = 0
      } else owed -= t
    }
  })
  const edits: Edit[] = [...added, ...[...work].map(([id, list]): Edit => ({ type: 'setBeats', measureId: id, beats: list }))]
  const order = readingOrder(edits.reduce(applyEdit, score))
  const refOf = (id: string) => order.findIndex((r, n) => n >= start.ref && r.measureId === id)
  const at = first!
  return { edits, cursor: { ...collapse(c), ref: refOf(measureId), beat: i - 1 }, first: { ref: refOf((at as { measureId: string }).measureId), beat: (at as { beat: number }).beat } }
}

/** Takes the beats somewhere else (or a copy of them); they stay selected. Null when they are dropped on themselves. */
export function moveBeats(score: Score, c: Cursor, to: Spot, copy: boolean): { edits: Edit[]; cursor: Cursor } | null {
  const places = targets(score, c), id = readingOrder(score)[to.ref]?.measureId
  if (!id || places.some(p => p.measureId === id && p.beat === to.beat)) return null
  const clip = copyBeats(score, c), away = copy ? [] : clearBeats(score, c)
  const r = pasteBeats(away.reduce(applyEdit, score), { ...collapse(c), ...to }, clip)
  return r && { edits: [...away, ...r.edits], cursor: { ...r.cursor, from: r.first } }
}

const single = (score: Score, c: Cursor): Place[] => { const measureId = readingOrder(score)[c.ref]?.measureId; return measureId ? [{ ref: c.ref, beat: c.beat, measureId }] : [] }
const sorted = (notes: Note[]) => [...notes].sort((a, b) => a.string - b.string)

/** Takes the note under the cursor to another string; one that is there comes back in exchange. `pitch`: the same sound, on another fret. */
export function noteToString(score: Score, c: Cursor, string: number, pitch: boolean): { edits: Edit[]; cursor: Cursor } | null {
  const notes = beatAt(score, c)?.notes ?? [], note = notes.find(n => n.string === c.string)
  if (!note || string === c.string || string < 0 || string >= score.tuning.length) return null
  const other = notes.find(n => n.string === string)
  const put = (n: Note, s: number): Note => {
    const by = pitch ? score.tuning[n.string]! - score.tuning[s]! : 0
    return { ...n, string: s, fret: n.fret + by, ...(n.grace ? { grace: { ...n.grace, fret: n.grace.fret + by } } : {}), ...(n.trill ? { trill: { fret: n.trill.fret + by } } : {}) }
  }
  const moved = [put(note, string), ...(other ? [put(other, c.string)] : [])]
  if (moved.some(n => ![n.fret, n.grace?.fret ?? 0, n.trill?.fret ?? 0].every(okFret))) return null
  const rest = notes.filter(n => n !== note && n !== other)
  return { edits: change(score, single(score, c), b => ({ ...b, notes: sorted([...rest, ...moved]) })), cursor: { ...collapse(c), string } }
}

/** Sets the fret under the cursor; a note that is there keeps its techniques. */
export function setFret(score: Score, c: Cursor, fret: number): Edit[] {
  if (fret < 0 || fret > MAX_FRET) return []
  return change(score, single(score, c), b => {
    const { dead: _, ...note } = b.notes.find(n => n.string === c.string) ?? { string: c.string, fret }
    return { ...b, rest: false, notes: sorted([...b.notes.filter(n => n.string !== c.string), { ...note, fret }]) }
  })
}

/** The keys that switch a mark on a note; some have a relative on Shift. */
export const FLAG_KEYS: Record<string, NoteFlag> = { h: 'hammerPull', v: 'vibrato', x: 'dead', l: 'tieFromPrev', g: 'ghost', i: 'letRing', n: 'harmonic', 'shift+h': 'tap', 'shift+n': 'pinch' }
/** What comes after these when their key is pressed again; null = off. */
export const nextTremolo = (t: Tremolo | undefined): Tremolo | null => TREMOLO_STEPS[t ? TREMOLO_STEPS.indexOf(t) + 1 : 0] ?? null
export const nextWhammy = (w: Whammy | undefined): Whammy | null => WHAMMY_STEPS[w ? WHAMMY_STEPS.findIndex(s => s.semitones === w.semitones && !!s.back === !!w.back) + 1 : 0] ?? null
/** What a tool does to all selected beats: on for all, or off when all have it. Null for keys that are for one beat only. */
export function toolEdits(score: Score, c: Cursor, key: string): Edit[] | null {
  const places = targets(score, c), list = places.map(p => beatsOf(score, p.measureId)[p.beat]!), notes = list.flatMap(b => b.notes)
  const all = (fn: (b: Beat) => Beat) => change(score, places, fn)
  const eachNote = (fn: (n: Note) => Note) => all(b => ({ ...b, notes: b.notes.map(n => fn({ ...n })) }))
  const length = (fn: (d: Duration) => Duration) => all(b => ({ ...b, duration: fn(b.duration) }))
  const flag = FLAG_KEYS[key]
  if (flag) {
    const off = notes.every(n => n[flag])
    return eachNote(n => { setFlag(n, flag, !off); return n })
  }
  switch (key) {
    case '-': return length(d => ({ ...d, value: Math.min(64, d.value * 2) as DurationValue }))
    case '=': return length(d => ({ ...d, value: Math.max(1, d.value / 2) as DurationValue }))
    case '.': { const dots = list.every(b => b.duration.dots > 0) ? 0 : 1; return length(d => ({ ...d, dots })) }
    case 't': {
      const off = list.every(b => b.duration.tuplet)
      return length(({ tuplet: _, ...d }) => (off ? d : { ...d, tuplet: { n: 3, of: 2 } }))
    }
    case 'r': return clearBeats(score, c)
    case 'p': {
      const off = list.filter(b => !b.rest).every(b => b.palmMute)
      return all(({ palmMute: _, ...b }) => (off || b.rest ? b : { ...b, palmMute: true }))
    }
    case 'm': {
      const to = nextTremolo(list.find(b => !b.rest)?.tremolo)
      return all(({ tremolo: _, ...b }) => (b.rest || !to ? b : { ...b, tremolo: to }))
    }
    case 'w': {
      const to = nextWhammy(list.find(b => !b.rest)?.whammy)
      return all(({ whammy: _, ...b }) => (b.rest || !to ? b : { ...b, whammy: { ...to } }))
    }
    case 's': {
      const off = notes.every(n => n.slide === 'to-next')
      return eachNote(n => { if (off) delete n.slide; else n.slide = 'to-next'; return n })
    }
    case 'b': {
      const b = notes[0]?.bend, i = b ? (BEND_STEPS as readonly number[]).indexOf(b.semitones) : -1, next = BEND_STEPS[i + 1]
      return eachNote(n => { if (next === undefined) delete n.bend; else n.bend = { ...n.bend, semitones: next }; return n })
    }
  }
  return null
}
/** The same length for all selected beats. */
export const setValue = (score: Score, c: Cursor, value: DurationValue): Edit[] => change(score, targets(score, c), b => ({ ...b, duration: { ...b.duration, value } }))
