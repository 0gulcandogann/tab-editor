import { applyEdit, type Edit } from '../core/edits'
import type { Measure, Score } from '../core/model'
import { effectiveTimeSig, readingOrder } from '../core/order'
import type { Cursor } from './cursor'

/** The selected measure range in reading order (inclusive), or null without an anchor. */
export function selectedRange(c: Cursor): { from: number; to: number } | null {
  if (c.anchor === undefined) return null
  return { from: Math.min(c.anchor, c.ref), to: Math.max(c.anchor, c.ref) }
}

/** The cursor without its selection. */
export function collapse(c: Cursor): Cursor {
  const { anchor: _anchor, from: _from, ...rest } = c
  return rest
}

/** "Section N": the first free number from sections + 1. */
export function nextSectionName(score: Score): string {
  const names = new Set(score.sections.map(s => s.name))
  let n = score.sections.length + 1
  while (names.has(`Section ${n}`)) n++
  return `Section ${n}`
}

function selectedIds(score: Score, c: Cursor): string[] {
  const r = selectedRange(c)
  if (!r) return []
  const refs = readingOrder(score).slice(r.from, r.to + 1)
  return [...new Set(refs.map(x => x.measureId))]
}

/** Deep copies of the selected measures in reading order. */
export function copySelection(score: Score, c: Cursor): Measure[] {
  const r = selectedRange(c)
  if (!r) return []
  const clip = readingOrder(score).slice(r.from, r.to + 1).map(x => structuredClone(score.measures.find(m => m.id === x.measureId)!))
  // the first bar carries the meter it was written in, so a paste plays it the same way
  if (clip[0] && !clip[0].timeSignature) clip[0].timeSignature = effectiveTimeSig(score, r.from)
  return clip
}

/** Deletes each id once; a section that would lose every measure keeps its first one, cleared. */
function deleteMeasuresEdits(score: Score, ids: Set<string>): Edit[] {
  const edits: Edit[] = []
  for (const sec of score.sections) {
    const gone = sec.measureIds.filter(id => ids.has(id))
    if (gone.length === 0) continue
    if (gone.length === sec.measureIds.length) {
      edits.push({ type: 'clearMeasure', measureId: gone[0]! })
      gone.slice(1).forEach(id => edits.push({ type: 'deleteMeasure', measureId: id }))
    } else gone.forEach(id => edits.push({ type: 'deleteMeasure', measureId: id }))
  }
  return edits
}

/** Index, after the edits, of the last ref before `from` that survives (or 0). */
function refBefore(score: Score, from: number, kept: (measureId: string) => boolean): number {
  const survivors = readingOrder(score).slice(0, from).filter(r => kept(r.measureId)).length
  return Math.max(0, survivors - 1)
}

export function deleteSelectionEdits(score: Score, c: Cursor): { edits: Edit[]; cursor: Cursor } {
  const r = selectedRange(c)
  if (!r) return { edits: [], cursor: c }
  const ids = new Set(selectedIds(score, c))
  const edits = deleteMeasuresEdits(score, ids)
  const cleared = new Set(edits.flatMap(e => (e.type === 'clearMeasure' ? [e.measureId] : [])))
  const ref = refBefore(score, r.from, id => !ids.has(id) || cleared.has(id))
  return { edits, cursor: { ...collapse(c), ref, beat: 0 } }
}

/** Pastes `clip` after the cursor's measure, or in place of the selection; the cursor goes to the last pasted measure. Null for an empty clip. */
export function pasteEdits(score: Score, c: Cursor, clip: Measure[], pasteId: string): { edits: Edit[]; cursor: Cursor } | null {
  if (clip.length === 0) return null
  const refs = readingOrder(score)
  const range = selectedRange(c)
  const start = refs[range ? range.from : c.ref]
  if (!start) return null
  const sec = score.sections.find(s => s.id === start.sectionId)!
  const idx = sec.measureIds.indexOf(start.measureId)
  const insert: Edit = { type: 'insertMeasures', sectionId: sec.id, at: range ? idx : idx + 1, pasteId, measures: clip }
  const edits: Edit[] = [insert]
  // insert first, so a fully selected section is never left empty
  if (range) edits.push(...deleteMeasuresEdits(applyEdit(score, insert), new Set(selectedIds(score, c))))
  const after = edits.reduce(applyEdit, score)
  // the cursor ends on the last pasted measure, so pasting again continues after it
  const ref = readingOrder(after).findIndex(r => r.placementId === start.placementId && r.measureId === `${pasteId}.${clip.length - 1}`)
  return { edits, cursor: { ...collapse(c), ref: Math.max(0, ref), beat: 0 } }
}

/** Splits the selection, inside one placement, into a new section. Null when it cannot. */
export function makeSectionEdits(score: Score, c: Cursor, ids: { newSectionId: string; restSectionId: string }, name: string): { edits: Edit[]; cursor: Cursor } | null {
  const r = selectedRange(c)
  if (!r) return null
  const refs = readingOrder(score)
  const a = refs[r.from], b = refs[r.to]
  if (!a || !b || a.placementId !== b.placementId) return null
  const sec = score.sections.find(s => s.id === a.sectionId)!
  if (score.songOrder.some(p => p.sectionId === sec.id && p.repeat > 1)) return null
  const from = sec.measureIds.indexOf(a.measureId), to = sec.measureIds.indexOf(b.measureId)
  if (from === 0 && to === sec.measureIds.length - 1) return null
  const edit: Edit = { type: 'splitSection', sectionId: sec.id, from, to, ...ids, name }
  const pid = from > 0 ? `${a.placementId}.${ids.newSectionId}` : a.placementId
  let after: Score
  try { after = applyEdit(score, edit) } catch (err) { if (err instanceof RangeError) return null; throw err }
  const ref = readingOrder(after).findIndex(x => x.placementId === pid)
  return { edits: [edit], cursor: { ...collapse(c), ref, beat: 0 } }
}
