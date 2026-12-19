import { beatGeometry, stepY, NOTATION, NOTATION_BLOCK } from '../../src/notation/geometry'
import type { Spelled } from '../../src/notation/pitch'

const p = (letter: Spelled['letter'], octave: number): { spelled: Spelled; accidental: null } => ({ spelled: { letter, octave, alter: 0 }, accidental: null })

test('constants', () => {
  expect(NOTATION).toEqual({ lineGap: 8, above: 40, below: 64, headRx: 4.6, headRy: 3.5, stemLen: 28 })
  expect(NOTATION_BLOCK).toBe(136)
})

test('stepY: top line 0, bottom line 32, E4 at bottom', () => {
  expect(stepY(8)).toBe(0)
  expect(stepY(0)).toBe(32)
  expect(stepY(4)).toBe(16)
})

test('low C3 (step -9): stem up, ledger lines at -2,-4,-6,-8', () => {
  const g = beatGeometry([p(0, 3)], 8, 100)
  expect(g.stemUp).toBe(true)
  expect(g.ledgerSteps).toEqual([-2, -4, -6, -8])
  expect(g.heads[0]!.y).toBe(stepY(-9))
  expect(g.stemX).toBe(100 + NOTATION.headRx)
  expect(g.stemEndY).toBe(stepY(-9) - NOTATION.stemLen)
})

test('high A5 (step 10): stem down, ledger at 10', () => {
  const g = beatGeometry([p(5, 5)], 4, 50)
  expect(g.heads[0]!.step).toBe(10)
  expect(g.stemUp).toBe(false)
  expect(g.ledgerSteps).toEqual([10])
  expect(g.stemX).toBe(50 - NOTATION.headRx)
  expect(g.stemEndY).toBe(stepY(10) + NOTATION.stemLen)
})

test('power chord C3-G3-C4: stem up from the lowest head, ends 28 above the highest', () => {
  const g = beatGeometry([p(0, 4), p(4, 3), p(0, 3)], 8, 0)
  expect(g.stemUp).toBe(true)
  expect(g.stemEndY).toBe(stepY(-2) - NOTATION.stemLen)
  expect(g.heads.map(h => h.xOffset)).toEqual([0, 0, 0])
})

test('second in chord with stem up: upper head shifted right', () => {
  const g = beatGeometry([p(0, 4), p(1, 4)], 4, 0) // C4, D4
  const d = g.heads.find(h => h.step === -1)!
  const c = g.heads.find(h => h.step === -2)!
  expect(g.stemUp).toBe(true)
  expect(d.xOffset).toBe(2 * NOTATION.headRx)
  expect(c.xOffset).toBe(0)
})

test('second in chord with stem down: lower head shifted left', () => {
  const g = beatGeometry([p(1, 5), p(2, 5)], 4, 0) // D5, E5
  expect(g.stemUp).toBe(false)
  expect(g.heads.find(h => h.step === 6)!.xOffset).toBe(-2 * NOTATION.headRx)
  expect(g.heads.find(h => h.step === 7)!.xOffset).toBe(0)
})

test('whole note has no stem', () => {
  const g = beatGeometry([p(0, 4)], 1, 0)
  expect(g.stemEndY).toBe(g.heads[0]!.y)
})

test('lowest Drop C note (C3, step -9) fits inside the block', () => {
  expect(stepY(-9)).toBe(68)
  expect(stepY(-9) + NOTATION.headRy).toBeLessThanOrEqual(4 * NOTATION.lineGap + NOTATION.below - 6)
})
