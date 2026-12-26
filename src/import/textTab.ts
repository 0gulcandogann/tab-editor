/**
 * Reads classic text tab (e|--3--5h7--|). Text tab says which frets and in what order, but not how long
 * they last: the rhythm is guessed from the spacing inside each bar.
 */
import type { Beat, Duration, Note, TimeSig, Tremolo, Whammy } from '../core/model'
import { TUNINGS } from '../core/tuning'
import { tuningFromNames } from '../plugins/tabFromImage/answer'
import { MAX_FRET, okWhammy } from '../core/edits'
import type { ImportedBar, ImportedSong } from './song'

type NewBeat = Omit<Beat, 'id'>
interface Row { name: string; body: string; /** where the body starts in the line */ at: number; times: number }

const LABEL = /^(?:\d[.)] ?)?([A-Ga-g][#b♯♭]?)? {0,3}\d? {0,3}(?=[|:-])/
const NAMED = /^(intro|verse|chorus|pre-?chorus|bridge|solo|interlude|outro|breakdown|riff|main riff|ending|hook|refrain|fill|lead|part)\b/i
/** No line of tab is this long; one that is would only cost time. */
const LONGEST = 3000
const normal = (line: string) => line.slice(0, LONGEST).replace(/\t/g, '    ').replace(/[‐‑‒–—−─]/g, '-').replace(/[│┃¦‖]/g, '|').replace(/[’`´]/g, "'").trimEnd()

/** A line of a staff, or null. `sure`: its neighbours are strings, so it only has to look like one from afar. */
function row(line: string, sure = false): Row | null {
  const text = line.trimStart(), indent = line.length - text.length, m = LABEL.exec(text)
  if (!m) return null
  let at = m[0].length
  while (text[at] === '|' || text[at] === ':') at++
  let body = text.slice(at), times = 1
  // after the last bar line there may be "x2" or a remark
  const end = body.lastIndexOf('|')
  if (end >= 0) {
    const after = body.slice(end + 1).trim(), x = /^[([]?(?:x ?(\d{1,2})|(\d{1,2}) ?x)\b/i.exec(after)
    if (x) times = Number(x[1] ?? x[2])
    if (x || !after || !/^[-\dhpbrxX/\\~()<>^=*.sStTvV]*$/.test(after)) body = body.slice(0, end + 1)
  }
  if (body.length < 3 || /\s\+(\s|$)/.test(body)) return null
  const dashes = body.replace(/[^-=]/g, '').length, all = body.replace(/[\s|]/g, '').length
  // writers have many signs of their own: what counts is that it looks like a string, not which letters are in it
  const words = /[A-Za-z]{4}/.test(body.replace(/full/gi, '').replace(/[hpbrsxt~]+/gi, ''))
  const is = sure ? (dashes >= 1 && (!!m[1] || body.includes('|'))) || (!!m[1] && /^\d[^\s]*\|$/.test(body)) : !words && body.includes('-') && dashes >= 2 && dashes >= all * 0.3
  return is ? { name: m[1] ?? '', body, at: indent + at, times } : null
}

/** The lines of each staff. A line that alone would not pass counts when it stands among strings. */
function findStaves(lines: string[]): { rows: Row[]; from: number; to: number }[] {
  const rows = lines.map(l => row(l))
  lines.forEach((l, i) => {
    if (rows[i]) return
    const got = rows[i - 1] || rows[i + 1] ? row(l, true) : null
    // at the edge of a staff only a line with a string's name is taken
    if (got && ((rows[i - 1] && rows[i + 1]) || got.name)) rows[i] = got
  })
  const groups: { rows: Row[]; from: number; to: number }[] = []
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i]) continue
    let to = i
    while (rows[to + 1]) to++
    groups.push({ rows: rows.slice(i, to + 1) as Row[], from: i, to })
    i = to
  }
  // a rule, a title's underline or a line of counts next to a staff is not a string of it
  for (const g of groups) {
    const named = g.rows.filter(r => r.name).length, lined = g.rows.filter(r => r.body.includes('|')).length
    const odd = (r: Row) => (named >= 3 && !r.name) || (lined >= 3 && !r.body.includes('|'))
    while (g.rows.length > 3 && odd(g.rows[0]!)) { g.rows.shift(); g.from++ }
    while (g.rows.length > 3 && odd(g.rows[g.rows.length - 1]!)) { g.rows.pop(); g.to-- }
  }
  // a remark between two strings does not end a staff
  for (let k = 0; k + 1 < groups.length;) {
    const a = groups[k]!, b = groups[k + 1]!, both = a.rows.length + b.rows.length
    if (b.from === a.to + 2 && lines[a.to + 1]!.trim() && (both === 6 || both === 7) && a.rows.length < 6 && b.rows.length < 6) {
      a.rows.push(...b.rows)
      a.to = b.to
      groups.splice(k + 1, 1)
    } else k++
  }
  return groups.filter(g => g.rows.length >= 4)
}

interface Mark { string: number; at: number; end: number; note: Note; tremolo?: Tremolo; whammy?: Whammy }
const PARTS: Record<string, number> = { '': 0, '¼': 0.25, '½': 0.5, '¾': 0.75 }

/** The notes of one string in one bar. */
function marks(text: string, string: number): Mark[] {
  const out: Mark[] = []
  let i = 0, slideIn = false, open = '', tap = false, grace: Note['grace']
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
      {
        const note: Note = { string, fret }
        if (!digits) note.dead = true
        if (open === '(') note.ghost = true
        if (open === '<' || open === '[') note.harmonic = true
        if (tap || joined === 't') note.tap = true
        if (grace) note.grace = grace
        if (slideIn) note.slideIn = true
        if (before && (joined === 'h' || joined === 'p' || joined === 'g')) before.note.hammerPull = true
        if (before && (joined === '/' || joined === '\\' || joined === 's')) before.note.slide = 'to-next'
        out.push({ string, at: i, end: i + len, note })
      }
      slideIn = tap = false
      grace = undefined
      i += len
      continue
    }
    const near = last()?.end === i ? last()! : null
    const ahead = text.slice(i, i + 12)
    if (!near && c === 'g') { // g5h7 or g5/7: a grace note
      const g = /^g(\d{1,2})([h/])(?=\d|x|t\d|[(<[]\d)/i.exec(ahead)
      if (g && Number(g[1]) <= MAX_FRET) { grace = { fret: Number(g[1]), ...(g[2] === '/' ? { slide: true } : {}) }; i += g[0].length; continue }
    }
    if (!near && (c === 't' || c === 'T') && /^t[\d[<(]/i.test(ahead)) { tap = true; i++; continue }
    if (near && /^ph(?!\d)/i.test(ahead)) { near.note.pinch = true; delete near.note.harmonic; i = near.end = i + 2; continue }
    if (near && /^[hp/]-(?:[\dx(<[]|[gt]\d)/i.test(ahead)) { // 7h-9, as our own export writes it: on to the next note
      if (c === '/') near.note.slide = 'to-next'
      else near.note.hammerPull = true
      i = near.end = i + 1
      continue
    }
    if (near) {
      const trill = /^tr\(?(\d{1,2})\)?/i.exec(ahead), picked = /^tp(8|16|32)/i.exec(ahead), bar = /^w\(([+-])(\d{0,2})([¼½¾]?)\)(r?)/i.exec(ahead)
      const end = (trill ?? picked ?? bar)?.[0].length
      if (trill && Number(trill[1]) <= MAX_FRET) near.note.trill = { fret: Number(trill[1]) }
      if (picked) near.tremolo = Number(picked[1]) as Tremolo
      if (bar) { const w: Whammy = { semitones: 2 * (Number(bar[2]) + PARTS[bar[3]!]!) * (bar[1] === '-' ? -1 : 1), ...(bar[4] ? { back: true } : {}) }; if (okWhammy(w)) near.whammy = w }
      if (end) { i = near.end = i + end; continue }
    }
    if (c === '[' && near && /^\[\d{1,2}\]/.test(text.slice(i))) { // 2[14]: fretted at 2, touched at 14
      near.note.harmonic = true
      i = near.end = text.indexOf(']', i) + 1
      continue
    }
    if (c === '(' || c === '<' || c === '[') {
      open = c
    } else if (c === ')' || c === '>' || c === ']') { open = ''; if (near) near.end = i + 1 }
    else if (near && (c === 'b' || c === '^')) {
      // how far: 7b9, 7b(9), 7b(½), 7b1/2, 7bfull; without a word it is a full bend
      const amount = /^\(?(1 ?1\/2|1\/4|1\/2|3\/4|¼|½|¾|full|\d{1,2})\)?/i.exec(text.slice(i + 1)), a = amount?.[1]!.toLowerCase() ?? ''
      const named: Record<string, number> = { '1/4': 0.5, '¼': 0.5, '1/2': 1, '½': 1, '3/4': 1.5, '¾': 1.5, full: 2, '11/2': 3, '1 1/2': 3 }
      const up = named[a] ?? (a ? Number(a) - near.note.fret : 2)
      near.note.bend = { semitones: up > 0 && up <= 4 ? up : 2 }
      i = near.end = i + 1 + (amount?.[0].length ?? 0)
      continue
    }
    else if (near && c === 'r' && near.note.bend) { // and back down, 7b9r7
      near.note.bend.release = true
      i = near.end = i + 1 + (/^\(?\d{1,2}\)?/.exec(text.slice(i + 1))?.[0].length ?? 0)
      continue
    }
    else if (near && (c === '~' || c === 'v' || c === 'V')) { near.note.vibrato = true; near.end = i + 1 }
    else if (c === '/' || c === '\\') {
      const next = /^(?:\d|[gt]\d|[(<[]\d)/i.test(text.slice(i + 1))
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

/** Lengths for notes at these columns that fill a bar of `total` 32nds. */
function rhythm(at: number[], width: number, total: number): { duration: Duration; rests: Duration[] }[] {
  const n = at.length, plain = (duration: Duration) => ({ duration: { ...duration }, rests: [] })
  const gaps = at.slice(1).map((x, i) => x - at[i]!), even = !gaps.length || Math.max(...gaps) - Math.min(...gaps) <= Math.max(1, Math.min(...gaps) * 0.25)
  const exact = (len: number) => NOTE_LENGTHS.find(([l]) => l === len)?.[1]
  if (even && (n > 1 || at[0]! < width / 2)) {
    const one = exact(total / n), three = exact(total / n * 1.5)
    if (one) return at.map(() => plain(one))
    if (three && !three.dots && n % 3 === 0) return at.map(() => plain({ ...three, tuplet: { n: 3, of: 2 } }))
  }
  if (n > total) return at.map(() => plain({ value: 32, dots: 0 }))
  const grid = [4, 2, 1].find(g => total % g === 0 && n <= total / g)!, slots = total / grid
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

function readBar(texts: string[], time: TimeSig, muted: (from: number, to: number) => boolean): NewBeat[] {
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
  const lengths = rhythm(groups.map(g => g[0]!.at), width, 32 * time.num / time.den)
  return groups.flatMap((g, i): NewBeat[] => {
    const notes = g.map(m => m.note).sort((a, b) => a.string - b.string)
    const pm = muted(g[0]!.at, Math.max(...g.map(m => m.end)))
    const tremolo = g.find(m => m.tremolo)?.tremolo, whammy = g.find(m => m.whammy)?.whammy
    return [{ duration: lengths[i]!.duration, rest: false, notes, ...(pm ? { palmMute: true } : {}), ...(tremolo ? { tremolo } : {}), ...(whammy ? { whammy } : {}) }, ...lengths[i]!.rests.map(rest)]
  })
}

/** A line that marks palm mutes over a staff. */
const isMute = (line: string) => line.length < LONGEST && /\bP\.? ?M/i.test(line) && !/[a-z]{4}/i.test(line)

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

const STANDARD = TUNINGS['Standard E']!, PITCH: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }
/** How many semitones below E a note name is. */
const belowE = (name: string) => (4 - PITCH[name[0]!.toLowerCase()]! - (/[#♯]/.test(name[1] ?? '') ? 1 : name[1] ? -1 : 0) + 12) % 12

const bassOf = (strings: number) => (strings === 4 ? [43, 38, 33, 28] : strings === 5 ? [43, 38, 33, 28, 23] : undefined)
/** Names (high → low) as a tuning. Four or five strings a fourth apart, the lowest maybe dropped, are a bass; others are the high strings of something else. */
function named(names: string[]): number[] | null {
  const plain = tuningFromNames(names), gaps = plain?.slice(1).map((t, i) => (plain[i]! - t + 120) % 12) ?? []
  const bass = gaps.every((g, i) => g === 5 || (g === 7 && i === gaps.length - 1))
  return bass ? tuningFromNames(names, bassOf(names.length)) : plain
}

function tuningOf(text: string): number[] | null {
  // the strings themselves, in brackets or alone, say more than any name
  const inside = /\(([^)]*)\)/.exec(text)?.[1]
  for (const part of inside === undefined ? [text] : [inside, text.replace(/\([^)]*\)/, ' ')]) {
    // more may follow: "E A D G B E   key: D major"
    const tight = /^(?:[A-Ga-g][#b♯♭]? ?){4,8}(?![A-Za-z#])/.exec(part.replace(/[\s,\-|/]+/g, ' ').trim())?.[0].trim()
    if (tight) {
      const names = tight.match(/[A-Ga-g](?:[#♯♭]|b(?![#b♯♭]))?/g)!, tuning = named([...names].reverse())
      if (tuning) return tuning
    }
  }
  const drop = /\bdrop(?:ped)?[ -]?([a-g][#b♯♭]?)(?![a-z])/i.exec(text)
  if (drop) { const n = (belowE(drop[1]!) - 2 + 12) % 12; return [...STANDARD.slice(0, 5).map(t => t - n), 38 - n] }
  const down = /(half|whole|full|one|two|1\/2|\d)(?:[ -]a)?[ -](?:steps?|tones?)[ -](?:down|lower)/i.exec(text)
  if (down) { const w = down[1]!.toLowerCase(), n = w === 'half' || w === '1/2' ? 1 : w === 'two' ? 4 : /^\d$/.test(w) ? 2 * Number(w) : 2; return STANDARD.map(t => t - Math.min(12, n)) }
  const of = /\b([a-g][#b♯♭]?) ?standard\b/i.exec(text) ?? /\bstandard ([a-g][#b♯♭]?)(?![a-z])/i.exec(text)
  if (of) return STANDARD.map(t => t - belowE(of[1]!))
  if (/\bstandard\b|\bnormal\b/i.test(text)) return [...STANDARD]
  return /^[^a-z]*[eE][b♭](?![a-z])/i.test(text) ? STANDARD.map(t => t - 1) : null
}

/** The song in a text, or null when there is no tab in it. */
export function readTextTab(source: string): ImportedSong | null {
  const lines = source.split(/\r\n|\r|\n/).map(normal), staves = findStaves(lines)
  // the song has as many strings as most of its staves; several may stand under each other without a gap
  const votes = new Map<number, number>()
  for (const g of staves) { const n = g.rows.length <= 8 ? g.rows.length : g.rows.length % 6 ? g.rows.length % 4 ? 0 : 4 : 6; if (n) votes.set(n, (votes.get(n) ?? 0) + g.rows.length / n) }
  const strings = [...votes].sort((a, b) => b[1] - a[1] || Number(b[0] === 6) - Number(a[0] === 6))[0]?.[0] ?? 0
  if (!strings) return null
  const bars: ImportedBar[] = []
  let marker: string | undefined, times = 1, title = '', artist = '', skipped = 0, otherSize = 0, unclear = false
  let time: TimeSig = { num: 4, den: 4 }
  let tuning: number[] | null = null, capo = 0, labels: string[] | null = null

  for (let i = 0; i < lines.length; i++) {
    const group = staves.find(g => g.from === i)
    if (group) {
      i = group.to
      if (group.rows.length % strings) { otherSize++; continue }
      for (let s = 0; s < group.rows.length; s += strings) {
        const staff = group.rows.slice(s, s + strings)
        if (!labels && staff.every(r => r.name)) labels = staff.map(r => r.name)
        const above = lines[group.from - 1] ?? '', at = staff[0]!.at
        const pm = !s && isMute(above) ? above : ''
        const cuts = cutBars(staff), round = Math.max(times, ...staff.map(r => r.times))
        cuts.forEach((c, k) => {
          const muted = (from: number, to: number) => /[PM\-_.=|]/i.test(pm.slice(at + c.from + from, at + c.from + to))
          const b: ImportedBar = { time: { ...time }, beats: readBar(staff.map(r => r.body.slice(c.from, c.to).padEnd(c.to - c.from, '-')), time, muted) }
          if (marker && k === 0) { b.marker = marker; marker = undefined }
          if (round > 1 && k === 0) b.repeatStart = true
          if (round > 1 && k === cuts.length - 1) b.repeatEnd = Math.min(16, round)
          bars.push(b)
        })
        times = 1
      }
      continue
    }
    const line = lines[i]!.trim()
    if (!line) continue
    const t = line.length < 200 ? /^\W{0,5}(?:guitar )?tun(?:ing|ed)\b[ :=-]*(?:to\b[ :]*)?(.+)$/i.exec(line) : null, c = /\bcapo\D{0,12}(\d{1,2})/i.exec(line)
    const m = line.length < 200 ? /\btime(?: signature)? ?[:=] ?(\d{1,2})\/(\d{1,2})\b/i.exec(line) : null, num = Number(m?.[1]), den = Number(m?.[2])
    if (m && num >= 1 && num <= 16 && [2, 4, 8, 16].includes(den)) time = { num, den }
    if (c && Number(c[1]) <= 12) capo = Number(c[1])
    if (t) { const got = tuningOf(t[1]!); if (got) tuning ??= got; else if (!tuning) unclear = true }
    if (t || c || m || /^Marks: /.test(line)) continue
    if (isMute(line)) continue // belongs to the staff below
    const h = /^\[([^\]]{1,40})\]\s*(?:[([]?x\s*(\d{1,2})[)\]]?)?$/i.exec(line) ?? (NAMED.test(line) && line.length <= 40 && !/[-|]{3}/.test(line) ? /^(.+?)\s*:?\s*(?:[([]?x\s*(\d{1,2})[)\]]?)?\s*:?$/i.exec(line) : null)
    if (h) { marker = h[1]!.replace(/[:\s]+$/, ''); times = Math.min(16, Number(h[2] ?? 1) || 1); continue }
    if (!title && !bars.length && line.length <= 80 && !/https?:|-{2}|[_=]{3}/i.test(line)) {
      const [a, b] = line.split(/\s+[-—]\s+/, 2) as [string, string?]
      title = a
      artist = b ?? ''
      continue
    }
    skipped++
  }
  if (!bars.length) return null
  const bass = bassOf(strings), fromLabels = labels && named(labels)
  const fallback = [64, 59, 55, 50, 45, 40, 35, 30].slice(0, strings)
  const used = tuning?.length === strings ? tuning : fromLabels ?? bass ?? fallback
  return {
    title, artist, keySignature: 0,
    hints: ['Text tab does not say how long notes last, so the rhythm is a guess from the spacing.',
      ...(unclear && !tuning ? ['The tuning line was not understood: check the tuning.'] : []),
      ...(otherSize ? [`${otherSize} ${otherSize === 1 ? 'staff' : 'staves'} with another number of strings left out.`] : []),
      ...(skipped ? [`${skipped} ${skipped === 1 ? 'line' : 'lines'} of other text left out.`] : [])],
    tracks: [{ name: 'Text tab', tuning: used, capo, drums: false, bars, leftOut: new Set() }],
  }
}
