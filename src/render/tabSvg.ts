import type { Beat, Score } from '../core/model'
import { meters, readingOrder } from '../core/order'
import type { Cursor } from '../editor/cursor'
import { beatRange, inRange } from '../editor/beats'
import { selectedRange } from '../editor/selection'
import { notationSystems } from './notationSvg'
import { placementMarks } from './sectionMarks'
import { pitchName as noteName } from '../core/tuning'
import { fretLabel, halfBox, renderTechniques, tremoloSlashes } from './techniques'
import { TAB, TIME_SIG_WIDTH, tabTop, type BeatBox, type TabLayout } from './tabLayout'

const r = (n: number) => Math.round(n * 10) / 10
const STEM = 26, HALF_STEM = 14, BEAM_H = 3, BEAM_GAP = 5
const flagsOf = (b: Beat) => Math.max(0, Math.log2(b.duration.value) - 2)

/** The rhythm under the tab of one bar, beamed like the notation. `y`: where the stems begin. */
function rhythm(beats: Beat[], boxes: BeatBox[], groups: number[][], y: number): string {
  let out = ''
  const end = y + STEM, x = (i: number) => boxes[i]!.x, beamed = new Set(groups.flat())
  const beam = (x1: number, x2: number, level: number) => `<rect class="t-beam" x="${r(x1 - 0.5)}" y="${r(end - BEAM_H - level * BEAM_GAP)}" width="${r(x2 - x1 + 1)}" height="${BEAM_H}"/>`
  beats.forEach((b, i) => {
    if (b.rest) return
    const long = b.duration.value
    if (b.tremolo) out += tremoloSlashes('t-trem', b.tremolo, x(i), y + 7)
    if (long === 1) return
    const to = long === 2 ? y + HALF_STEM : end
    out += `<line class="t-stem" x1="${r(x(i))}" x2="${r(x(i))}" y1="${y}" y2="${to}"/>`
    if (!beamed.has(i)) for (let f = 0; f < flagsOf(b); f++) out += `<path class="t-flag" d="M${r(x(i))} ${end - f * 5} q5 -1.5 6.5 -7"/>`
    for (let d = 0; d < b.duration.dots; d++) out += `<circle class="t-dot" cx="${r(x(i) + 5 + d * 4)}" cy="${y + 5}" r="1.5"/>`
  })
  for (const g of groups) {
    out += beam(x(g[0]!), x(g[g.length - 1]!), 0)
    g.forEach((i, k) => {
      for (let level = 1; level < flagsOf(beats[i]!); level++) {
        const on = (n: number | undefined) => n !== undefined && flagsOf(beats[n]!) > level
        if (on(g[k + 1])) out += beam(x(i), x(g[k + 1]!), level)
        else if (!on(g[k - 1])) out += k ? beam(x(i) - 7, x(i), level) : beam(x(i), x(i) + 7, level)
      }
    })
  }
  // a tuplet has its number once, between two hooks
  for (let i = 0; i < beats.length;) {
    const t = beats[i]!.duration.tuplet
    if (!t) { i++; continue }
    let j = i
    while (j + 1 < beats.length && j + 1 < i + t.n && beats[j + 1]!.duration.tuplet?.n === t.n) j++
    const x1 = x(i) - 4, x2 = x(j) + 4, mid = (x1 + x2) / 2, by = end + 8
    if (j > i) out += `<path class="t-tuplet" d="M${r(x1)} ${by - 4} v4 H${r(mid - 7)} M${r(mid + 7)} ${by} H${r(x2)} v-4"/>`
    out += `<text class="t-mark" x="${r(mid)}" y="${by + 3.5}" text-anchor="middle">${t.n}</text>`
    i = j + 1
  }
  return out
}

export const renderTabSvg = (score: Score, layout: TabLayout, cursor: Cursor | null): string =>
  `<svg class="tab" xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}">${renderSystems(score, layout, cursor).map(s => `<g>${s}</g>`).join('')}</svg>`

/** Draws into `el`. When the size is still the same only the lines that changed are replaced: a long song is a lot of picture. */
export function drawTab(el: HTMLElement, score: Score, layout: TabLayout, cursor: Cursor | null): void {
  const lines = renderSystems(score, layout, cursor), last = drawn.get(el), svg = el.querySelector('svg.tab')
  if (svg && last && last.width === layout.width && last.height === layout.height && last.lines.length === lines.length && svg.children.length === lines.length) {
    lines.forEach((line, i) => { if (line !== last.lines[i]) svg.children[i]!.innerHTML = line })
  } else el.innerHTML = `<svg class="tab" xmlns="http://www.w3.org/2000/svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}">${lines.map(s => `<g>${s}</g>`).join('')}</svg>`
  drawn.set(el, { width: layout.width, height: layout.height, lines })
}
const drawn = new WeakMap<HTMLElement, { width: number; height: number; lines: string[] }>()

