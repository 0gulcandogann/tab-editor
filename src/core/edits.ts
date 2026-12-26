import { emptyMeasure, restBeat, type Beat, type Duration, type Measure, type Note, type Placement, type Score, type Section, type TimeSig, type Tremolo, type Whammy } from './model'
import { effectiveTimeSig, readingOrder } from './order'

export type NoteFlag = 'hammerPull' | 'vibrato' | 'dead' | 'tieFromPrev' | 'letRing' | 'ghost' | 'harmonic' | 'pinch' | 'tap'
export type Bend = NonNullable<Note['bend']>

export type Edit =
  | { type: 'setNote'; measureId: string; beat: number; string: number; fret: number }
  | { type: 'clearNote'; measureId: string; beat: number; string: number }
  | { type: 'insertBeat'; measureId: string; at: number; duration: Duration }
  | { type: 'deleteBeat'; measureId: string; beat: number }
  | { type: 'setDuration'; measureId: string; beat: number; duration: Duration }
  | { type: 'toggleNoteFlag'; measureId: string; beat: number; string: number; flag: NoteFlag }
  | { type: 'toggleSlide'; measureId: string; beat: number; string: number }
  | { type: 'toggleBend'; measureId: string; beat: number; string: number }
  | { type: 'setBend'; measureId: string; beat: number; string: number; bend: Bend | null }
  | { type: 'setSlides'; measureId: string; beat: number; string: number; slideIn: boolean; slide: 'out' | 'to-next' | null }
  | { type: 'togglePalmMute'; measureId: string; beat: number }
  | { type: 'setGrace'; measureId: string; beat: number; string: number; grace: NonNullable<Note['grace']> | null }
  /** null = no trill; `fret` is the other fret */
  | { type: 'setTrill'; measureId: string; beat: number; string: number; fret: number | null }
  | { type: 'setTremolo'; measureId: string; beat: number; tremolo: Tremolo | null }
  | { type: 'setWhammy'; measureId: string; beat: number; whammy: Whammy | null }
  /** the bar now has these beats; none leaves a rest */
  | { type: 'setBeats'; measureId: string; beats: Beat[] }
  | { type: 'addMeasure'; sectionId: string; at: number; /** id for the new measure (random if omitted) */ measureId?: string }
  | { type: 'setTuning'; tuning: number[] }
  | { type: 'setKeySignature'; keySignature: number }
  | { type: 'addSection'; sectionId: string; name: string; measureId: string; placementId: string; at: number }
  | { type: 'renameSection'; sectionId: string; name: string }
  | { type: 'placeSection'; sectionId: string; placementId: string; at: number }
  | { type: 'movePlacement'; placementId: string; to: number }
  | { type: 'removePlacement'; placementId: string }
  | { type: 'setRepeat'; placementId: string; repeat: number }
  | { type: 'unlinkPlacement'; placementId: string; sectionId: string }
  | { type: 'deleteMeasure'; measureId: string }
  | { type: 'setTimeSignature'; measureId: string; timeSignature: TimeSig }
  | { type: 'insertMeasures'; sectionId: string; at: number; pasteId: string; measures: Measure[] }
  | { type: 'clearMeasure'; measureId: string }
  | { type: 'splitSection'; sectionId: string; from: number; to: number; newSectionId: string; restSectionId: string; name: string }
  /** removes measures [from, from+count) of the section and puts copies of `measures` there (ids `${pasteId}.${i}`) */
  | { type: 'replaceMeasures'; sectionId: string; from: number; count: number; pasteId: string; measures: Measure[] }

export const MAX_FRET = 24

/** The B key's bend amounts in semitones, in cycle order: full, ½, ¼, 1½, 2. */
export const BEND_STEPS = [2, 1, 0.5, 3, 4] as const
const BEND_LABELS: [number, string][] = [[0.5, '¼'], [1, '½'], [2, 'full'], [3, '1½'], [4, '2']]

/** How a bend is labelled over its arrow: the nearest of ¼ ½ full 1½ 2. */
export function bendLabel(semitones: number): string {
  let best = BEND_LABELS[0]!
  for (const l of BEND_LABELS) if (Math.abs(l[0] - semitones) < Math.abs(best[0] - semitones)) best = l
  return best[1]
}

