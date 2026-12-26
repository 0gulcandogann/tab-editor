/** Reads the XML inside .gp (Guitar Pro 7 and 8) and .gpx (Guitar Pro 6) files. */
import { MAX_FRET } from '../core/edits'
import type { Beat, Duration, Note, TimeSig, Tremolo } from '../core/model'
import { ImportError, MAX_BARS, MAX_BEATS, TOO_MANY, whammyMove, type ImportedBar, type ImportedSong, type ImportedTrack } from './song'

const VALUES: Record<string, Duration['value']> = { Whole: 1, Half: 2, Quarter: 4, Eighth: 8, '16th': 16, '32nd': 32, '64th': 64 }

const kids = (e: Element | null | undefined, tag: string) => (e ? [...e.children].filter(c => c.tagName === tag) : [])
const kid = (e: Element | null | undefined, ...path: string[]): Element | null => path.reduce<Element | null>((at, tag) => kids(at, tag)[0] ?? null, e ?? null)
const text = (e: Element | null | undefined) => e?.textContent?.trim() ?? ''
const list = (e: Element | null | undefined) => text(e).split(/\s+/).filter(Boolean)
const prop = (e: Element | null | undefined, name: string) => kids(kid(e, 'Properties'), 'Property').find(p => p.getAttribute('name') === name) ?? null
const number = (e: Element | null | undefined) => { const n = Number(text(e)); return Number.isFinite(n) ? n : 0 }
const on = (e: Element | null | undefined, name: string) => { const p = prop(e, name); return !!p && (!kid(p, 'Enable') || text(kid(p, 'Enable')) !== 'false') }
const byId = (root: Element, group: string, tag: string) => new Map(kids(kid(root, group), tag).map(e => [e.getAttribute('id') ?? '', e]))

function meter(s: string): TimeSig {
  const m = /^(\d+)\/(\d+)$/.exec(s), num = Number(m?.[1]), den = Number(m?.[2])
  return m && num >= 1 && num <= 32 && [1, 2, 4, 8, 16, 32].includes(den) ? { num, den } : { num: 4, den: 4 }
}

function rhythm(e: Element | undefined, left: Set<string>): Duration {
  const name = text(kid(e, 'NoteValue'))
  if (name && !VALUES[name]) left.add(name.endsWith('th') ? 'notes shorter than 64ths' : 'notes longer than a bar')
  const d: Duration = { value: VALUES[name] ?? (name.endsWith('th') ? 64 : name ? 1 : 4), dots: Math.min(2, Number(kid(e, 'AugmentationDot')?.getAttribute('count') ?? 0)) as Duration['dots'] }
  const t = kid(e, 'PrimaryTuplet')
  if (t) {
    const n = Number(t.getAttribute('num') ?? text(kid(t, 'Num'))), of = Number(t.getAttribute('den') ?? text(kid(t, 'Den')))
    if (n >= 2 && n <= 16 && of >= 1 && of <= 16 && n !== of) d.tuplet = { n, of }
  }
  if (kid(e, 'SecondaryTuplet')) left.add('tuplets inside tuplets')
  return d
}

const TREMOLO: Record<string, Tremolo> = { '1/2': 8, '1/4': 16, '1/8': 32 }