/** Tab and notation, line by line. */
function renderSystems(score: Score, layout: TabLayout, cursor: Cursor | null): string[] {
  const refs = readingOrder(score), sigs = meters(score), byId = new Map(score.measures.map(m => [m.id, m])), notation = notationSystems(score, layout, cursor)
  const strings = score.tuning.length
  const lastY = (strings - 1) * TAB.stringGap
  return layout.systems.map((sys, i) => {
    let out = ''
    const top = tabTop(sys)
    const yOf = (s: number) => top + s * TAB.stringGap
    const last = sys.measures[sys.measures.length - 1]
    const end = last ? last.x + last.width : TAB.clefWidth

    for (let s = 0; s < strings; s++) out += `<line class="t-line" x1="0" x2="${end}" y1="${yOf(s)}" y2="${yOf(s)}"/>`
    // TAB clef and string names
    const mid = top + lastY / 2
    ;['T', 'A', 'B'].forEach((ch, i) => (out += `<text class="t-clef" x="10" y="${mid - 14 + i * 14 + 4}" text-anchor="middle">${ch}</text>`))
    score.tuning.forEach((midi, s) => {
      const name = noteName(midi + score.capo)
      // the letter interrupts its line, like the numbers do
      out += `<rect class="t-bg" x="27" y="${yOf(s) - 5}" width="${name.length * 5.4 + 6}" height="10"/><text class="t-string" x="30" y="${yOf(s) + 3.5}">${name}</text>`
    })
    const startX = sys.measures[0]?.x ?? TAB.clefWidth
    out += `<line class="t-bar" x1="${startX}" x2="${startX}" y1="${top}" y2="${top + lastY}"/>`

    const picked = cursor && beatRange(cursor)
    if (picked) for (const bb of sys.beats) if (inRange(picked, bb)) out += `<rect class="s-sel" x="${bb.x - bb.width / 2}" y="${top - 8}" width="${bb.width}" height="${lastY + 16}"/>`
    const sel = cursor && selectedRange(cursor)
    for (const m of sys.measures) {
      const right = m.x + m.width
      if (sel && m.ref >= sel.from && m.ref <= sel.to) out += `<rect class="s-sel" x="${m.x}" y="${top - 8}" width="${m.width}" height="${lastY + 16}"/>`
      if (m.fill !== 'full') out += `<rect class="t-${m.fill}" x="${m.x}" y="${top}" width="${m.width}" height="${lastY}"/>`
      out += `<line class="t-bar" x1="${right}" x2="${right}" y1="${top}" y2="${top + lastY}"/>`
      if (m.slot) out += `<g class="t-add${cursor?.ref === m.ref ? ' here' : ''}"><title>${m.slot.bar ? 'Add a bar' : 'Add a beat'}</title><rect x="${m.slot.x - 11}" y="${top - 8}" width="22" height="${lastY + 16}" rx="5"/><path d="M${m.slot.x - 4} ${top + lastY / 2}h8M${m.slot.x} ${top + lastY / 2 - 4}v8"/></g>`
      out += placementMarks(m, top, top + lastY, [top + lastY / 2 - TAB.stringGap, top + lastY / 2 + TAB.stringGap], m.ref === refs.length - 1)
      if (m.showTimeSig) {
        const ts = sigs[m.ref]!
        const tx = m.x + TAB.measurePad / 2 + TIME_SIG_WIDTH / 2
        out += `<text class="t-ts" x="${tx}" y="${top + lastY * 0.4}" text-anchor="middle">${ts.num}</text>`
        out += `<text class="t-ts" x="${tx}" y="${top + lastY * 0.9}" text-anchor="middle">${ts.den}</text>`
      }
    }

    out += renderTechniques(score, sys, top, yOf)
    for (const bb of sys.beats) {
      const id = refs[bb.ref]!.measureId
      const beat = byId.get(id)!.voices[0]!.beats[bb.beat]!
      const isCur = !!cursor && cursor.ref === bb.ref && cursor.beat === bb.beat
      for (const n of beat.notes) {
        const y = yOf(n.string)
        const label = fretLabel(n)
        const w = halfBox(n) * 2
        const onCur = isCur && cursor!.string === n.string
        out += `<rect class="${onCur ? 't-cur' : 't-bg'}" x="${bb.x - w / 2}" y="${y - 7}" width="${w}" height="14" rx="3"/>`
        out += `<text class="${onCur ? 't-curtxt' : 't-num'}" x="${bb.x}" y="${y + 4.8}" text-anchor="middle">${label}</text>`
      }
      if (isCur && !beat.notes.some(n => n.string === cursor!.string)) {
        out += `<rect class="t-cur" x="${bb.x - 7}" y="${yOf(cursor!.string) - 7}" width="14" height="14" rx="3"/>`
      }
    }
    for (const m of sys.measures) out += rhythm(byId.get(refs[m.ref]!.measureId)!.voices[0]!.beats, sys.beats.filter(b => b.ref === m.ref), m.shape.groups, top + lastY + 10)
    return out + notation[i]!
  })
}
