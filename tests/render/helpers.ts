import { applyEdit, type Edit } from '../../src/core/edits'
import { createScore, type Score } from '../../src/core/model'

/** n measures, each with `beats` eighth-note rest beats (adds measures to the first section). */
export function scoreWith(measures: number, beats: number): Score {
  let s = createScore()
  const sectionId = s.sections[0]!.id
  for (let i = 1; i < measures; i++) s = applyEdit(s, { type: 'addMeasure', sectionId, at: i })
  for (const m of s.measures) {
    const edits: Edit[] = [{ type: 'setDuration', measureId: m.id, beat: 0, duration: { value: 8, dots: 0 } }]
    for (let b = 1; b < beats; b++) edits.push({ type: 'insertBeat', measureId: m.id, at: b, duration: { value: 8, dots: 0 } })
    s = edits.reduce(applyEdit, s)
  }
  return s
}
