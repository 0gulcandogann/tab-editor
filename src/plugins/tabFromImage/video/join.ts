/** Joins the bars read from each frame into one tab. Positions decide what is the same bar, never the notes. */
import { AnswerError, EMPTY_BAR as EMPTY, barProblem, type TabAnswer } from '../answer'
import type { Kept } from './detect'
import type { FrameAnswer, FrameBar } from './frames'

/** The frames that are switched on, with the scroll distance of skipped ones added to the next. */
export function pickFrames(kept: Kept[], on: boolean[]): Kept[] {
  const out: Kept[] = []
  let skipped = 0, headless = false
  kept.forEach((k, i) => {
    if (k.how !== 'scroll') { skipped = 0; headless = false }
    if (!on[i]) {
      if (k.how === 'scroll') skipped += k.shift
      else headless = true
      return
    }
    if (k.how === 'scroll' && headless) out.push({ ...k, how: 'page', shift: 0 })
    else out.push(skipped ? { ...k, shift: k.shift + skipped } : k)
    skipped = 0
    headless = false
  })
  return out
}

type Beats = FrameBar['beats']

interface Placed {
  beats: Beats
  left: number
  right: number
  /** 2 complete, 1 cut off at the edge, 0 not readable */
  quality: 0 | 1 | 2
  cutLeft: boolean
  cutRight: boolean
  item: number
  t: number
  check: boolean
}

export interface Joined {
  answer: TabAnswer
  /** empty bars standing for something that could not be read; `bar` counts from 1 */
  unread: { t: number; bar: number; item: number }[]
  /** bars read differently in two frames, never seen whole, or not adding up; counted from 1 */
  check: number[]
}

