import { handleKey, initialCursor, TWO_DIGIT_MS, type Cursor, type KeyInput, type PendingDigit } from '../../src/editor/keymap'
import { applyEdit, type Edit } from '../../src/core/edits'
import { createScore, type Score } from '../../src/core/model'
import { readingOrder } from '../../src/core/order'

const key = (k: string, time = 0, mods: Partial<KeyInput> = {}): KeyInput => ({ key: k, ctrl: false, shift: false, alt: false, time, ...mods })

/** Runs a sequence of keys, applying edits like the UI does. */
function run(score: Score, keys: KeyInput[], cursor: Cursor = initialCursor()) {
  let s = score, c = cursor, p: PendingDigit | null = null
  let last: Edit[] = []
  for (const k of keys) {
    const r = handleKey(s, c, p, k)
    s = r.edits.reduce(applyEdit, s)
    c = r.cursor; p = r.pending; last = r.edits
  }
  return { s, c, last }
}
const beatsAt = (s: Score, ref: number) => {
  const id = readingOrder(s)[ref]!.measureId
  return s.measures.find(m => m.id === id)!.voices[0]!.beats
}
const fretAt = (s: Score, ref: number, beat: number, string: number) =>
  beatsAt(s, ref)[beat]?.notes.find(n => n.string === string)?.fret

test('initialCursor: ref 0, beat 0, string 0, quarter', () => {
  expect(initialCursor()).toEqual({ ref: 0, beat: 0, string: 0, duration: { value: 4, dots: 0 } })
  expect(TWO_DIGIT_MS).toBe(600)
})

test('"1" then "2" within 600 ms → fret 12', () => {
  const { s } = run(createScore(), [key('1', 1000), key('2', 1500)])
  expect(fretAt(s, 0, 0, 0)).toBe(12)
})

test('a combined second digit asks to merge with the previous history entry', () => {
  const s = createScore()
  const first = handleKey(s, initialCursor(), null, key('1', 1000))
  expect(first.mergeWithPrevious).toBe(false)
  const s1 = first.edits.reduce(applyEdit, s)
  expect(handleKey(s1, first.cursor, first.pending, key('2', 1100)).mergeWithPrevious).toBe(true)
  expect(handleKey(s1, first.cursor, first.pending, key('2', 1900)).mergeWithPrevious).toBe(false)
})

test('"1" then "2" after 700 ms → fret 2', () => {
  const { s } = run(createScore(), [key('1', 1000), key('2', 1700)])
  expect(fretAt(s, 0, 0, 0)).toBe(2)
})

test('"3" then "5" quickly → fret 5 (35 > 24)', () => {
  const { s } = run(createScore(), [key('3', 1000), key('5', 1100)])
  expect(fretAt(s, 0, 0, 0)).toBe(5)
})

test('two digits on different strings do not combine', () => {
  const { s } = run(createScore(), [key('1', 1000), key('ArrowDown', 1050), key('2', 1100)])
  expect(fretAt(s, 0, 0, 0)).toBe(1)
  expect(fretAt(s, 0, 0, 1)).toBe(2)
})

test('→ at end of an under-full measure inserts a beat with cursor.duration', () => {
  const { s, c } = run(createScore(), [key('ArrowRight')])
  expect(beatsAt(s, 0)).toHaveLength(2)
  expect(beatsAt(s, 0)[1]!.duration).toEqual({ value: 4, dots: 0 })
  expect(c).toMatchObject({ ref: 0, beat: 1 })
})

test('→ at end of a full measure adds a measure and moves the cursor into it', () => {
  const { s, c } = run(createScore(), [key('ArrowRight'), key('ArrowRight'), key('ArrowRight'), key('ArrowRight')])
  expect(beatsAt(s, 0)).toHaveLength(4)
  expect(readingOrder(s)).toHaveLength(2)
  expect(c).toMatchObject({ ref: 1, beat: 0 })
})

test('a measure added by → starts with a beat of cursor.duration', () => {
  const eighths = run(createScore(), [key('-'), ...Array.from({ length: 8 }, () => key('ArrowRight'))])
  expect(eighths.c).toMatchObject({ ref: 1, beat: 0 })
  expect(beatsAt(eighths.s, 1)).toHaveLength(1)
  expect(beatsAt(eighths.s, 1)[0]!.duration).toEqual({ value: 8, dots: 0 })
})