/** The M key's tremolo picking, in cycle order. */
export const TREMOLO_STEPS: readonly Tremolo[] = [16, 32, 8]
/** The W key's whammy bar moves, in cycle order: dips of ½ and 1, dives of 1 and 2 whole tones. */
export const WHAMMY_STEPS: readonly Whammy[] = [{ semitones: -1, back: true }, { semitones: -2, back: true }, { semitones: -2 }, { semitones: -4 }]
/** Furthest the bar goes, in semitones. */
export const MAX_WHAMMY = 24
/** In whole tones, as it is written: -½, -1, -1½, +1. */
export function whammyLabel(semitones: number): string {
  const tones = Math.abs(semitones) / 2, whole = Math.floor(tones), part = { 0: '', 0.25: '¼', 0.5: '½', 0.75: '¾' }[tones - whole] ?? ''
  return `${semitones < 0 ? '-' : '+'}${whole || !part ? whole : ''}${part}`
}
export const okWhammy = (w: Whammy) => Number.isFinite(w.semitones) && w.semitones !== 0 && Math.abs(w.semitones) <= MAX_WHAMMY && Number.isInteger(w.semitones * 2)
export const okFret = (fret: number) => Number.isInteger(fret) && fret >= 0 && fret <= MAX_FRET

/** A note is one kind of harmonic at most. */
export function setFlag(n: Note, flag: NoteFlag, on: boolean): void {
  if (!on) { delete n[flag]; return }
  n[flag] = true
  if (flag === 'harmonic') delete n.pinch
  if (flag === 'pinch') delete n.harmonic
}

function measureOf(score: Score, id: string): Measure {
  const m = score.measures.find(x => x.id === id)
  if (!m) throw new Error(`unknown measure ${id}`)
  return m
}

function beatsOf(score: Score, measureId: string): Beat[] {
  const voice = measureOf(score, measureId).voices[0]
  if (!voice) throw new Error(`measure ${measureId} has no voice`)
  return voice.beats
}

function beatOf(score: Score, measureId: string, index: number): Beat {
  const b = beatsOf(score, measureId)[index]
  if (!b) throw new RangeError(`no beat ${index} in measure ${measureId}`)
  return b
}

function sectionOf(score: Score, id: string): Section {
  const sec = score.sections.find(x => x.id === id)
  if (!sec) throw new Error(`unknown section ${id}`)
  return sec
}

function placementIndex(score: Score, id: string): number {
  const i = score.songOrder.findIndex(p => p.id === id)
  if (i === -1) throw new Error(`unknown placement ${id}`)
  return i
}

function assertNewIds(score: Score, ids: { section?: string; placement?: string; measure?: string }) {
  if (ids.section && score.sections.some(x => x.id === ids.section)) throw new Error(`section ${ids.section} exists`)
  if (ids.placement && score.songOrder.some(x => x.id === ids.placement)) throw new Error(`placement ${ids.placement} exists`)
  if (ids.measure && score.measures.some(x => x.id === ids.measure)) throw new Error(`measure ${ids.measure} exists`)
}

const sameSig = (a: TimeSig, b: TimeSig) => a.num === b.num && a.den === b.den

/** The meter a measure plays in, from its own section only (sections carry their meter on their first measure). */
function sectionMeterAt(score: Score, sec: Section, idx: number): TimeSig {
  for (let i = idx; i >= 0; i--) {
    const ts = score.measures.find(m => m.id === sec.measureIds[i])?.timeSignature
    if (ts) return { ...ts }
  }
  // legacy: a section without a meter on its first measure plays what is in effect where it first appears
  const at = readingOrder(score).findIndex(r => r.sectionId === sec.id)
  return at >= 0 ? effectiveTimeSig(score, at) : { num: 4, den: 4 }
}

/** The meter in effect at songOrder index `at` (what a section inserted there would continue). */
function meterAtPlacement(score: Score, at: number): TimeSig {
  const refs = readingOrder(score)
  if (refs.length === 0) return { num: 4, den: 4 }
  if (at <= 0) return effectiveTimeSig(score, 0)
  const prev = score.songOrder[Math.min(at, score.songOrder.length) - 1]!
  const last = refs.map(r => r.placementId).lastIndexOf(prev.id)
  return effectiveTimeSig(score, last)
}

/** How many strings these beats need, counted from the highest. A plugin's beat may still lack its notes: it is checked later. */
export const stringsNeeded = (beats: Beat[]) => beats.reduce((most, b) => (b.notes as Note[] | undefined ?? []).reduce((m, n) => Math.max(m, n.string + 1), most), 0)
function assertStrings(score: Score, measures: Measure[]) {
  const n = stringsNeeded(measures.flatMap(m => m.voices.flatMap(v => v.beats)))
  if (n > score.tuning.length) throw new RangeError(`the notes need ${n} strings, the song has ${score.tuning.length}`)
}

