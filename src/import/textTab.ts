/**
 * Reads classic text tab (e|--3--5h7--|). Text tab says which frets and in what order, but not how long
 * they last: the rhythm is guessed from the spacing inside each bar.
 */
import type { Beat, Duration, Note } from '../core/model'
import { TUNINGS } from '../core/tuning'
import { tuningFromNames } from '../plugins/tabFromImage/answer'
import { MAX_FRET } from '../core/edits'
import type { ImportedBar, ImportedSong } from './song'

type NewBeat = Omit<Beat, 'id'>
interface Row { name: string; body: string; /** where the body starts in the line */ at: number; times: number }

const LABEL = /^\s*(?:\d\s*[.)]?\s*)?([A-Ga-g][#b♯♭]?)?\s*\d?\s*(?=[|:\-‖])/
const NAMED = /^(intro|verse|chorus|pre-?chorus|bridge|solo|interlude|outro|breakdown|riff|main riff|ending|hook|refrain|fill|lead|part)\b/i
const normal = (line: string) => line.replace(/\t/g, '    ').replace(/[‐‑‒–—−─]/g, '-').replace(/[│┃¦‖]/g, '|').replace(/[’`´]/g, "'")

/** A line of a staff, or null. */
function row(line: string): Row | null {
  const m = LABEL.exec(line)
  if (!m) return null
  let at = m[0].length
  while (line[at] === '|' || line[at] === ':') at++
  let body = line.slice(at).trimEnd(), times = 1
  // after the last bar line there may be "x2" or a remark
  const end = body.lastIndexOf('|')
  if (end >= 0) {
    const after = body.slice(end + 1), x = /^\s*[([]?\s*(?:x\s*(\d{1,2})|(\d{1,2})\s*x)\b/i.exec(after)
    if (x) times = Number(x[1] ?? x[2])
    if (!/^[-\dhpbrxX/\\~()<>^=*.sStTvV]*$/.test(after) || /^\s*$/.test(after) || x) body = body.slice(0, end + 1)
  }
  // writers have many signs of their own: what counts is that it looks like a string, not which letters are in it
  if (body.length < 3 || /\s\+(\s|$)/.test(body) || /[A-Za-z]{4}/.test(body.replace(/[hpbrsxt~]+/gi, ''))) return null
  const dashes = body.replace(/[^-=]/g, '').length
  return body.includes('-') && dashes >= 2 && dashes >= body.replace(/[\s|]/g, '').length * 0.3 ? { name: m[1] ?? '', body, at, times } : null
}

interface Mark { string: number; at: number; end: number; note: Note }

/** The notes of one string in one bar. */
function marks(text: string, string: number): Mark[] {
  const out: Mark[] = []
  let i = 0, slideIn = false, open = ''
  const last = () => out[out.length - 1]
  while (i < text.length) {
    const c = text[i]!
    const digits = /^\d+/.exec(text.slice(i))?.[0]
    if (digits || c === 'x' || c === 'X') {
      // more than two digits in a row are several notes
      let len = digits ? (digits.length === 2 && Number(digits) <= MAX_FRET ? 2 : digits.length > 2 && digits.length % 2 === 0 && Number(digits.slice(0, 2)) <= MAX_FRET && Number(digits.slice(0, 2)) > 9 ? 2 : 1) : 1
      if (digits && digits.length === 1) len = 1
      const before = last(), joined = before && /^[hpbr^sS/\\tg]$/i.test(text[i - 1] ?? '') && before.end === i - 1 ? text[i - 1]!.toLowerCase() : ''
      const fret = digits ? Number(digits.slice(0, len)) : 0
      if (digits && before && (joined === 'b' || joined === '^')) { // 7b9: up to the sound of fret 9
        const up = fret - before.note.fret
        before.note.bend = { ...before.note.bend, semitones: up >= 1 && up <= 4 ? up : 2 }
        before.end = i + len
      } else if (digits && before && joined === 'r' && before.note.bend) before.end = i + len // back down
      else {
        const note: Note = { string, fret }
        if (!digits) note.dead = true
        if (open === '(') note.ghost = true
        if (open === '<' || open === '[') note.harmonic = true
        if (slideIn) note.slideIn = true
        if (before && (joined === 'h' || joined === 'p' || joined === 'g')) before.note.hammerPull = true
        if (before && (joined === '/' || joined === '\\' || joined === 's')) before.note.slide = 'to-next'
        out.push({ string, at: i, end: i + len, note })
      }
      slideIn = false
      i += len
      continue
    }
    const near = last()?.end === i ? last()! : null
    if (c === '[' && near && /^\[\d{1,2}\]/.test(text.slice(i))) { // 2[14]: fretted at 2, touched at 14
      near.note.harmonic = true
      i = near.end = text.indexOf(']', i) + 1
      continue
    }
    if (c === '(' || c === '<' || c === '[') {
      const amount = near?.note.bend && /^\((\d{1,2}|¼|½|1\/4|1\/2|full)\)/.exec(text.slice(i))
      if (amount) {
        const a = amount[1]!, to = /^\d+$/.test(a) ? Number(a) - near.note.fret : a === 'full' ? 2 : a === '¼' || a === '1/4' ? 0.5 : 1
        near.note.bend!.semitones = to > 0 && to <= 4 ? to : 2
        near.end = i + amount[0].length
        i = near.end
        continue
      }
      open = c
    } else if (c === ')' || c === '>' || c === ']') { open = ''; if (near) near.end = i + 1 }
    else if (near && (c === 'b' || c === '^')) { near.note.bend = { semitones: 2 }; near.end = i; if (!/\d|\(/.test(text[i + 1] ?? '')) near.end = i + 1 }
    else if (near && c === 'r' && near.note.bend) { near.note.bend.release = true; if (!/\d/.test(text[i + 1] ?? '')) near.end = i + 1 }
    else if (near && (c === '~' || c === 'v' || c === 'V')) { near.note.vibrato = true; near.end = i + 1 }
    else if (c === '/' || c === '\\') {
      const next = /\d/.test(text[i + 1] ?? '')
      if (near && !next) near.note.slide = 'out'
      else if (!near && next) slideIn = true
    }
    i++
  }
  // "7b9r7" leaves the r between two numbers
  return out
}

const NOTE_LENGTHS: [number, Duration][] = [
  [32, { value: 1, dots: 0 }], [24, { value: 2, dots: 1 }], [16, { value: 2, dots: 0 }], [12, { value: 4, dots: 1 }], [8, { value: 4, dots: 0 }],
  [6, { value: 8, dots: 1 }], [4, { value: 8, dots: 0 }], [3, { value: 16, dots: 1 }], [2, { value: 16, dots: 0 }], [1, { value: 32, dots: 0 }],
]
const rest = (duration: Duration): NewBeat => ({ duration: { ...duration }, rest: true, notes: [] })

/** Lengths for notes at these columns that add up to a 4/4 bar, in 32nds with an optional triplet. */
function rhythm(at: number[], width: number): { duration: Duration; rests: Duration[] }[] {
  const n = at.length, plain = (duration: Duration) => ({ duration: { ...duration }, rests: [] })
  const gaps = at.slice(1).map((x, i) => x - at[i]!), even = !gaps.length || Math.max(...gaps) - Math.min(...gaps) <= Math.max(1, Math.min(...gaps) * 0.25)
  if (even && [1, 2, 4, 8, 16, 32].includes(n) && (n > 1 || at[0]! < width / 2)) return at.map(() => plain({ value: n as Duration['value'], dots: 0 }))
  if (even && [3, 6, 12, 24].includes(n)) return at.map(() => plain({ value: (n * 2 / 3) as Duration['value'], dots: 0, tuplet: { n: 3, of: 2 } }))
  const grid = n <= 8 ? 4 : n <= 16 ? 2 : 1, slots = 32 / grid
  if (n > 32) return at.map(() => plain({ value: 32, dots: 0 }))
  const start = at[0]!, all = Math.max(1, width - start)
  const place = at.map(x => Math.round((x - start) / all * slots))
  // no two notes in one slot, and none past the end
  for (let i = 1; i < n; i++) place[i] = Math.max(place[i]!, place[i - 1]! + 1)
  for (let i = n - 1, max = slots - 1; i >= 0; i--, max--) place[i] = Math.min(place[i]!, max)
  return place.map((p, i) => {
    let left = ((place[i + 1] ?? slots) - p) * grid
    const parts: Duration[] = []
    while (left > 0) { const [len, d] = NOTE_LENGTHS.find(([l]) => l <= left)!; parts.push({ ...d }); left -= len }
    return { duration: parts[0]!, rests: parts.slice(1) }
  })
}

function readBar(texts: string[], muted: (from: number, to: number) => boolean): NewBeat[] {
  const width = Math.max(...texts.map(t => t.length))
  const all = texts.flatMap((t, s) => marks(t, s)).sort((a, b) => a.at - b.at || a.string - b.string)
  const groups: Mark[][] = []
  for (const m of all) {
    const g = groups[groups.length - 1]
    // a one-digit fret under a two-digit one may stand under either digit
    if (g && !g.some(o => o.string === m.string) && (m.at === g[0]!.at || (m.at === g[0]!.at + 1 && g.some(o => o.at === g[0]!.at && o.end - o.at >= 2 && o.note.fret > 9) && m.note.fret < 10))) g.push(m)
    else groups.push([m])
  }
  if (!groups.length) return [rest({ value: 1, dots: 0 })]
  const lengths = rhythm(groups.map(g => g[0]!.at), width)
  return groups.flatMap((g, i): NewBeat[] => {
    const notes = g.map(m => m.note).sort((a, b) => a.string - b.string)
    const pm = muted(g[0]!.at, Math.max(...g.map(m => m.end)))
    return [{ duration: lengths[i]!.duration, rest: false, notes, ...(pm ? { palmMute: true } : {}) }, ...lengths[i]!.rests.map(rest)]
  })
}

/** Cuts a staff at the columns where most strings have a bar line. */
function cutBars(rows: Row[]): { from: number; to: number }[] {
  const width = Math.max(...rows.map(r => r.body.length)), bars: { from: number; to: number }[] = []
  let from = 0
  for (let x = 0; x <= width; x++) {
    const line = x === width || rows.filter(r => r.body[x] === '|').length >= rows.length * 0.7
    if (!line) continue
    if (rows.some(r => /[-\dxX]/.test(r.body.slice(from, x)))) bars.push({ from, to: x })
    from = x + 1
  }
  return bars
}

function tuningOf(text: string): { tuning: number[]; capo?: number } | null {
  const preset = Object.keys(TUNINGS).find(n => text.toLowerCase().includes(n.toLowerCase()))
  if (preset) return { tuning: [...TUNINGS[preset]!] }
  if (/^\s*(e\s*)?standard\b/i.test(text)) return { tuning: [...TUNINGS['Standard E']!] }
  if (/half[- ]step down|\beb\b(?!.*[a-g])/i.test(text)) return { tuning: TUNINGS['Standard E']!.map(t => t - 1) }
  const names = text.match(/[A-Ga-g][#b♯♭]?(?=[\s,\-|]|$|[A-G])/g)
  if (!names || names.length < 4 || names.length > 8) return null
  const tuning = tuningFromNames([...names].reverse())
  return tuning && { tuning }
}

/** The song in a text, or null when there is no tab in it. */
export function readTextTab(source: string): ImportedSong | null {
  const lines = source.split(/\r\n|\r|\n/).map(normal), rows = lines.map(row)
  const bars: ImportedBar[] = []
  let marker: string | undefined, times = 1, strings = 0, title = '', artist = '', skipped = 0
  let tuning: number[] | null = null, capo = 0, labels: string[] | null = null
  let otherSize = 0

  for (let i = 0; i < lines.length; i++) {
    let end = i
    while (rows[end]) end++
    let count = end - i
    // a rule or a line of counts right above or below a staff
    if (strings && count === strings + 1) {
      const weight = (r: Row) => (r.name ? 4 : 0) + (r.body.includes('|') ? 2 : 0) + (/\d/.test(r.body) ? 1 : 0)
      const first = weight(rows[i]!) < weight(rows[end - 1]!)
      if (first) i++
      else end--
    }
    if (end - i >= 4) {
      // several staves may follow each other without an empty line
      count = end - i
      const each = count <= 8 ? count : [6, 7, 4, 5, 8].find(n => count % n === 0) ?? 0
      if (!each) { skipped += count; i = end - 1; continue }
      for (let s = i; s < end; s += each) {
        const staff = rows.slice(s, s + each) as Row[]
        if (strings && each !== strings) { otherSize++; continue }
        strings = each
        if (!labels && staff.every(r => r.name)) labels = staff.map(r => r.name)
        const above = lines[s - 1] ?? '', at = staff[0]!.at
        const pm = s === i && /P\.?\s?M/i.test(above) && !/[a-z]{4}/i.test(above) ? above : ''
        const cuts = cutBars(staff), round = Math.max(times, ...staff.map(r => r.times))
        cuts.forEach((c, k) => {
          const muted = (from: number, to: number) => {
            const part = pm.slice(at + c.from + from, at + c.from + to)
            return /[PM\-_.=]/.test(part)
          }
          const b: ImportedBar = { time: { num: 4, den: 4 }, beats: readBar(staff.map(r => r.body.slice(c.from, c.to).padEnd(c.to - c.from, '-')), muted) }
          if (marker && k === 0) { b.marker = marker; marker = undefined }
          if (round > 1 && k === 0) b.repeatStart = true
          if (round > 1 && k === cuts.length - 1) b.repeatEnd = Math.min(16, round)
          bars.push(b)
        })
        times = 1
      }
      i = end - 1
      continue
    }
    const line = lines[i]!.trim()
    if (!line) continue
    const t = /^\W*tun(?:ing|ed)\b\s*(?:to|:|=|-)*\s*(.+)$/i.exec(line), c = /\bcapo\D{0,12}(\d{1,2})/i.exec(line)
    if (c && Number(c[1]) <= 12) capo = Number(c[1])
    if (t) { const got = tuningOf(t[1]!); if (got) tuning ??= got.tuning }
    if (t || c) continue
    if (/P\.?\s?M/i.test(line) && !/[a-z]{4}/i.test(line)) continue // belongs to the staff below
    const h = /^\[([^\]]{1,40})\]\s*(?:x\s*(\d{1,2}))?$/i.exec(line) ?? (NAMED.test(line) && line.length <= 40 && !/[-|]{3}/.test(line) ? /^(.+?)\s*:?\s*(?:[([]?x\s*(\d{1,2})[)\]]?)?\s*:?$/i.exec(line) : null)
    if (h) { marker = h[1]!.replace(/[:\s]+$/, ''); times = Math.min(16, Number(h[2] ?? 1) || 1); continue }
    if (!title && !bars.length && line.length <= 80 && !/https?:/i.test(line)) {
      const [a, b] = line.split(/\s+[-—]\s+/, 2) as [string, string?]
      title = a
      artist = b ?? ''
      continue
    }
    skipped++
  }
  if (!bars.length) return null
  const named = labels && tuningFromNames(labels)
  const fallback = [64, 59, 55, 50, 45, 40, 35, 30].slice(0, strings)
  const bass = strings === 4 ? [43, 38, 33, 28] : strings === 5 ? [43, 38, 33, 28, 23] : null
  const used = tuning?.length === strings ? tuning : named ? (bass && labels!.join('').toUpperCase() === (strings === 4 ? 'GDAE' : 'GDAEB') ? bass : named) : bass ?? fallback
  return {
    title, artist, keySignature: 0,
    hints: ['Text tab does not say how long notes last, so the rhythm is a guess from the spacing.',
      ...(otherSize ? [`${otherSize} ${otherSize === 1 ? 'staff' : 'staves'} with another number of strings left out.`] : []),
      ...(skipped ? [`${skipped} ${skipped === 1 ? 'line' : 'lines'} of other text left out.`] : [])],
    tracks: [{ name: 'Text tab', tuning: used, capo, drums: false, bars, leftOut: new Set() }],
  }
}
