import type { Beat, Score } from '../core/model'
import { meters, readingOrder } from '../core/order'
import type { Cursor } from '../editor/cursor'
import { beatRange, inRange } from '../editor/beats'
import { selectedRange } from '../editor/selection'
import { measureAccidentals, type Accidental } from '../notation/accidentals'
import { beamGroups } from '../notation/beaming'
import { beatGeometry, NOTATION, stepY, type BeatGeom } from '../notation/geometry'
import { clefShift, keyAlter, spell, staffStep, writtenPitch } from '../notation/pitch'
import { escText, placementMarks } from './sectionMarks'
import { TAB, TIME_SIG_WIDTH, staffTop, type BeatBox, type TabLayout } from './tabLayout'
import { tremoloSlashes } from './techniques'

const { lineGap, headRx, headRy, stemLen } = NOTATION
const STAFF_H = 4 * lineGap
const BEAM_H = 4
const BEAM_GAP = 6
const SHARP_STEPS = [8, 5, 9, 6, 3, 7, 4] // F5 C5 G5 D5 A4 E5 B4
const FLAT_STEPS = [4, 7, 3, 6, 2, 5, 1] // B4 E5 A4 D5 G4 C5 F4
const ACC_GLYPH: Record<Exclude<Accidental, null>, string> = { sharp: '♯', flat: '♭', natural: '♮' }

const r = (n: number) => Math.round(n * 100) / 100

interface Drawn { bb: BeatBox; beat: Beat; geom: BeatGeom | null; deadSteps: Set<number>; stepOfString: Map<number, number> }

function restGlyph(beat: Beat, x: number, top: number): string {
  const v = beat.duration.value
  if (v === 1) return `<rect class="n-rest" x="${r(x - 5)}" y="${top + lineGap}" width="10" height="4"/>`
  if (v === 2) return `<rect class="n-rest" x="${r(x - 5)}" y="${top + 2 * lineGap - 4}" width="10" height="4"/>`
  const glyph = v === 4 ? '𝄽' : v === 8 ? '𝄾' : '𝄿'
  return `<text class="n-rest" x="${r(x)}" y="${top + 3 * lineGap}" text-anchor="middle">${glyph}</text>`
}

function flagPath(x: number, y: number, up: boolean): string {
  const d = up ? `M${r(x)} ${r(y)} c 0 6 9 8 7 16` : `M${r(x)} ${r(y)} c 0 -6 9 -8 7 -16`
  return `<path class="n-flag" d="${d}"/>`
}

export const renderNotationSvg = (score: Score, layout: TabLayout, cursor: Cursor | null): string => notationSystems(score, layout, cursor).join('')

