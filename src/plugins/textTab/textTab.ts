import { whammyLabel } from '../../core/edits'
import type { Beat, Note, Score } from '../api'

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const pitchName = (midi: number) => NAMES[((midi % 12) + 12) % 12]!

/** A bend as text: the fret it reaches (7b9), or the amount when that is not a whole fret (7b(¼)). */
function bendText(n: Note): string {
  const b = n.bend!
  const to = Number.isInteger(b.semitones) ? String(n.fret + b.semitones) : b.semitones === 0.5 ? '(¼)' : `(${b.semitones})`
  return (b.pre ? 'pb' : 'b') + to + (b.release ? `r${n.fret}` : '')
}

/** `beat`: what belongs to the whole beat. It stands before the signs that lead to the next note. */
function label(n: Note, beat: string): string {
  let base = n.dead ? 'x' : String(n.fret)
  if (!n.dead && n.harmonic) base = `<${base}>`
  if (!n.dead && (n.tieFromPrev || n.ghost)) base = `(${base})`
  return (n.slideIn ? '/' : '') + (n.grace ? `g${n.grace.fret}${n.grace.slide ? '/' : 'h'}` : '') + (n.tap ? 't' : '') + base + (n.trill ? `tr${n.trill.fret}` : '') + (n.pinch && !n.dead ? 'ph' : '') + beat + (n.hammerPull ? 'h' : '') + (n.bend && !n.dead ? bendText(n) : '')
    + (n.slide === 'to-next' ? '/' : n.slide === 'out' ? '\\' : '') + (n.vibrato ? '~' : '')
}

/** What the picking hand and the bar do; written behind the highest note of the beat. */
const beatText = (b: Beat) => (b.tremolo ? `tp${b.tremolo}` : '') + (b.whammy ? `w(${whammyLabel(b.whammy.semitones)})${b.whammy.back ? 'r' : ''}` : '')
/** Signs that not every reader knows, explained when they are used. */
function legend(score: Score): string[] {
  const beats = score.measures.flatMap(m => m.voices[0]?.beats ?? []), notes = beats.flatMap(b => b.notes)
  const used = [
    notes.some(n => n.grace) && 'g5h7 grace note', notes.some(n => n.tap) && 't12 tap', notes.some(n => n.trill) && '7tr9 trill', notes.some(n => n.pinch && !n.dead) && '7ph pinch harmonic',
    beats.some(b => b.tremolo) && 'tp16 tremolo picking', beats.some(b => b.whammy) && 'w(-1) whammy bar, r and back',
  ].filter(Boolean)
  return used.length ? [`Marks: ${used.join(', ')}`] : []
}

/** One measure as text: a column per beat ('-' + label padded with '-'), then '-|'. */
interface BarText { lines: string[]; muted: [number, number][]; width: number }

function bar(beats: Beat[], strings: number): BarText {
  const lines = Array.from({ length: strings }, () => '')
  const muted: [number, number][] = []
  for (const b of beats) {
    const labels = Array.from({ length: strings }, (_, s) => {
      const n = b.notes.find(x => x.string === s)
      return n ? label(n, n === b.notes[0] ? beatText(b) : '') : ''
    })
    const w = Math.max(1, ...labels.map(l => l.length))
    if (b.palmMute) muted.push([lines[0]!.length, lines[0]!.length + w + 1])
    labels.forEach((l, s) => (lines[s] += '-' + l.padEnd(w, '-')))
  }
  for (let s = 0; s < strings; s++) lines[s] += '-|'
  return { lines, muted, width: lines[0]!.length }
}

/** The palm-mute line over a row: 'PM' at the start of each muted run, '-' over the rest. */
function pmLine(prefix: number, bars: BarText[]): string | null {
  const total = prefix + bars.reduce((a, b) => a + b.width, 0)
  const row = Array<string>(total).fill(' ')
  let x = prefix
  let any = false
  for (const b of bars) {
    for (const [from, to] of b.muted) {
      any = true
      for (let i = x + from; i < x + to; i++) row[i] = '-'
    }
    x += b.width
  }
  if (!any) return null
  for (let i = 0; i < total; i++) if (row[i] === '-' && (i === 0 || row[i - 1] !== '-' && row[i - 1] !== 'M')) { row[i] = 'P'; if (i + 1 < total) row[i + 1] = 'M' }
  return row.join('').trimEnd()
}

/** Classic ASCII tab of the whole song, in song order. */
export function toTextTab(score: Score, opts: { width?: number } = {}): string {
  const width = opts.width ?? 80
  const strings = score.tuning.length
  const names = score.tuning.map(pitchName)
  // the highest string is written in lower case when its name is used by another string (e|…E|)
  if (names.slice(1).includes(names[0]!)) names[0] = names[0]!.toLowerCase()
  const nameW = Math.max(...names.map(n => n.length))
  const heads = names.map(n => n.padEnd(nameW) + '|')
  const prefix = nameW + 1

  const out: string[] = []
  const title = [score.meta.title.trim(), score.meta.artist.trim()].filter(Boolean).join(' — ')
  if (title) out.push(title)
  out.push(`Tuning: ${score.tuning.map(pitchName).reverse().join(' ')}`)
  if (score.capo > 0) out.push(`Capo: ${score.capo}`)
  out.push(...legend(score))

  const measures = new Map(score.measures.map(m => [m.id, m]))
  for (const p of score.songOrder) {
    const sec = score.sections.find(s => s.id === p.sectionId)
    if (!sec) continue
    out.push('', `[${sec.name}]${p.repeat > 1 ? ` x${p.repeat}` : ''}`)
    const bars = sec.measureIds.map(id => bar(measures.get(id)?.voices[0]?.beats ?? [], strings))
    // wrap at barlines so that no line passes the width (a bar wider than the width gets a row of its own)
    let row: BarText[] = []
    let rowW = prefix
    let rows = 0
    const flush = () => {
      if (!row.length) return
      if (rows++) out.push('')
      const pm = pmLine(prefix, row)
      if (pm) out.push(pm)
      for (let s = 0; s < strings; s++) out.push(heads[s] + row.map(b => b.lines[s]).join(''))
      row = []
      rowW = prefix
    }
    for (const b of bars) {
      if (row.length && rowW + b.width > width) flush()
      row.push(b)
      rowW += b.width
    }
    flush()
  }
  return out.join('\n') + '\n'
}
