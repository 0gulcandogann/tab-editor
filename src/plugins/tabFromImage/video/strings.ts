/**
 * Checks the strings the AI wrote against the picture it read. The AI sometimes puts a right fret on the
 * string beside it; where the numbers are drawn can be seen without knowing what they say.
 */
import type { FrameAnswer, FrameBar } from './frames'
import { look, type Gray } from './detect'
import { lengthOf } from './join'

/** One moment of the tab: the numbers drawn above each other. */
export interface Column { x: number; notes: { string: number; wide: boolean }[] }

/**
 * Strokes between two rows, measured against the paper between the strings. Not the ink of the detector:
 * that compares with everything around, and a dark edge near a staff hides its numbers.
 */
function strokes(p: Gray, top: number, bottom: number, gap: number): Uint8Array {
  const { width: w, height: h, data } = p, block = Math.max(8, Math.round(gap * 4)), ink = new Uint8Array(w * h)
  const from = Math.max(0, Math.floor(top - gap / 2)), to = Math.min(h - 1, Math.ceil(bottom + gap / 2))
  const paper: number[] = [], counts = new Uint32Array(256)
  for (let b = 0; b < w; b += block) {
    counts.fill(0)
    let n = 0
    for (let y = top; y <= bottom; y++) for (let x = b; x < Math.min(w, b + block); x++) { counts[data[y * w + x]!]!++; n++ }
    let v = 0
    for (let sum = counts[0]!; sum < n / 2; sum += counts[++v]!);
    paper.push(v)
  }
  // how much the numbers stand out: nearly the strongest strokes of the staff
  counts.fill(0)
  let n = 0
  for (let y = top; y <= bottom; y++) for (let x = 0; x < w; x++) { counts[Math.abs(data[y * w + x]! - paper[Math.floor(x / block)]!)]!++; n++ }
  let strong = 255
  for (let sum = counts[255]!; strong > 0 && sum < n * 0.01; sum += counts[--strong]!);
  for (let y = from; y <= to; y++) for (let x = 0; x < w; x++) if (Math.abs(data[y * w + x]! - paper[Math.floor(x / block)]!) > Math.max(20, strong * 0.45)) ink[y * w + x] = 1
  return ink
}

/** The numbers of the picture, staff by staff from left to right, or null when no staff is found. `covered` gets the places where something wide lies over the tab. */
export function drawnColumns(picture: Gray, strings: number, covered: number[] = []): Column[] | null {
  const v = look(picture), { w, h } = v
  if (!v.bands.length || v.bands.some(b => b.lines.length !== strings)) return null
  return v.bands.flatMap(band => {
    const first = band.lines[0]!, last = band.lines[strings - 1]!, gap = (last - first) / (strings - 1)
    if (gap < 9) return [] // too small to tell a number from a mark
    const ink = strokes(picture, Math.ceil(first), Math.floor(last), gap)
    // bar lines and playheads run from the first string to the last
    const tall = new Uint8Array(w)
    for (let x = 0, run = 0; x < w; x++) {
      let n = 0
      for (let y = Math.ceil(first); y <= last; y++) n += ink[y * w + x]!
      run = n > (last - first) * 0.8 ? run + 1 : 0
      if (run === Math.ceil(gap * 0.2) + 1) covered.push(x) // too wide for a bar line: a playhead, which may hide a number
      if (run) for (let k = -1; k <= 1; k++) if (x + k >= 0 && x + k < w) tall[x + k] = 1
    }
    const found: { x: number; string: number; wide: boolean }[] = []
    band.lines.forEach((l, s) => {
      const top = Math.max(0, Math.ceil(l - gap / 2)), bottom = Math.min(h - 1, Math.floor(l + gap / 2))
      const boxes: { left: number; right: number; up: number; down: number; reach: number }[] = []
      for (let x = 0; x < w; x++) {
        if (tall[x]) continue
        let up = 0, down = 0
        for (let y = top; y <= bottom; y++) if (Math.abs(y - l) > 1.6 && ink[y * w + x]) { if (y < l) up = Math.max(up, l - y); else down = Math.max(down, y - l) }
        if (!up && !down) continue
        const reach = up && down ? up + down : 0, box = boxes[boxes.length - 1]
        if (box && x - box.right <= gap * 0.3) { box.right = x; box.up = Math.max(box.up, up); box.down = Math.max(box.down, down); box.reach = Math.max(box.reach, reach) }
        else boxes.push({ left: x, right: x, up, down, reach })
      }
      for (const b of boxes) {
        const width = b.right - b.left + 1
        // a number stands across its string; ties hang on one side, slides are never upright
        if (b.reach < gap * 0.4 || Math.min(b.up, b.down) < gap * 0.1 || width < gap * 0.15 || width > gap * 2.6) continue
        found.push({ x: (b.left + b.right) / 2, string: s + 1, wide: width > gap * 0.62 })
      }
    })
    const columns: Column[] = []
    for (const n of found.sort((a, b) => a.x - b.x)) {
      const c = columns[columns.length - 1]
      if (c && n.x - c.x <= gap * 0.5 && !c.notes.some(o => o.string === n.string)) c.notes.push({ string: n.string, wide: n.wide })
      else columns.push({ x: n.x, notes: [{ string: n.string, wide: n.wide }] })
    }
    return columns
  })
}

