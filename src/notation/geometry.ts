import type { DurationValue } from '../core/model'
import type { Accidental } from './accidentals'
import { staffStep, type Spelled } from './pitch'

export const NOTATION = { lineGap: 8, above: 72, below: 64, headRx: 4.6, headRy: 3.5, stemLen: 28 }
export const NOTATION_BLOCK = NOTATION.above + 4 * NOTATION.lineGap + NOTATION.below

export interface HeadGeom { step: number; y: number; xOffset: number; accidental: Accidental }
export interface BeatGeom { heads: HeadGeom[]; stemUp: boolean; stemX: number; stemEndY: number; ledgerSteps: number[] }

/** y relative to the top staff line (0); one diatonic step = half a line gap. */
export function stepY(step: number): number {
  return ((8 - step) * NOTATION.lineGap) / 2
}

export function beatGeometry(input: { spelled: Spelled; accidental: Accidental }[], value: DurationValue, x: number, shift12 = 0): BeatGeom {
  const heads: HeadGeom[] = input
    .map(h => { const step = staffStep(h.spelled) + shift12; return { step, y: stepY(step), xOffset: 0, accidental: h.accidental } })
    .sort((a, b) => a.step - b.step)
  const avg = heads.reduce((s, h) => s + h.step, 0) / Math.max(1, heads.length)
  const stemUp = avg < 4

  // seconds: the head on the far side of the stem moves across it
  const shift = 2 * NOTATION.headRx
  const order = stemUp ? heads : [...heads].reverse()
  for (let i = 1; i < order.length; i++) {
    const prev = order[i - 1]!, cur = order[i]!
    if (Math.abs(cur.step - prev.step) === 1 && prev.xOffset === 0) cur.xOffset = stemUp ? shift : -shift
  }

  const top = heads[heads.length - 1]?.y ?? stepY(4)
  const bottom = heads[0]?.y ?? stepY(4)
  const stemX = stemUp ? x + NOTATION.headRx : x - NOTATION.headRx
  const stemEndY = value === 1 ? bottom : stemUp ? top - NOTATION.stemLen : bottom + NOTATION.stemLen

  const ledgerSteps: number[] = []
  const low = heads[0]?.step ?? 4, high = heads[heads.length - 1]?.step ?? 4
  for (let s = -2; s >= low; s -= 2) ledgerSteps.push(s)
  for (let s = 10; s <= high; s += 2) ledgerSteps.push(s)

  return { heads, stemUp, stemX, stemEndY, ledgerSteps }
}