/** `open`: how the open strings sound, high → low. */
function readNote(e: Element, open: number[], left: Set<string>): Note | null {
  const strings = open.length
  const string = prop(e, 'String'), fret = prop(e, 'Fret')
  if (!string || !fret) return null
  const s = strings - 1 - number(kid(string, 'String')), f = number(kid(fret, 'Fret'))
  if (s < 0 || s >= strings || f < 0) return null
  if (f > MAX_FRET) { left.add(`notes above fret ${MAX_FRET}`); return null }
  const n: Note = { string: s, fret: f }
  if (kid(e, 'Tie')?.getAttribute('destination') === 'true') n.tieFromPrev = true
  if (on(e, 'HopoOrigin')) n.hammerPull = true
  const slide = number(kid(prop(e, 'Slide'), 'Flags'))
  if (slide & 3) n.slide = 'to-next'
  else if (slide & 12) n.slide = 'out'
  if (slide & 48) n.slideIn = true
  if (slide & 192) left.add('pick slides')
  if (on(e, 'Bended')) {
    const at = (name: string) => number(kid(prop(e, name), 'Float')) / 50
    const from = at('BendOriginValue'), mid = at('BendMiddleValue'), to = at('BendDestinationValue'), most = Math.max(from, mid, to)
    if (most > 0) {
      if (most > 4) left.add('bends over two tones')
      n.bend = { semitones: Math.min(4, Math.max(0.5, Math.round(most * 2) / 2)) }
      if (to < most) n.bend.release = true
      if (from > 0) n.bend.pre = true
    }
  }
  if (kid(e, 'Vibrato')) n.vibrato = true
  if (on(e, 'Muted')) n.dead = true
  if (text(kid(e, 'AntiAccent')) === 'Normal') n.ghost = true
  if (kid(e, 'LetRing')) n.letRing = true
  const h = text(kid(prop(e, 'HarmonicType'), 'HType'))
  if (/^(pinch|semi)$/i.test(h)) n.pinch = true
  else if (on(e, 'Harmonic') || (h && h !== 'NoHarmonic')) n.harmonic = true
  if (kid(e, 'Trill')) {
    // the other note, by its sound
    const fret = number(kid(e, 'Trill')) - open[s]!
    if (fret >= 0 && fret <= MAX_FRET) n.trill = { fret }
    else left.add('trills')
  }
  if (on(e, 'Tapped')) n.tap = true
  return n
}