test('→ in the middle moves without edits; ← crosses back to the previous measure', () => {
  const r = run(createScore(), [key('ArrowRight'), key('ArrowRight'), key('ArrowRight'), key('ArrowRight')])
  const back = run(r.s, [key('ArrowLeft')], r.c)
  expect(back.c).toMatchObject({ ref: 0, beat: 3 })
  expect(back.last).toEqual([])
  const fwd = run(r.s, [key('ArrowRight')], { ...back.c })
  expect(fwd.c).toMatchObject({ ref: 1, beat: 0 })
  expect(fwd.last).toEqual([])
})

test('← at the very start stays put', () => {
  const { c } = run(createScore(), [key('ArrowLeft')])
  expect(c).toMatchObject({ ref: 0, beat: 0 })
})

test('Ctrl+→ / Ctrl+← jump to the first beat of the next / previous measure', () => {
  const r = run(createScore(), ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight'].map(k => key(k)))
  expect(r.c).toMatchObject({ ref: 1, beat: 1 })
  const a = run(r.s, [key('ArrowLeft', 0, { ctrl: true })], r.c)
  expect(a.c).toMatchObject({ ref: 0, beat: 0 })
  const b = run(r.s, [key('ArrowRight', 0, { ctrl: true })], a.c)
  expect(b.c).toMatchObject({ ref: 1, beat: 0 })
})

test('↑ at string 0 stays at 0; ↓ at the last string stays', () => {
  expect(run(createScore(), [key('ArrowUp')]).c.string).toBe(0)
  const down = run(createScore(), Array.from({ length: 8 }, () => key('ArrowDown')))
  expect(down.c.string).toBe(5)
})

test('"-" on a quarter beat sets an eighth and updates cursor.duration; "=" doubles back; bounds hold', () => {
  const r = run(createScore(), [key('-')])
  expect(beatsAt(r.s, 0)[0]!.duration).toEqual({ value: 8, dots: 0 })
  expect(r.c.duration).toEqual({ value: 8, dots: 0 })
  const up = run(r.s, [key('='), key('='), key('='), key('=')], r.c)
  expect(beatsAt(up.s, 0)[0]!.duration.value).toBe(1)
  const down = run(createScore(), Array.from({ length: 6 }, () => key('-')))
  expect(beatsAt(down.s, 0)[0]!.duration.value).toBe(64)
})

test('"." cycles dots and "t" toggles a triplet', () => {
  const r = run(createScore(), [key('.')])
  expect(beatsAt(r.s, 0)[0]!.duration).toEqual({ value: 4, dots: 1 })
  const r2 = run(r.s, [key('.'), key('t')], r.c)
  expect(beatsAt(r2.s, 0)[0]!.duration).toEqual({ value: 4, dots: 0, tuplet: { n: 3, of: 2 } })
  const r3 = run(r2.s, [key('t')], r2.c)
  expect(beatsAt(r3.s, 0)[0]!.duration).toEqual({ value: 4, dots: 0 })
})

test('technique keys toggle on the note under the cursor', () => {
  const { s } = run(createScore(), ['5', 'p', 'h', 'v', 'x', 'l', 's', 'b'].map((k, i) => key(k, i * 1000)))
  const b = beatsAt(s, 0)[0]!
  expect(b.palmMute).toBe(true)
  expect(b.notes[0]).toMatchObject({ fret: 5, hammerPull: true, vibrato: true, dead: true, tieFromPrev: true, slide: 'to-next', bend: { semitones: 2 } })
})

test('"r" clears every note of the beat; Delete clears the note at the cursor string', () => {
  const a = run(createScore(), [key('3', 0), key('ArrowDown', 1000), key('5', 2000), key('Delete', 3000)])
  expect(beatsAt(a.s, 0)[0]!.notes).toEqual([{ string: 0, fret: 3 }])
  const b = run(a.s, [key('r', 4000)], a.c)
  expect(beatsAt(b.s, 0)[0]).toMatchObject({ rest: true, notes: [] })
})

test('Enter inserts a beat after the cursor and moves to it', () => {
  const { s, c } = run(createScore(), [key('7'), key('Enter', 1000)])
  expect(beatsAt(s, 0)).toHaveLength(2)
  expect(beatsAt(s, 0)[1]!.rest).toBe(true)
  expect(c.beat).toBe(1)
})

test('Backspace deletes the beat and moves the cursor back', () => {
  const r = run(createScore(), [key('ArrowRight'), key('9', 1000), key('Backspace', 2000)])
  expect(beatsAt(r.s, 0)).toHaveLength(1)
  expect(r.c.beat).toBe(0)
})

test('unmapped key returns handled: false and no edits; Ctrl+Z is left to the UI', () => {
  for (const k of [key('q'), key('z', 0, { ctrl: true })]) {
    const r = handleKey(createScore(), initialCursor(), null, k)
    expect(r.handled).toBe(false)
    expect(r.edits).toEqual([])
  }
})

const ctrl = (k: string) => key(k, 0, { ctrl: true })

test('Ctrl+Enter inserts a measure after the cursor and moves into it', () => {
  let s = createScore()
  s = applyEdit(s, { type: 'addMeasure', sectionId: s.sections[0]!.id, at: 1, measureId: 'M2' })
  const first = s.measures[0]!.id
  const { s: t, c } = run(s, [ctrl('Enter')])
  const ids = t.sections[0]!.measureIds
  expect(ids).toHaveLength(3)
  expect(ids[0]).toBe(first)
  expect(ids[2]).toBe('M2')
  expect(c).toMatchObject({ ref: 1, beat: 0 })
})

test('Ctrl+Enter in a linked second placement lands in that placement', () => {
  let s = createScore()
  const sec = s.sections[0]!.id
  s = applyEdit(s, { type: 'placeSection', sectionId: sec, placementId: 'P2', at: 1 })
  const { s: t, c } = run(s, [ctrl('Enter')], { ...initialCursor(), ref: 1 })
  expect(readingOrder(t)[c.ref]).toMatchObject({ placementId: 'P2' })
  expect(c.ref).toBe(3)
})

test('Ctrl+Backspace deletes the cursor measure and moves to the previous measure end', () => {
  let s = createScore()
  const sec = s.sections[0]!.id
  s = applyEdit(s, { type: 'addMeasure', sectionId: sec, at: 1, measureId: 'M2' })
  s = applyEdit(s, { type: 'insertBeat', measureId: s.measures[0]!.id, at: 1, duration: { value: 4, dots: 0 } })
  const { s: t, c } = run(s, [ctrl('Backspace')], { ...initialCursor(), ref: 1 })
  expect(t.sections[0]!.measureIds).toEqual([s.measures[0]!.id])
  expect(c).toMatchObject({ ref: 0, beat: 1 })
})

test('Ctrl+Backspace on a one-measure section does nothing', () => {
  const s = createScore()
  const r = handleKey(s, initialCursor(), null, ctrl('Backspace'))
  expect(r.handled).toBe(false)
  expect(r.edits).toEqual([])
})

const shift = (k: string, mods: Partial<KeyInput> = {}) => key(k, 0, { shift: true, ...mods })
function bars(n: number): Score {
  let s = createScore()
  for (let i = 1; i < n; i++) s = applyEdit(s, { type: 'addMeasure', sectionId: s.sections[0]!.id, at: i, measureId: `B${i}` })
  return s
}

test('Shift+→ twice selects 3 measures; → collapses; Esc clears', () => {
  const s = bars(4)
  let r = run(s, [shift('ArrowRight'), shift('ArrowRight')])
  expect(r.c).toMatchObject({ anchor: 0, ref: 2, beat: 0 })
  r = run(s, [shift('ArrowRight'), key('ArrowRight')])
  expect(r.c.anchor).toBeUndefined()
  r = run(s, [shift('ArrowRight'), key('Escape')])
  expect(r.c.anchor).toBeUndefined()
  expect(r.c.ref).toBe(1)
  r = run(s, [shift('ArrowRight', { ctrl: true }), shift('ArrowLeft')])
  expect(r.c).toMatchObject({ anchor: 0, ref: 0 })
})

test('Ctrl+A selects everything', () => {
  const { c } = run(bars(3), [ctrl('a')], { ...initialCursor(), ref: 1 })
  expect(c).toMatchObject({ anchor: 0, ref: 2 })
})

test('Delete with a selection deletes the measures', () => {
  const { s, c } = run(bars(4), [shift('ArrowRight'), key('Delete')], { ...initialCursor(), ref: 1 })
  expect(readingOrder(s)).toHaveLength(2)
  expect(c).toMatchObject({ ref: 0 })
  expect(c.anchor).toBeUndefined()
})

test('a digit with a selection collapses it and writes the fret', () => {
  const { s, c } = run(bars(3), [shift('ArrowRight'), key('5')])
  expect(c.anchor).toBeUndefined()
  expect(fretAt(s, 1, 0, 0)).toBe(5)
})

test('Ctrl+G splits and the cursor lands in the new section', () => {
  const { s, c } = run(bars(3), [ctrl('ArrowRight'), shift('ArrowRight'), ctrl('g')])
  expect(s.sections.map(x => x.name)).toEqual(['Riff 1', 'Section 2'])
  expect(c).toMatchObject({ ref: 1, beat: 0 })
  expect(readingOrder(s)[1]!.sectionId).toBe(s.sections[1]!.id)
  expect(run(bars(3), [ctrl('g')]).last).toEqual([])
})

const noteAt = (s: Score) => beatsAt(s, 0)[0]!.notes.find(n => n.string === 0)
const seven = () => run(createScore(), [key('7')]).s

test('B cycles full → ½ → ¼ → 1½ → 2 → off, one edit each', () => {
  let s = seven()
  const seen: unknown[] = []
  for (let i = 0; i < 6; i++) {
    const r = run(s, [key('b')])
    expect(r.last).toHaveLength(1)
    s = r.s
    seen.push(noteAt(s)!.bend?.semitones ?? null)
  }
  expect(seen).toEqual([2, 1, 0.5, 3, 4, null])
})

test('Shift+B cycles bend → release → pre-bend on a bent note; on a note without a bend it does nothing', () => {
  let s = run(seven(), [key('b'), key('b')]).s // ½
  const styles: unknown[] = []
  for (let i = 0; i < 3; i++) {
    s = run(s, [key('B', 0, { shift: true })]).s
    const b = noteAt(s)!.bend!
    styles.push([b.semitones, !!b.release, !!b.pre])
  }
  expect(styles).toEqual([[1, true, false], [1, false, true], [1, false, false]])
  const plain = run(seven(), [key('B', 0, { shift: true })])
  expect(plain.last).toEqual([])
  expect(noteAt(plain.s)!.bend).toBeUndefined()
})

test('Shift+S cycles slide in → slide out → off and keeps slide to the next note', () => {
  let s = run(seven(), [key('s')]).s
  const seen: unknown[] = []
  for (let i = 0; i < 3; i++) {
    s = run(s, [key('S', 0, { shift: true })]).s
    const n = noteAt(s)!
    seen.push([!!n.slideIn, n.slide ?? null])
  }
  // slide to the next note stays; with it there is no slide out, so Shift+S only toggles slide in
  expect(seen).toEqual([[true, 'to-next'], [false, 'to-next'], [true, 'to-next']])
  // on a note without slide to the next: in → out → off
  let t = seven()
  const plain: unknown[] = []
  for (let i = 0; i < 3; i++) {
    t = run(t, [key('S', 0, { shift: true })]).s
    const n = noteAt(t)!
    plain.push([!!n.slideIn, n.slide ?? null])
  }
  expect(plain).toEqual([[true, null], [false, 'out'], [false, null]])
})

test('G, I and N toggle ghost, let ring and harmonic', () => {
  const s = run(seven(), [key('g'), key('i'), key('n')]).s
  expect(noteAt(s)).toMatchObject({ ghost: true, letRing: true, harmonic: true })
})

test('on an empty string B, Shift+B and Shift+S do nothing and add no edit', () => {
  for (const k of [key('b'), key('B', 0, { shift: true }), key('S', 0, { shift: true })]) {
    expect(run(createScore(), [k]).last).toEqual([])
  }
})