const clampIndex = (i: number, len: number) => Math.max(0, Math.min(Math.trunc(i), len))
const VALID_DEN = [1, 2, 4, 8, 16, 32]

function noteOf(score: Score, measureId: string, index: number, string: number): Note | undefined {
  return beatOf(score, measureId, index).notes.find(n => n.string === string)
}

/** Applies one named edit and returns a new score. The input is never mutated. */
export function applyEdit(score: Score, edit: Edit): Score {
  const s = structuredClone(score)
  switch (edit.type) {
    case 'setNote': {
      if (!Number.isInteger(edit.fret) || edit.fret < 0 || edit.fret > MAX_FRET) throw new RangeError(`fret ${edit.fret} out of range`)
      if (!Number.isInteger(edit.string) || edit.string < 0 || edit.string >= s.tuning.length) throw new RangeError(`string ${edit.string} out of range`)
      const b = beatOf(s, edit.measureId, edit.beat)
      b.notes = b.notes.filter(n => n.string !== edit.string)
      b.notes.push({ string: edit.string, fret: edit.fret })
      b.notes.sort((x, y) => x.string - y.string)
      b.rest = false
      break
    }
    case 'clearNote': {
      const b = beatOf(s, edit.measureId, edit.beat)
      b.notes = b.notes.filter(n => n.string !== edit.string)
      if (b.notes.length === 0) { b.rest = true; delete b.tremolo; delete b.whammy }
      break
    }
    case 'insertBeat': {
      const beats = beatsOf(s, edit.measureId)
      const at = Math.max(0, Math.min(edit.at, beats.length))
      beats.splice(at, 0, restBeat(edit.duration))
      break
    }
    case 'deleteBeat': {
      const beats = beatsOf(s, edit.measureId)
      beatOf(s, edit.measureId, edit.beat)
      beats.splice(edit.beat, 1)
      if (beats.length === 0) beats.push(restBeat())
      break
    }
    case 'setDuration':
      beatOf(s, edit.measureId, edit.beat).duration = { ...edit.duration }
      break
    case 'toggleNoteFlag': {
      const n = noteOf(s, edit.measureId, edit.beat, edit.string)
      if (!n) break
      setFlag(n, edit.flag, !n[edit.flag])
      break
    }
    case 'toggleSlide': {
      const n = noteOf(s, edit.measureId, edit.beat, edit.string)
      if (!n) break
      if (n.slide === 'to-next') delete n.slide
      else n.slide = 'to-next'
      break
    }
    case 'toggleBend': {
      const n = noteOf(s, edit.measureId, edit.beat, edit.string)
      if (!n) break
      if (n.bend) delete n.bend
      else n.bend = { semitones: 2 }
      break
    }
    case 'setBend': {
      const n = noteOf(s, edit.measureId, edit.beat, edit.string)
      if (!n) break
      if (!edit.bend) { delete n.bend; break }
      const { semitones, release, pre } = edit.bend
      if (!(semitones > 0 && semitones <= 4)) throw new RangeError(`bend of ${semitones} semitones`)
      n.bend = { semitones, ...(release ? { release: true } : {}), ...(pre ? { pre: true } : {}) }
      break
    }
    case 'setSlides': {
      const n = noteOf(s, edit.measureId, edit.beat, edit.string)
      if (!n) break
      if (edit.slideIn) n.slideIn = true
      else delete n.slideIn
      if (edit.slide) n.slide = edit.slide
      else delete n.slide
      break
    }
    case 'togglePalmMute': {
      const b = beatOf(s, edit.measureId, edit.beat)
      if (b.palmMute) delete b.palmMute
      else b.palmMute = true
      break
    }
    case 'setGrace': {
      const n = noteOf(s, edit.measureId, edit.beat, edit.string)
      if (!n) break
      if (!edit.grace) { delete n.grace; break }
      if (!okFret(edit.grace.fret)) throw new RangeError(`fret ${edit.grace.fret} out of range`)
      n.grace = { fret: edit.grace.fret, ...(edit.grace.slide ? { slide: true } : {}) }
      break
    }
    case 'setTrill': {
      const n = noteOf(s, edit.measureId, edit.beat, edit.string)
      if (!n) break
      if (edit.fret === null) { delete n.trill; break }
      if (!okFret(edit.fret)) throw new RangeError(`fret ${edit.fret} out of range`)
      n.trill = { fret: edit.fret }
      break
    }
    case 'setTremolo': {
      const b = beatOf(s, edit.measureId, edit.beat)
      if (edit.tremolo === null || b.rest) { delete b.tremolo; break }
      if (![8, 16, 32].includes(edit.tremolo)) throw new RangeError(`tremolo ${edit.tremolo} invalid`)
      b.tremolo = edit.tremolo
      break
    }
    case 'setWhammy': {
      const b = beatOf(s, edit.measureId, edit.beat)
      if (!edit.whammy || b.rest) { delete b.whammy; break }
      if (!okWhammy(edit.whammy)) throw new RangeError(`whammy bar of ${edit.whammy.semitones} semitones`)
      b.whammy = { semitones: edit.whammy.semitones, ...(edit.whammy.back ? { back: true } : {}) }
      break
    }
    case 'setBeats': {
      for (const n of edit.beats.flatMap(b => b.notes)) {
        for (const f of [n.fret, n.grace?.fret, n.trill?.fret]) if (f !== undefined && !okFret(f)) throw new RangeError(`fret ${f} out of range`)
        if (!Number.isInteger(n.string) || n.string < 0 || n.string >= s.tuning.length) throw new RangeError(`string ${n.string} out of range`)
      }
      beatsOf(s, edit.measureId)
      measureOf(s, edit.measureId).voices[0]!.beats = edit.beats.length ? structuredClone(edit.beats) : [restBeat()]
      break
    }
    case 'addMeasure': {
      const section = s.sections.find(x => x.id === edit.sectionId)
      if (!section) throw new Error(`unknown section ${edit.sectionId}`)
      if (edit.measureId && s.measures.some(x => x.id === edit.measureId)) throw new Error(`measure ${edit.measureId} exists`)
      const m = emptyMeasure(edit.measureId)
      const at = Math.max(0, Math.min(edit.at, section.measureIds.length))
      // a new first measure takes over the section's meter
      if (at === 0 && section.measureIds.length > 0) m.timeSignature = sectionMeterAt(s, section, 0)
      s.measures.push(m)
      section.measureIds.splice(at, 0, m.id)
      break
    }
    case 'setTuning':
      if (edit.tuning.length === 0 || edit.tuning.length > 10 || edit.tuning.some(t => !Number.isInteger(t) || t < 0 || t > 127)) throw new RangeError('this is not a tuning')
      if (s.measures.some(m => m.voices.some(v => v.beats.some(b => b.notes.some(n => n.string >= edit.tuning.length)))))
        throw new RangeError('the song has notes on strings this tuning does not have')
      s.tuning = [...edit.tuning]
      break
    case 'setKeySignature':
      if (!Number.isInteger(edit.keySignature) || edit.keySignature < -7 || edit.keySignature > 7) throw new RangeError(`key signature ${edit.keySignature} out of range`)
      s.keySignature = edit.keySignature
      break
    case 'addSection': {
      assertNewIds(s, { section: edit.sectionId, placement: edit.placementId, measure: edit.measureId })
      const name = edit.name.trim()
      if (!name) throw new RangeError('empty section name')
      const at = clampIndex(edit.at, s.songOrder.length)
      // the section that follows keeps the meter it plays in
      const next = s.sections.find(x => x.id === s.songOrder[at]?.sectionId), head = next && measureOf(s, next.measureIds[0]!)
      if (next && head && !head.timeSignature) head.timeSignature = sectionMeterAt(s, next, 0)
      s.measures.push({ ...emptyMeasure(edit.measureId), timeSignature: meterAtPlacement(s, at) })
      s.sections.push({ id: edit.sectionId, name, measureIds: [edit.measureId] })
      s.songOrder.splice(clampIndex(edit.at, s.songOrder.length), 0, { id: edit.placementId, sectionId: edit.sectionId, repeat: 1 })
      break
    }
    case 'renameSection': {
      const name = edit.name.trim()
      if (!name) throw new RangeError('empty section name')
      sectionOf(s, edit.sectionId).name = name
      break
    }
    case 'placeSection': {
      sectionOf(s, edit.sectionId)
      assertNewIds(s, { placement: edit.placementId })
      s.songOrder.splice(clampIndex(edit.at, s.songOrder.length), 0, { id: edit.placementId, sectionId: edit.sectionId, repeat: 1 })
      break
    }
    case 'movePlacement': {
      const [p] = s.songOrder.splice(placementIndex(s, edit.placementId), 1) as [Placement]
      s.songOrder.splice(clampIndex(edit.to, s.songOrder.length), 0, p)
      break
    }
    case 'removePlacement': {
      const i = placementIndex(s, edit.placementId)
      if (s.songOrder.length === 1) throw new RangeError('the song needs at least one placement')
      const [p] = s.songOrder.splice(i, 1) as [Placement]
      if (!s.songOrder.some(x => x.sectionId === p.sectionId)) {
        const sec = sectionOf(s, p.sectionId)
        s.sections = s.sections.filter(x => x !== sec)
        s.measures = s.measures.filter(m => !sec.measureIds.includes(m.id))
      }
      break
    }
    case 'setRepeat': {
      if (!Number.isInteger(edit.repeat) || edit.repeat < 1 || edit.repeat > 16) throw new RangeError(`repeat ${edit.repeat} out of range`)
      s.songOrder[placementIndex(s, edit.placementId)]!.repeat = edit.repeat
      break
    }
    case 'unlinkPlacement': {
      const p = s.songOrder[placementIndex(s, edit.placementId)]!
      if (s.songOrder.filter(x => x.sectionId === p.sectionId).length < 2) throw new RangeError('section is not linked')
      assertNewIds(s, { section: edit.sectionId })
      const src = sectionOf(s, p.sectionId)
      const measureIds = src.measureIds.map((mid, i) => {
        const id = `${edit.sectionId}.${i}`
        assertNewIds(s, { measure: id })
        const copy = structuredClone(measureOf(s, mid))
        copy.id = id
        copy.voices.forEach(v => v.beats.forEach((b, j) => (b.id = `${id}.${j}`)))
        s.measures.push(copy)
        return id
      })
      s.sections.push({ id: edit.sectionId, name: `${src.name} (copy)`, measureIds })
      p.sectionId = edit.sectionId
      break
    }
    case 'deleteMeasure': {
      measureOf(s, edit.measureId)
      const sec = s.sections.find(x => x.measureIds.includes(edit.measureId))
      if (!sec) throw new Error(`measure ${edit.measureId} is in no section`)
      if (sec.measureIds.length === 1) throw new RangeError('a section needs at least one measure')
      // keep the meter for the bars that follow: the next measure inherits the deleted one's meter
      const idx = sec.measureIds.indexOf(edit.measureId)
      const next = s.measures.find(m => m.id === sec.measureIds[idx + 1])
      if (next && !next.timeSignature) {
        const meter = sectionMeterAt(s, sec, idx)
        const before = idx > 0 ? sectionMeterAt(s, sec, idx - 1) : null
        if (!before || !sameSig(before, meter)) next.timeSignature = meter
      }
      sec.measureIds = sec.measureIds.filter(id => id !== edit.measureId)
      s.measures = s.measures.filter(m => m.id !== edit.measureId)
      break
    }
    case 'setTimeSignature': {
      const { num, den } = edit.timeSignature
      if (!Number.isInteger(num) || num < 1 || num > 32 || !VALID_DEN.includes(den)) throw new RangeError(`time signature ${num}/${den} invalid`)
      const m = measureOf(s, edit.measureId)
      const sec = s.sections.find(x => x.measureIds.includes(edit.measureId))
      if (!sec) throw new Error(`measure ${edit.measureId} is in no section`)
      const idx = sec.measureIds.indexOf(edit.measureId)
      const want = { num, den }
      if (sameSig(sectionMeterAt(s, sec, idx), want)) throw new RangeError('time signature unchanged')
      // a section's first measure always carries its meter; later ones only where it changes
      const before = idx > 0 ? sectionMeterAt(s, sec, idx - 1) : null
      if (before && sameSig(before, want)) delete m.timeSignature
      else m.timeSignature = want
      break
    }
    case 'insertMeasures': {
      assertStrings(s, edit.measures)
      const sec = sectionOf(s, edit.sectionId)
      const at = clampIndex(edit.at, sec.measureIds.length)
      const sectionMeter = at === 0 && sec.measureIds.length > 0 ? sectionMeterAt(s, sec, 0) : null
      // the bars after the paste keep the meter they play in
      const nextId = sec.measureIds[at]
      if (nextId) {
        const next = measureOf(s, nextId)
        if (!next.timeSignature) next.timeSignature = sectionMeterAt(s, sec, at)
      }
      const copies = edit.measures.map((src, i) => {
        const id = `${edit.pasteId}.${i}`
        assertNewIds(s, { measure: id })
        const m = structuredClone(src)
        m.id = id
        m.voices.forEach(v => v.beats.forEach((b, j) => (b.id = `${id}.${j}`)))
        return m
      })
      if (sectionMeter && copies[0] && !copies[0].timeSignature) copies[0].timeSignature = sectionMeter
      s.measures.push(...copies)
      sec.measureIds.splice(at, 0, ...copies.map(m => m.id))
      break
    }
    case 'replaceMeasures': {
      assertStrings(s, edit.measures)
      const sec = sectionOf(s, edit.sectionId)
      const n = sec.measureIds.length
      const { from, count } = edit
      if (!Number.isInteger(from) || !Number.isInteger(count) || from < 0 || count < 0 || from + count > n)
        throw new RangeError(`bad range ${from}+${count}`)
      if (n - count + edit.measures.length === 0) throw new RangeError('a section needs at least one measure')
      const sectionMeter = from === 0 ? sectionMeterAt(s, sec, 0) : null
      // the bars after the range keep the meter they play in
      const nextId = sec.measureIds[from + count]
      if (nextId) {
        const next = measureOf(s, nextId)
        if (!next.timeSignature) next.timeSignature = sectionMeterAt(s, sec, from + count)
      }
      const removed = new Set(sec.measureIds.slice(from, from + count))
      const copies = edit.measures.map((src, i) => {
        const id = `${edit.pasteId}.${i}`
        if (!removed.has(id)) assertNewIds(s, { measure: id })
        const m = structuredClone(src)
        m.id = id
        m.voices.forEach(v => v.beats.forEach((b, j) => (b.id = `${id}.${j}`)))
        return m
      })
      if (sectionMeter && copies[0] && !copies[0].timeSignature) copies[0].timeSignature = sectionMeter
      s.measures = s.measures.filter(m => !removed.has(m.id))
      s.measures.push(...copies)
      sec.measureIds.splice(from, count, ...copies.map(m => m.id))
      break
    }
    case 'clearMeasure': {
      const m = measureOf(s, edit.measureId)
      m.voices = [{ beats: [{ ...restBeat(), id: `${m.id}.0` }] }]
      break
    }
    case 'splitSection': {
      const sec = sectionOf(s, edit.sectionId)
      const n = sec.measureIds.length
      const { from, to } = edit
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to >= n) throw new RangeError(`bad range ${from}..${to}`)
      if (from === 0 && to === n - 1) throw new RangeError('the whole section is selected')
      if (s.songOrder.some(p => p.sectionId === sec.id && p.repeat > 1)) throw new RangeError('section has a repeated placement')
      const hasRest = to < n - 1
      assertNewIds(s, { section: edit.newSectionId })
      if (hasRest) assertNewIds(s, { section: edit.restSectionId })
      const name = edit.name.trim()
      if (!name) throw new RangeError('empty section name')
      // every part starts with the meter it already plays in
      const pin = (idx: number) => {
        const m = measureOf(s, sec.measureIds[idx]!)
        if (!m.timeSignature) m.timeSignature = sectionMeterAt(s, sec, idx)
      }
      pin(from)
      if (hasRest) pin(to + 1)
      const ids = sec.measureIds
      s.sections.push({ id: edit.newSectionId, name, measureIds: ids.slice(from, to + 1) })
      if (hasRest) s.sections.push({ id: edit.restSectionId, name: `${sec.name} (2)`, measureIds: ids.slice(to + 1) })
      s.songOrder = s.songOrder.flatMap(p => {
        if (p.sectionId !== sec.id) return [p]
        const out: Placement[] = []
        if (from > 0) out.push(p)
        // ids derive from the new (fresh) section ids, so splitting again never collides
        out.push({ id: from > 0 ? `${p.id}.${edit.newSectionId}` : p.id, sectionId: edit.newSectionId, repeat: 1 })
        if (hasRest) out.push({ id: `${p.id}.${edit.restSectionId}`, sectionId: edit.restSectionId, repeat: 1 })
        return out
      })
      if (s.songOrder.filter((p, i, a) => a.findIndex(q => q.id === p.id) !== i).length) throw new RangeError('placement id collision')
      if (from > 0) sec.measureIds = ids.slice(0, from)
      else s.sections = s.sections.filter(x => x !== sec)
      break
    }
  }
  return s
}
