import type { Duration } from '../core/model'

export interface Cursor {
  /** index in readingOrder(score) */
  ref: number
  beat: number
  string: number
  /** duration used for new beats */
  duration: Duration
  /** selection anchor (a reading-order ref); the selection is the measures from anchor to ref */
  anchor?: number
  /** the other end of a selection of beats; bars and beats are never selected together */
  from?: { ref: number; beat: number }
}

export function initialCursor(): Cursor {
  return { ref: 0, beat: 0, string: 0, duration: { value: 4, dots: 0 } }
}
