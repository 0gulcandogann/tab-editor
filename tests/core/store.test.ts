import { createStore } from '../../src/core/store'
import { createScore } from '../../src/core/model'
import type { Edit } from '../../src/core/edits'

const fixture = () => {
  const s = createScore()
  const measureId = s.measures[0]!.id
  const e = (fret: number): Edit => ({ type: 'setNote', measureId, beat: 0, string: 0, fret })
  return { s, e }
}

test('store: grouped apply undoes in one step; new apply clears redo', () => {
  const { s, e } = fixture()
  const st = createStore(s)
  const initial = st.get()
  st.apply([e(1), e(2)])
  expect(st.canUndo()).toBe(true)
  st.undo()
  expect(st.get()).toEqual(initial)
  expect(st.canRedo()).toBe(true)
  st.redo()
  expect(st.get().measures[0]!.voices[0]!.beats[0]!.notes).toEqual([{ string: 0, fret: 2 }])
  st.undo()
  st.apply([e(3)])
  expect(st.canRedo()).toBe(false)
})

test('store: subscribers are called after apply, undo and redo', () => {
  const { s, e } = fixture()
  const st = createStore(s)
  let calls = 0
  const off = st.subscribe(() => calls++)
  st.apply([e(1)])
  st.undo()
  st.redo()
  expect(calls).toBe(3)
  off()
  st.undo()
  expect(calls).toBe(3)
})

test('store: undo with empty history is a no-op; empty apply records nothing', () => {
  const { s } = fixture()
  const st = createStore(s)
  st.undo()
  st.apply([])
  expect(st.canUndo()).toBe(false)
  expect(st.get()).toEqual(s)
})

test('store: a failing edit leaves state and history unchanged', () => {
  const { s, e } = fixture()
  const st = createStore(s)
  expect(() => st.apply([e(1), e(99)])).toThrow(RangeError)
  expect(st.get()).toEqual(s)
  expect(st.canUndo()).toBe(false)
})

test('store: apply with mergeWithPrevious replaces the last history entry', () => {
  const { s, e } = fixture()
  const st = createStore(s)
  st.apply([e(1)])
  st.apply([e(12)], { mergeWithPrevious: true })
  expect(st.get().measures[0]!.voices[0]!.beats[0]!.notes).toEqual([{ string: 0, fret: 12 }])
  st.undo()
  expect(st.get()).toEqual(s)
  expect(st.canUndo()).toBe(false)
})

test('store: mergeWithPrevious with empty history records a normal entry', () => {
  const { s, e } = fixture()
  const st = createStore(s)
  st.apply([e(5)], { mergeWithPrevious: true })
  st.undo()
  expect(st.get()).toEqual(s)
})

test('store: history is capped at 500 entries', () => {
  const { s, e } = fixture()
  const st = createStore(s)
  for (let i = 0; i < 510; i++) st.apply([e(i % 24)])
  let n = 0
  while (st.canUndo()) { st.undo(); n++ }
  expect(n).toBe(500)
})

test('store.reset replaces the score and clears undo and redo', () => {
  const { s, e } = fixture()
  const st = createStore(s)
  st.apply([e(1)]); st.apply([e(2)]); st.undo()
  let emitted = 0
  st.subscribe(() => emitted++)
  const fresh = createScore()
  st.reset(fresh)
  expect(st.get()).toBe(fresh)
  expect(st.canUndo()).toBe(false)
  expect(st.canRedo()).toBe(false)
  expect(emitted).toBe(1)
})
