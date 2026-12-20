import { applyEdit, type Edit } from './edits'
import type { Score } from './model'

export const HISTORY_LIMIT = 500

export interface Store {
  get(): Score
  /**
   * Applies all edits as one history entry. All-or-nothing: if one throws, nothing changes.
   * With mergeWithPrevious, the result replaces the last entry (e.g. the second digit of fret 12).
   */
  apply(edits: Edit[], opts?: { mergeWithPrevious?: boolean }): void
  /** Makes `score` the current song as one history entry (a plugin edit, already checked). */
  commit(score: Score): void
  /** Replaces the score (opening a file, a new song) and clears undo and redo. */
  reset(score: Score): void
  undo(): void
  redo(): void
  canUndo(): boolean
  canRedo(): boolean
  subscribe(fn: (s: Score) => void): () => void
}

export function createStore(initial: Score): Store {
  let current = initial
  const past: Score[] = []
  let future: Score[] = []
  const subs = new Set<(s: Score) => void>()
  const emit = () => subs.forEach(fn => fn(current))

  return {
    get: () => current,
    apply(edits, opts = {}) {
      if (edits.length === 0) return
      const next = edits.reduce(applyEdit, current)
      if (!(opts.mergeWithPrevious && past.length > 0)) {
        past.push(current)
        if (past.length > HISTORY_LIMIT) past.shift()
      }
      future = []
      current = next
      emit()
    },
    commit(score) {
      past.push(current)
      if (past.length > HISTORY_LIMIT) past.shift()
      future = []
      current = score
      emit()
    },
    reset(score) {
      past.length = 0
      future = []
      current = score
      emit()
    },
    undo() {
      const prev = past.pop()
      if (!prev) return
      future.push(current)
      current = prev
      emit()
    },
    redo() {
      const next = future.pop()
      if (!next) return
      past.push(current)
      current = next
      emit()
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    subscribe(fn) {
      subs.add(fn)
      return () => subs.delete(fn)
    },
  }
}
