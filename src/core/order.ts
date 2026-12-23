import type { Score, TimeSig } from './model'

export interface MeasureRef {
  placementId: string
  sectionId: string
  measureId: string
}

/** The measures in reading order: each placement once (repeats are not expanded). */
export function readingOrder(score: Score): MeasureRef[] {
  const refs: MeasureRef[] = []
  for (const p of score.songOrder) {
    const section = score.sections.find(s => s.id === p.sectionId)
    if (!section) continue
    for (const measureId of section.measureIds) refs.push({ placementId: p.id, sectionId: section.id, measureId })
  }
  return refs
}

/** The meter of every bar in reading order: the same as effectiveTimeSig for each, in one go. */
export function meters(score: Score): TimeSig[] {
  const own = new Map(score.measures.map(m => [m.id, m.timeSignature]))
  let now: TimeSig = { num: 4, den: 4 }
  return readingOrder(score).map(r => { now = own.get(r.measureId) ?? now; return { ...now } })
}

export function effectiveTimeSig(score: Score, index: number): TimeSig {
  const refs = readingOrder(score)
  for (let i = Math.min(index, refs.length - 1); i >= 0; i--) {
    const m = score.measures.find(x => x.id === refs[i]!.measureId)
    if (m?.timeSignature) return { ...m.timeSignature }
  }
  return { num: 4, den: 4 }
}