export function joinFrames(items: { kept: Kept; answer: FrameAnswer }[], strings: number): Joined {
  const shown = items.map(i => i.answer).filter(a => a.hasTab && a.readable)
  const tuning = shown.find(a => a.tuning?.length)?.tuning ?? null
  // a tab with another string count is one clear message, not a list of unreadable bars
  const range = tuning && tuning.length !== strings ? tuning.length : tuning ? strings : stringsUsed(shown, strings)
  const meter = shown.find(a => a.timeSignature)?.timeSignature ?? { num: 4, den: 4 }
  const fits = (beats: Beats) => Math.abs(lengthOf(beats) - meter.num / meter.den) < 1e-6
  // 4/4 is only a guess when no time signature was read: then most bars must agree with it
  const complete = shown.flatMap(a => a.bars.filter(b => b.beats.length && !b.cutLeft && !b.cutRight))
  const known = shown.some(a => a.timeSignature) || complete.filter(b => fits(b.beats)).length * 2 > complete.length
  const all: Placed[] = []
  let run: Placed[] = [], offset = 0
  const endRun = () => { all.push(...run); run = [] }

  items.forEach(({ kept, answer }, item) => {
    if (kept.how === 'scroll') offset += kept.shift
    else { endRun(); offset = 0 }
    if (!answer.hasTab) return
    const at = { item, t: kept.t, check: false, cutLeft: false, cutRight: false }
    if (!answer.readable || !answer.bars.length) {
      // the new part of this frame is at its right
      const x = offset + 1 - (kept.how === 'scroll' ? kept.shift / 2 : 0.5)
      place(run, { ...at, beats: EMPTY, left: x, right: x, quality: 0 })
      return
    }
    /** the bar before this one in the same picture: the reading order beats a badly measured position */
    let before: Placed | null = null
    answer.bars.forEach(b => {
      const bad = !b.beats.length || barProblem(b.beats, range) !== null
      const bar: Placed = { ...at, beats: bad ? EMPTY : b.beats, left: offset + b.left, right: offset + b.right, quality: bad ? 0 : b.cutLeft || b.cutRight ? 1 : 2, cutLeft: b.cutLeft, cutRight: b.cutRight }
      if (kept.how !== 'scroll') { run.push(bar); return } // reading order; the frame may have several lines
      const twin = run.findIndex(p => p.item !== item && (samePlace(p, bar) || twoEnds(p, bar) || twoEnds(bar, p)))
      if (twin < 0) { place(run, bar, before); before = bar; return }
      const old = run[twin]!
      before = old
      if (old.quality > bar.quality) return
      const differ = old.quality === 2 && bar.quality === 2 && JSON.stringify(old.beats) !== JSON.stringify(bar.beats)
      if (differ && known && fits(old.beats) && !fits(bar.beats)) { old.check = true; return } // the reading that fills the bar
      if (old.quality === 1 && bar.quality === 1) {
        // two parts of one bar: keep the longer reading, remember the whole stretch
        const longer: Placed = old.right - old.left >= bar.right - bar.left ? old : bar
        run[twin] = before = { ...longer, left: Math.min(old.left, bar.left), right: Math.max(old.right, bar.right),
          cutLeft: (old.left < bar.left ? old : bar).cutLeft, cutRight: (old.right > bar.right ? old : bar).cutRight }
        return
      }
      run[twin] = before = { ...bar, check: old.check || differ }
    })
  })
  endRun()

  if (!all.some(b => b.quality > 0)) throw new AnswerError(shown.length || items.some(i => i.answer.hasTab) ? 'The tab in the video could not be read.' : 'No tab was found in the video.')
  // A wrong rhythm shows in the sum. The first bar may be a pickup and the last one short; and when
  // most bars do not fit, it is the meter that was not read.
  const whole = all.map((b, i) => ({ b, i })).filter(({ b, i }) => b.quality === 2 && i > 0 && i < all.length - 1)
  const off = whole.filter(({ b }) => !fits(b.beats))
  if (off.length * 2 < whole.length) for (const { b } of off) b.check = true
  const rank = { low: 0, medium: 1, high: 2 }
  return {
    answer: {
      readable: true, reason: null, tuning,
      timeSignature: shown.find(a => a.timeSignature)?.timeSignature ?? null,
      bars: all.map(b => ({ beats: b.beats })),
      confidence: shown.reduce((c, a) => (rank[a.confidence] < rank[c] ? a.confidence : c), 'high' as TabAnswer['confidence']),
    },
    unread: all.flatMap((b, i) => (b.quality === 0 ? [{ t: b.t, bar: i + 1, item: b.item }] : [])),
    check: all.flatMap((b, i) => (b.check || b.quality === 1 ? [i + 1] : [])),
  }
}

/** How long a bar is, in whole notes. */
export const lengthOf = (beats: Beats) => beats.reduce((sum, b) => sum + (b.dotted ? 1.5 : 1) * (b.triplet ? 2 / 3 : 1) / Number(b.duration.slice(2)), 0)

/** The strings the tab uses. A stray note past the song's strings is a slip; a quarter of the bars is not. */
function stringsUsed(answers: FrameAnswer[], strings: number): number {
  const top = answers.flatMap(a => a.bars.map(b => Math.max(0, ...b.beats.flatMap(bt => bt.notes.map(n => n.string)))))
  return top.filter(n => n > strings).length * 4 >= top.length ? Math.max(strings, ...top) : strings
}

/** Two bars are the same when they share at least half of the shorter one. */
function samePlace(a: Placed, b: Placed): boolean {
  const short = Math.min(a.right - a.left, b.right - b.left)
  return short > 0 && Math.min(a.right, b.right) - Math.max(a.left, b.left) >= short / 2
}

/** `a` runs off its frame's right edge and `b` off its frame's left edge, over the same stretch: one wide bar. */
const twoEnds = (a: Placed, b: Placed) => a.cutRight && b.cutLeft && a.left <= b.left && b.left <= a.right

/** Inserts by position within a scrolling run, but never before `after`. */
function place(run: Placed[], bar: Placed, after: Placed | null = null) {
  const mid = (p: Placed) => (p.left + p.right) / 2
  const start = after ? run.indexOf(after) + 1 : 0
  const i = run.findIndex((p, k) => k >= start && mid(p) > mid(bar))
  run.splice(i < 0 ? run.length : i, 0, bar)
}
