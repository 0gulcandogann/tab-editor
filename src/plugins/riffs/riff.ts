/** A riff is a small song with one section. These make one out of bars, and put one into a song. */
import { stringsNeeded } from '../../core/edits'
import { createScore, newId, type Measure, type Score } from '../../core/model'
import { meters, readingOrder } from '../../core/order'
import type { Edit } from '../api'

/** The bars as a riff: their notes, tuning, key, and the meter they are played in. Null when there are none. */
export function riffFrom(score: Score, measureIds: string[], name: string): Score | null {
  const order = readingOrder(score), sigs = meters(score)
  const bars = measureIds.flatMap(id => { const at = order.findIndex(r => r.measureId === id), m = score.measures.find(x => x.id === id); return m ? [{ m, time: sigs[at] ?? { num: 4, den: 4 } }] : [] })
  if (!bars.length) return null
  const measures = bars.map(({ m, time }, i): Measure => {
    const { timeSignature: _, ...rest } = structuredClone(m), id = newId(), last = bars[i - 1]?.time
    rest.voices.forEach(v => v.beats.forEach(b => { b.id = newId() }))
    return { ...rest, id, ...(!last || last.num !== time.num || last.den !== time.den ? { timeSignature: { ...time } } : {}) }
  })
  // a tie from a note that is not here
  measures[0]!.voices[0]?.beats[0]?.notes.forEach(n => { delete n.tieFromPrev })
  const base = createScore({ tuning: score.tuning }), section = { id: newId(), name, measureIds: measures.map(m => m.id) }
  return { ...base, meta: { title: name, artist: '' }, capo: score.capo, keySignature: score.keySignature, measures, sections: [section], songOrder: [{ id: newId(), sectionId: section.id, repeat: 1 }] }
}

/** Nothing has been written yet: one bar without a note. */
export const isBlank = (s: Score) => s.measures.length === 1 && s.measures[0]!.voices.every(v => v.beats.every(b => !b.notes.length))

/** The edits that add a riff as a new section after the placement `after` (or at the end), and the section's id. */
export function riffEdits(score: Score, riff: Score, name: string, after: string | null): { edits: Edit[]; sectionId: string } {
  const measures = riff.measures
  if (isBlank(score)) { // the riff is the song's beginning, and brings its tuning and key along
    const section = score.sections[0]!
    return { sectionId: section.id, edits: [
      { type: 'setTuning', tuning: riff.tuning }, { type: 'setKeySignature', keySignature: riff.keySignature },
      { type: 'replaceMeasures', sectionId: section.id, from: 0, count: 1, pasteId: newId(), measures },
      // a name the user gave it stays
      ...(/^Riff \d+$/.test(section.name) ? [{ type: 'renameSection' as const, sectionId: section.id, name }] : []),
    ] }
  }
  const strings = stringsNeeded(measures.flatMap(m => m.voices.flatMap(v => v.beats)))
  if (strings > score.tuning.length) throw new Error(`"${name}" uses ${strings} strings; this song has ${score.tuning.length}.`)
  const at = after === null ? -1 : score.songOrder.findIndex(p => p.id === after), sectionId = newId()
  return { sectionId, edits: [
    { type: 'addSection', sectionId, name: freeName(name, score.sections.map(s => s.name)), measureId: newId(), placementId: newId(), at: at < 0 ? score.songOrder.length : at + 1 },
    { type: 'replaceMeasures', sectionId, from: 0, count: 1, pasteId: newId(), measures },
  ] }
}

/** The name, or "name (2)", "name (3)"… when it is taken. */
export function freeName(name: string, taken: string[]): string {
  if (!taken.includes(name)) return name
  let n = 2
  while (taken.includes(`${name} (${n})`)) n++
  return `${name} (${n})`
}