/** The notation, line by line. */
export function notationSystems(score: Score, layout: TabLayout, cursor: Cursor | null): string[] {
  const refs = readingOrder(score), sigs = meters(score), byId = new Map(score.measures.map(m => [m.id, m]))
  const k = score.keySignature, shift = clefShift(score), bass = shift > 0
  return layout.systems.map(sys => {
    let out = ''
    const top = staffTop(sys)
    const yOf = (step: number) => top + stepY(step)
    const last = sys.measures[sys.measures.length - 1]
    const end = last ? last.x + last.width : TAB.clefWidth

    for (let i = 0; i < 5; i++) out += `<line class="n-line" x1="0" x2="${end}" y1="${top + i * lineGap}" y2="${top + i * lineGap}"/>`
    out += `<line class="n-bar" x1="0" x2="0" y1="${top}" y2="${top + STAFF_H}"/>`
    out += bass
      ? `<text class="n-clef" x="16" y="${top + STAFF_H - 2}" text-anchor="middle">𝄢</text><text class="n-clef8" x="16" y="${top + STAFF_H + 10}" text-anchor="middle">8</text>`
      : `<text class="n-clef" x="16" y="${top + STAFF_H + 6}" text-anchor="middle">𝄞</text><text class="n-clef8" x="18" y="${top + STAFF_H + 25}" text-anchor="middle">8</text>`
    const steps = k > 0 ? SHARP_STEPS.slice(0, k) : FLAT_STEPS.slice(0, -k)
    steps.forEach((s, i) => {
      out += `<text class="n-acc n-keysig" x="${TAB.clefWidth - 8 + i * 8 + 6}" y="${r(yOf(bass ? s - 2 : s) + 4)}" text-anchor="middle">${k > 0 ? '♯' : '♭'}</text>`
    })

    // selection and cursor column first so they sit under the notes
    const picked = cursor && beatRange(cursor)
    if (picked) for (const bb of sys.beats) if (inRange(picked, bb)) out += `<rect class="s-sel" x="${r(bb.x - bb.width / 2)}" y="${top - 14}" width="${r(bb.width)}" height="${STAFF_H + 28}"/>`
    const sel = cursor && selectedRange(cursor)
    if (sel) for (const m of sys.measures) {
      if (m.ref >= sel.from && m.ref <= sel.to) out += `<rect class="s-sel" x="${r(m.x)}" y="${top - 14}" width="${r(m.width)}" height="${STAFF_H + 28}"/>`
    }
    if (cursor) {
      const bb = sys.beats.find(b => b.ref === cursor.ref && b.beat === cursor.beat)
      if (bb) out += `<rect class="n-cursor" x="${r(bb.x - 12)}" y="${top - 14}" width="24" height="${STAFF_H + 28}" rx="4"/>`
    }

    // where each beat's notes sit, for slurs and slides to the next beat
    const placed = new Map<BeatBox, { beat: Beat; stepOfString: Map<number, number>; up: boolean }>()
    for (const m of sys.measures) {
      const right = m.x + m.width
      out += `<line class="n-bar" x1="${right}" x2="${right}" y1="${top}" y2="${top + STAFF_H}"/>`
      out += placementMarks(m, top, top + STAFF_H, [top + 1.5 * lineGap, top + 2.5 * lineGap], m.ref === refs.length - 1)
      const ts = sigs[m.ref]!
      if (m.showTimeSig) {
        const tx = m.x + TAB.measurePad / 2 + TIME_SIG_WIDTH / 2
        out += `<text class="n-ts" x="${tx}" y="${top + 2 * lineGap - 1}" text-anchor="middle">${ts.num}</text>`
        out += `<text class="n-ts" x="${tx}" y="${top + 4 * lineGap - 1}" text-anchor="middle">${ts.den}</text>`
      }

      const measure = byId.get(refs[m.ref]!.measureId)!
      const beats = measure.voices[0]?.beats ?? []
      const boxes = sys.beats.filter(b => b.ref === m.ref)
      const sounding = (b: Beat) => !b.rest && b.notes.length > 0
      const spelled = beats.map(b => (sounding(b) ? b.notes.map(n => spell(writtenPitch(score, n.string, n.fret), k)) : []))
      const accs = measureAccidentals(spelled, k)

      const drawn: Drawn[] = boxes.map(bb => {
        const beat = beats[bb.beat]!
        const sp = spelled[bb.beat]!
        const stepOfString = new Map<number, number>()
        const deadSteps = new Set<number>()
        beat.notes.forEach((n, i) => {
          if (!sp[i]) return
          const st = staffStep(sp[i]!) + shift
          stepOfString.set(n.string, st)
          if (n.dead) deadSteps.add(st)
        })
        const geom = sounding(beat) ? beatGeometry(sp.map((s, i) => ({ spelled: s, accidental: accs[bb.beat]![i] ?? null })), beat.duration.value, bb.x, shift) : null
        return { bb, beat, geom, deadSteps, stepOfString }
      })

      // beams: a group shares one stem direction and one flat beam line
      const groups = beamGroups(beats, ts)
      const beamed = new Map<number, { up: boolean; beamY: number }>()
      for (const g of groups) {
        const ds = g.map(i => drawn.find(d => d.bb.beat === i)).filter((d): d is Drawn => !!d && !!d.geom)
        if (ds.length < 2) continue
        const up = ds.filter(d => d.geom!.stemUp).length * 2 >= ds.length
        const beamY = up
          ? Math.min(...ds.map(d => yOf(d.geom!.heads[d.geom!.heads.length - 1]!.step) - stemLen))
          : Math.max(...ds.map(d => yOf(d.geom!.heads[0]!.step) + stemLen))
        ds.forEach(d => beamed.set(d.bb.beat, { up, beamY }))
        const sx = (d: Drawn) => (up ? d.bb.x + headRx : d.bb.x - headRx)
        const y0 = up ? beamY : beamY - BEAM_H
        out += `<rect class="n-beam" x="${r(sx(ds[0]!))}" y="${r(y0)}" width="${r(sx(ds[ds.length - 1]!) - sx(ds[0]!) + 1)}" height="${BEAM_H}"/>`
        // secondary beams for 16ths and shorter
        const levels = (d: Drawn) => Math.max(0, Math.log2(d.beat.duration.value) - 3)
        const maxLevel = Math.max(...ds.map(levels))
        for (let lv = 1; lv <= maxLevel; lv++) {
          const yl = up ? y0 + lv * BEAM_GAP : y0 - lv * BEAM_GAP
          ds.forEach((d, i) => {
            if (levels(d) < lv) return
            const next = ds[i + 1], prev = ds[i - 1]
            if (next && levels(next) >= lv) out += `<rect class="n-beam2" x="${r(sx(d))}" y="${r(yl)}" width="${r(sx(next) - sx(d) + 1)}" height="${BEAM_H}"/>`
            else if (!(prev && levels(prev) >= lv)) {
              const stubX = prev ? sx(d) - 7 : sx(d)
              out += `<rect class="n-beam2" x="${r(stubX)}" y="${r(yl)}" width="8" height="${BEAM_H}"/>`
            }
          })
        }
      }

      // measure number above the staff, or above the highest head
      // the highest ink in the measure: heads, and up stems or their beams
      const tops = drawn.flatMap(d => {
        if (!d.geom) return []
        const highest = top + d.geom.heads[d.geom.heads.length - 1]!.y
        const beam = beamed.get(d.bb.beat)
        const up = beam ? beam.up : d.geom.stemUp
        const ys = [highest - headRy]
        if (up && d.beat.duration.value >= 2) ys.push(beam ? beam.beamY : highest - stemLen)
        return ys
      })
      const numY = Math.min(top - 12, ...tops.map(y => y - 6))
      let numX = m.x + 3
      let barY = numY
      const ref = refs[m.ref]!
      if (m.placementStart) {
        const sec = score.sections.find(x => x.id === ref.sectionId)
        const full = sec?.name ?? ''
        const linked = score.songOrder.filter(p => p.sectionId === ref.sectionId).length > 1
        // a short section must not write over the name of the next one
        const next = sys.measures.find(o => o.x > m.x && o.placementStart)
        const room = next ? Math.max(2, Math.floor((next.x - m.x - 6 - (linked ? 16 : 0)) / 6.6)) : Infinity
        const name = full.length > room ? `${full.slice(0, room - 1).trimEnd()}…` : full
        const labelW = name.length * 6.6 + (linked ? 16 : 0)
        // the label goes one line above the bar number, or beside it when there is no room above
        const above = numY - 12 >= 10
        const labelY = above ? numY - 12 : Math.max(numY, 10)
        if (!above) { numX = m.x + 3 + labelW + 6; barY = labelY }
        out += `<text class="s-label" x="${m.x + 3}" y="${r(labelY)}">${name === full ? '' : `<title>${escText(full)}</title>`}${escText(name)}</text>`
        if (linked) out += `<text class="s-linked" x="${r(m.x + 3 + name.length * 6.6 + 4)}" y="${r(labelY)}">⛓</text>`
      }
      out += `<text class="n-measure" x="${r(numX)}" y="${r(barY)}"${cursor ? ` data-ref="${m.ref}"` : ''}>${m.ref + 1}</text>`
      if (m.repeat > 1 && m.placementEnd) out += `<text class="s-rep-count" x="${right - 2}" y="${r(barY)}" text-anchor="end">×${m.repeat}</text>`

      // beats
      let tupletRun: Drawn[] = []
      const flushTuplets = () => {
        const n = tupletRun[0]?.beat.duration.tuplet?.n ?? 3
        for (let i = 0; i < tupletRun.length; i += n) {
          const chunk = tupletRun.slice(i, i + n)
          const cx = (chunk[0]!.bb.x + chunk[chunk.length - 1]!.bb.x) / 2
          const ends = chunk.map(d => (d.geom ? Math.min(d.geom.stemEndY + top, d.geom.heads[d.geom.heads.length - 1]!.y + top) : top))
          out += `<text class="n-tuplet" x="${r(cx)}" y="${r(Math.min(top, ...ends) - 6)}" text-anchor="middle">${n}</text>`
        }
        tupletRun = []
      }

      /** A small struck-through note before the beat, with an arc to its note. */
      const graceNote = (fret: number, string: number, x: number, to: number | undefined): string => {
        const sp = spell(writtenPitch(score, string, fret), k), st = staffStep(sp) + shift, y = yOf(st)
        let g = ''
        for (let s = -2; s >= st; s -= 2) g += `<line class="n-ledger" x1="${r(x - 5)}" x2="${r(x + 5)}" y1="${r(yOf(s))}" y2="${r(yOf(s))}"/>`
        for (let s = 10; s <= st; s += 2) g += `<line class="n-ledger" x1="${r(x - 5)}" x2="${r(x + 5)}" y1="${r(yOf(s))}" y2="${r(yOf(s))}"/>`
        const other = spelled.flat().some(o => o.letter === sp.letter && o.octave === sp.octave && o.alter !== sp.alter)
        if (sp.alter !== keyAlter(sp.letter, k) || other) g += `<text class="n-gacc" x="${r(x - 7)}" y="${r(y + 3)}" text-anchor="middle">${ACC_GLYPH[sp.alter > 0 ? 'sharp' : sp.alter < 0 ? 'flat' : 'natural']}</text>`
        const sx = x + 2.8, tip = y - 17
        g += `<ellipse class="n-head" cx="${r(x)}" cy="${r(y)}" rx="3" ry="2.3" transform="rotate(-20 ${r(x)} ${r(y)})"/><line class="n-stem" x1="${r(sx)}" x2="${r(sx)}" y1="${r(y)}" y2="${r(tip)}"/>`
        g += `<path class="n-flag" d="M${r(sx)} ${r(tip)} c 0 4 6 5 4.5 10"/><line class="n-stem" x1="${r(sx - 4)}" x2="${r(sx + 5)}" y1="${r(tip + 9)}" y2="${r(tip + 3)}"/>`
        if (to !== undefined) g += `<path class="n-slur" d="M${r(x + 1)} ${r(y + 4)} Q${r(x + 6)} ${r(Math.max(y, yOf(to)) + 9)} ${r(x + 11)} ${r(yOf(to) + 5)}"/>`
        return g
      }

      for (const d of drawn) {
        const { bb, beat, geom } = d
        if (beat.duration.tuplet) tupletRun.push(d)
        else if (tupletRun.length) flushTuplets()

        if (!geom) {
          out += restGlyph(beat, bb.x, top)
          for (let i = 0; i < beat.duration.dots; i++) out += `<circle class="n-dot" cx="${r(bb.x + 9 + i * 4)}" cy="${top + 2 * lineGap - 4}" r="1.6"/>`
          continue
        }

        const v = beat.duration.value
        const beam = beamed.get(bb.beat)
        const up = beam ? beam.up : geom.stemUp
        placed.set(bb, { beat, stepOfString: d.stepOfString, up })

        for (const s of geom.ledgerSteps) out += `<line class="n-ledger" x1="${r(bb.x - 8)}" x2="${r(bb.x + 8)}" y1="${r(yOf(s))}" y2="${r(yOf(s))}"/>`

        let accShift = 0
        for (const h of [...geom.heads].reverse()) {
          const cx = bb.x + h.xOffset
          const cy = top + h.y
          if (d.deadSteps.has(h.step)) {
            out += `<path class="n-xhead" d="M${r(cx - 4)} ${r(cy - 4)} L${r(cx + 4)} ${r(cy + 4)} M${r(cx - 4)} ${r(cy + 4)} L${r(cx + 4)} ${r(cy - 4)}"/>`
          } else {
            const cls = v <= 2 ? 'n-head-open' : 'n-head'
            out += `<ellipse class="${cls}" cx="${r(cx)}" cy="${r(cy)}" rx="${headRx}" ry="${headRy}" transform="rotate(-20 ${r(cx)} ${r(cy)})"/>`
          }
          if (h.accidental) {
            out += `<text class="n-acc" x="${r(bb.x - 11 - accShift)}" y="${r(cy + 4)}" text-anchor="middle">${ACC_GLYPH[h.accidental]}</text>`
            accShift = accShift === 0 ? 7 : 0
          }
          for (let i = 0; i < beat.duration.dots; i++) {
            const dy = h.step % 2 === 0 ? -lineGap / 2 : 0
            out += `<circle class="n-dot" cx="${r(bb.x + 9 + i * 4)}" cy="${r(cy + dy)}" r="1.6"/>`
          }
        }

        if (v >= 2) {
          const stemX = up ? bb.x + headRx : bb.x - headRx
          const from = top + (up ? geom.heads[0]!.y : geom.heads[geom.heads.length - 1]!.y)
          const highest = top + geom.heads[geom.heads.length - 1]!.y
          const lowest = top + geom.heads[0]!.y
          const to = beam ? beam.beamY : up ? highest - stemLen : lowest + stemLen
          out += `<line class="n-stem" x1="${r(stemX)}" x2="${r(stemX)}" y1="${r(from)}" y2="${r(to)}"/>`
          if (!beam && v >= 8) {
            const flags = Math.log2(v) - 2
            for (let f = 0; f < flags; f++) out += flagPath(stemX, up ? to + f * 6 : to - f * 6, up)
          }
        }

        const high = top + geom.heads[geom.heads.length - 1]!.y, low = top + geom.heads[0]!.y
        const tip = v < 2 ? null : beam ? beam.beamY : up ? high - stemLen : low + stemLen
        if (beat.tremolo) out += tip === null
          ? tremoloSlashes('n-trem', beat.tremolo, bb.x, high - 13)
          : tremoloSlashes('n-trem', beat.tremolo, up ? bb.x + headRx : bb.x - headRx, ((up ? high - headRy : low + headRy) + tip) / 2 + (beam || v < 8 ? 0 : up ? 3 : -3))
        if (beat.notes.some(n => n.trill)) out += `<text class="n-tr" x="${r(bb.x)}" y="${r(Math.min(top, high - headRy, up && tip !== null ? tip : Infinity) - 5)}" text-anchor="middle">tr</text>`
        const crowded = geom.heads.some(h => h.accidental)
        for (const n of beat.notes) if (n.grace) out += graceNote(n.grace.fret, n.string, bb.x - (crowded ? 25 : 14), d.stepOfString.get(n.string))

        // ties from the previous beat on the same string
        const idx = sys.beats.indexOf(bb)
        const prevBox = idx > 0 ? sys.beats[idx - 1] : undefined
        beat.notes.forEach(n => {
          if (!n.tieFromPrev) return
          const st = d.stepOfString.get(n.string)
          if (st === undefined) return
          const y = yOf(st) + (up ? headRy + 2 : -(headRy + 2))
          const x1 = bb.x - headRx - 1
          const x0 = prevBox ? prevBox.x + headRx + 1 : bb.x - 18
          const bend = up ? 6 : -6
          out += `<path class="n-tie" d="M${r(x0)} ${r(y)} Q${r((x0 + x1) / 2)} ${r(y + bend)} ${r(x1)} ${r(y)}"/>`
        })
      }
      if (tupletRun.length) flushTuplets()
    }

    // hammer-on / pull-off slurs and slide lines to the next note on the same string
    const sysRight = last ? last.x + last.width : end
    sys.beats.forEach((bb, i) => {
      const p = placed.get(bb)
      if (!p) return
      const nextBox = sys.beats[i + 1]
      const next = nextBox ? placed.get(nextBox) : undefined
      for (const n of p.beat.notes) {
        if (!n.hammerPull && n.slide !== 'to-next') continue
        const st = p.stepOfString.get(n.string)
        if (st === undefined) continue
        const st2 = next?.stepOfString.get(n.string)
        const y1 = yOf(st)
        const x1 = bb.x + headRx + 1
        const x2 = st2 !== undefined ? nextBox!.x - headRx - 1 : Math.min(bb.x + headRx + 16, sysRight - 1)
        const y2 = st2 !== undefined ? yOf(st2) : y1
        if (n.hammerPull) {
          // over the heads when the stem points down, under them when it points up
          const off = p.up ? headRy + 2 : -(headRy + 2)
          const curve = p.up ? 7 : -7
          const cy = (p.up ? Math.max(y1, y2) : Math.min(y1, y2)) + off + curve
          out += `<path class="n-slur" d="M${r(x1)} ${r(y1 + off)} Q${r((x1 + x2) / 2)} ${r(cy)} ${r(x2)} ${r(y2 + off)}"/>`
        }
        if (n.slide === 'to-next') {
          const fall = st2 === undefined ? 6 : 0
          out += `<line class="n-slide" x1="${r(x1 + 1)}" y1="${r(y1)}" x2="${r(x2 - 1)}" y2="${r(y2 + fall)}"/>`
        }
      }
    })
    return out
  })
}