/** What it costs to match a note with a number on another string, to match chords of other sizes, and to leave one out. */
const STRING = 1, SIZE = 1.6, LEFT_OUT = 1
/** A tied note is seldom drawn again, and if so mostly at the start of a bar. */
const TIED_OUT = 0.05, TIED_INSIDE = 0.6
/** One digit where the AI read two is nearly impossible; the other way round a slide or a bracket touches the number. */
const TOO_NARROW = 0.6, TOO_WIDE = 0.1
/** Later notes stand further right. Spacing is seldom even, so being out of place counts, but not for much. */
const OUT_OF_PLACE = 2.5, OUT_AT_MOST = 0.5
/** A note is moved only when every way to match the picture without that string for it costs this much more. */
const CLEAR = 0.5
/**
 * With more than this share of the notes on other strings, it is the lines that were not found right. The
 * AI can shift a few bars in a row, so more is believed when at least a third of the bars are all right.
 */
const MOST = 0.35, MOST_WITH_GOOD_BARS = 0.65

/**
 * Puts notes on the string where the picture has them. Only bars whose every moment has its place in the
 * picture, one for one, are touched.
 */
export function checkStrings(answer: FrameAnswer, picture: Gray, strings: number): { answer: FrameAnswer; moved: number } {
  const covered: number[] = [], drawn = answer.bars.length ? drawnColumns(picture, strings, covered) : null
  if (!drawn?.length) return { answer, moved: 0 }
  const beats = answer.bars.flatMap((b, bar) => {
    const all = lengthOf(b.beats)
    return b.beats.flatMap((beat, at) => (beat.rest || !beat.notes.length ? [] : [{ bar, at, notes: beat.notes,
      // where it should stand in its bar, 0 to 1; a bar cut off by the edge says nothing about that
      when: b.cutLeft || b.cutRight ? null : lengthOf(b.beats.slice(0, at)) / all }]))
  })
  const tied = (i: number) => beats[i]!.notes.every(n => n.techniques.includes('tie'))
  const cost = (i: number, j: number) => {
    const a = beats[i]!.notes, d = drawn[j]!.notes, bar = answer.bars[beats[i]!.bar]!, x = drawn[j]!.x / picture.width
    // the bar lines the AI gave are a little off, never by much
    const away = Math.min(1, Math.max(0, bar.left - x - 0.01, x - bar.right - 0.01) * 20)
    const { when } = beats[i]!, wide = bar.right - bar.left
    const place = when === null || wide <= 0 ? 0 : Math.min(OUT_AT_MOST, Math.max(0, Math.abs((x - bar.left) / wide - 0.05 - when * 0.95) - 0.05) * OUT_OF_PLACE)
    if (a.length !== d.length) return SIZE * Math.abs(a.length - d.length) + away
    const off = a.filter(n => !d.some(o => o.string === n.string)).length / a.length
    const width = a.length > 1 || a[0]!.fret === null ? 0 : a[0]!.fret > 9 && !d[0]!.wide ? TOO_NARROW : a[0]!.fret < 10 && d[0]!.wide ? TOO_WIDE : 0
    return STRING * off + width + away + place + (tied(i) && beats[i - 1]?.bar === beats[i]!.bar ? TIED_INSIDE : 0)
  }
  const n = beats.length, m = drawn.length
  const stringsOf = (j: number) => drawn[j]!.notes.map(o => o.string).sort((x, y) => x - y).join()
  /** The cheapest way to walk through both in order; `ban` is a beat and the strings it may not be put on. */
  const walk = (ban?: { beat: number; strings: string }) => {
    const sum = Array.from({ length: n + 1 }, () => new Float64Array(m + 1)), step = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1))
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
      if (!i && !j) continue
      let best = Infinity
      const take = (c: number, how: number) => { if (c < best) { best = c; step[i]![j] = how } }
      if (i && j && !(ban?.beat === i - 1 && ban.strings === stringsOf(j - 1))) take(sum[i - 1]![j - 1]! + cost(i - 1, j - 1), 1)
      if (i) take(sum[i - 1]![j]! + (tied(i - 1) ? TIED_OUT : LEFT_OUT), 2)
      if (j) take(sum[i]![j - 1]! + LEFT_OUT, 3)
      sum[i]![j] = best
    }
    return { total: sum[n]![m]!, step }
  }
  const { total, step } = walk()
  const place = new Array<number>(n).fill(-1), spare: number[] = []
  for (let i = n, j = m; i || j;) {
    const how = step[i]![j]!
    if (how === 1) place[--i] = --j
    else if (how === 2) i--
    else spare.push(--j)
  }
  const matched = place.flatMap((j, i) => (j >= 0 ? [{ bar: beats[i]!.bar, off: beats[i]!.notes.some(o => !drawn[j]!.notes.some(d => d.string === o.string)) }] : []))
  const off = matched.filter(p => p.off), good = new Set(matched.map(p => p.bar)).size - new Set(off.map(p => p.bar)).size
  if (off.length > matched.length * (good * 3 >= answer.bars.length ? MOST_WITH_GOOD_BARS : MOST)) return { answer, moved: 0 }
  let moved = 0
  /** the note before, where it is now, and whether the picture has it there: a tied note rings on there */
  let last: { string: number; fret: number | null; seen: boolean } | null = null
  const bars = answer.bars.map((b, bar): FrameBar => {
    const mine = beats.map((_, i) => i).filter(i => beats[i]!.bar === bar), at = mine.filter(i => place[i]! >= 0)
    const whole = at.length > 0 && mine.every(i => (place[i]! >= 0 ? beats[i]!.notes.length === drawn[place[i]!]!.notes.length : tied(i)))
      && !spare.some(j => j > place[at[0]!]! && j < place[at[at.length - 1]!]!)
      // a hidden number and a mark taken for one would make up for each other
      && !covered.some(x => x / picture.width > b.left + 0.005 && x / picture.width < b.right - 0.005)
    const next = b.beats.slice()
    for (const i of mine) {
      const { notes, at: k } = beats[i]!
      const one = notes.length === 1 ? notes[0]! : null, before = last
      last = one && { string: one.string, fret: one.fret, seen: place[i]! >= 0 && stringsOf(place[i]!) === String(one.string) }
      const put = (strings: number[]) => {
        const order = [...notes].sort((x, y) => x.string - y.string)
        next[k] = { ...next[k]!, notes: notes.map(o => ({ ...o, string: strings[order.indexOf(o)]! })) }
        if (last) last = { ...last, string: strings[0]!, seen: true }
      }
      if (tied(i) && one && before?.fret === one.fret) {
        if (before.seen && (place[i]! < 0 || stringsOf(place[i]!) === String(before.string))) put([before.string])
        else if (place[i]! < 0) last = { ...last!, seen: before.seen && before.string === one.string }
        continue
      }
      if (!whole || place[i]! < 0) continue
      const there = drawn[place[i]!]!.notes.map(o => o.string).sort((x, y) => x - y)
      if (notes.every(o => there.includes(o.string)) || walk({ beat: i, strings: stringsOf(place[i]!) }).total < total + CLEAR) continue
      const was = notes.map(o => o.string).sort((x, y) => x - y)
      if (there.some((s, q) => Math.abs(s - was[q]!) > 1)) continue // the AI slips to the next string, not further
      put(there)
      moved++
    }
    return { ...b, beats: next }
  })
  return { answer: { ...answer, bars }, moved }
}