export function readGpif(xml: string): ImportedSong {
  const doc = new DOMParser().parseFromString(xml.replace(/^[^<]+/, ''), 'application/xml'), root = doc.documentElement
  if (!root || root.tagName !== 'GPIF' || doc.getElementsByTagName('parsererror').length) throw new ImportError('The song in this Guitar Pro file cannot be read.')
  const masters = kids(kid(root, 'MasterBars'), 'MasterBar')
  if (!masters.length) throw new ImportError('There are no bars in it.')
  if (masters.length > MAX_BARS) throw new ImportError(`It has ${masters.length} bars; at most ${MAX_BARS} can be opened.`)
  const bars = byId(root, 'Bars', 'Bar'), voices = byId(root, 'Voices', 'Voice'), beats = byId(root, 'Beats', 'Beat'), notes = byId(root, 'Notes', 'Note'), rhythms = byId(root, 'Rhythms', 'Rhythm')
  const all = byId(root, 'Tracks', 'Track'), order = list(kid(root, 'MasterTrack', 'Tracks')).map(id => all.get(id)).filter(t => t !== undefined)

  // the bars of a master bar are listed staff by staff; a piano has two staves
  let column = 0, total = 0
  const tracks = (order.length ? order : [...all.values()]).flatMap(t => {
    const staves = kids(kid(t, 'Staves'), 'Staff')
    return (staves.length ? staves : [t]).map((staff, i): ImportedTrack => {
      const tuning = prop(staff, 'Tuning') ?? prop(t, 'Tuning'), pitches = list(kid(tuning, 'Pitches')).map(Number)
      const drums = text(kid(t, 'InstrumentSet', 'Type')).toLowerCase() === 'drumkit' || kid(t, 'GeneralMidi')?.getAttribute('table') === 'Percussion' || pitches.length < 1 || pitches.length > 10 || pitches.some(p => !Number.isInteger(p) || p < 0 || p > 127)
      const left = new Set<string>(), at = column++
      const capo = Math.min(24, Math.max(0, number(kid(prop(staff, 'CapoFret') ?? prop(t, 'CapoFret'), 'Fret')))), open = [...pitches].reverse().map(p => p + capo)
      /** bars that are named again are not read again */
      const known = new Map<string | undefined, ImportedBar['beats']>()
      const read = (id: string | undefined): ImportedBar['beats'] => {
        const got = known.get(id) ?? readBar(id)
        known.set(id, got)
        return got
      }
      const readBar = (id: string | undefined): ImportedBar['beats'] => {
        const bar = bars.get(id ?? ''), ids = list(kid(bar, 'Voices'))
        if (ids.slice(1).some(v => v !== '-1' && list(kid(voices.get(v), 'Beats')).some(b => kid(beats.get(b), 'Notes')))) left.add('a second voice')
        const own = list(kid(voices.get(ids[0] ?? ''), 'Beats'))
        if (total + own.length > MAX_BEATS) throw new ImportError(TOO_MANY)
        /** the grace notes that wait for their beat */
        let before: Note[] = []
        const read = own.flatMap((b): Omit<Beat, 'id'>[] => {
          const beat = beats.get(b)
          if (!beat) return []
          const all = list(kid(beat, 'Notes')).slice(0, 20).map(n => notes.get(n)).filter(n => n !== undefined), used = new Set<number>()
          const got = all.map(n => readNote(n, open, left)).filter((n): n is Note => n !== null && !used.has(n.string) && !!used.add(n.string)).sort((x, y) => x.string - y.string)
          if (kid(beat, 'GraceNotes')) {
            if (before.length) left.add('several grace notes in a row')
            before = got
            return []
          }
          // a grace note belongs to the note after it on its string
          for (const g of before) {
            const n = got.find(o => o.string === g.string)
            if (n) n.grace = { fret: g.fret, ...(g.slide === 'to-next' ? { slide: true } : {}) }
            else left.add('grace notes on another string')
          }
          before = []
          const palmMute = all.some(n => on(n, 'PalmMuted')), picked = kid(beat, 'Tremolo') && got.length ? TREMOLO[text(kid(beat, 'Tremolo'))] ?? 16 : undefined
          const w = kid(beat, 'Whammy'), spots = ['origin', 'middle', 'destination'] as const
          const points = w ? spots.map(p => Number(w.getAttribute(`${p}Value`)) || 0) : on(beat, 'WhammyBar') ? spots.map(p => number(kid(prop(beat, `WhammyBar${p[0]!.toUpperCase()}${p.slice(1)}Value`), 'Float'))) : []
          const whammy = got.length && points.length ? whammyMove(points.map(p => p / 50)) : undefined
          return [{ duration: rhythm(rhythms.get(kid(beat, 'Rhythm')?.getAttribute('ref') ?? ''), left), rest: !got.length, notes: got, ...(palmMute && got.length ? { palmMute: true } : {}), ...(picked ? { tremolo: picked } : {}), ...(whammy ? { whammy } : {}) }]
        })
        if (before.length) left.add('grace notes at the end of a bar')
        return read
      }
      const out: ImportedBar[] = []
      if (!drums) masters.forEach((m, i) => {
        const id = list(kid(m, 'Bars'))[at], simile = text(kid(bars.get(id ?? ''), 'SimileMark'))
        const back = simile === 'Simple' ? 1 : /OfDouble$/.test(simile) ? 2 : 0
        const b: ImportedBar = { time: meter(text(kid(m, 'Time'))), beats: back && out[i - back] ? out[i - back]!.beats.map(x => ({ ...x, notes: x.notes.map(n => ({ ...n })) })) : read(id) }
        const marker = [text(kid(m, 'Section', 'Letter')), text(kid(m, 'Section', 'Text'))].filter(Boolean).join(' ')
        if (marker) b.marker = marker.slice(0, 60)
        const repeat = kid(m, 'Repeat')
        if (repeat?.getAttribute('start') === 'true') b.repeatStart = true
        if (repeat?.getAttribute('end') === 'true') b.repeatEnd = Math.max(2, Number(repeat.getAttribute('count')) || 2)
        const endings = list(kid(m, 'AlternateEndings')).map(Number).filter(n => n > 0)
        if (endings.length) b.endings = endings
        if ((total += b.beats.length) > MAX_BEATS) throw new ImportError(TOO_MANY)
        out.push(b)
      })
      return { name: (text(kid(t, 'Name')) || 'Track') + (staves.length > 1 ? ` (staff ${i + 1})` : ''), tuning: [...pitches].reverse(), capo, drums, bars: out, leftOut: left }
    })
  })
  const key = number(kid(masters[0], 'Key', 'AccidentalCount'))
  return { title: text(kid(root, 'Score', 'Title')), artist: text(kid(root, 'Score', 'Artist')), keySignature: Math.abs(key) <= 7 ? key : 0, tracks, hints: [] }
}
