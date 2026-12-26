/**
 * The beats of a bar as one line of text, e.g. "8:5/7 8:4/5h 4.:3/7b(full)r". Writing the answer
 * takes the AI most of its time, and this is a tenth of the same beats in JSON.
 */
import type { TabAnswer } from './answer'

type Beats = TabAnswer['bars'][number]['beats']
type Note = Beats[number]['notes'][number]

export const BEATS_SCHEMA: object = { type: 'string', description: 'the beats of the bar as one line of text, written as described' }

/** Tells the AI how to write it. */
export const HOW_TO_WRITE = [
  'Write the beats of a bar as one line of text, with one space between beats. A beat is LENGTH:NOTES.',
  'LENGTH is 1, 2, 4, 8, 16 or 32 (4 = quarter note), then, in this order, . when dotted, t when in a triplet, m when palm muted, p and a number when tremolo picked (p8, p16 or p32), for example 8 or 4. or 8m or 2p32.',
  'NOTES is r for a rest, or string/fret, with + between notes played together, for example 3/12 or 6/0+5/2+4/2. A dead note has x for its fret.',
  'Marks follow the fret directly: h hammer to the next note, p pull to the next note, s slide to the next note, i slide in, o slide out, v vibrato, g ghost, l let ring, n natural harmonic, H pinch harmonic, T tapped, t tied from the note before, a(5) a small grace note on fret 5 just before it, as(5) the same with a slide, k(9) a trill with fret 9. A bend is b(1/4), b(1/2), b(full), b(3/2) or b(2); add r right after the bracket when it is released, and write B instead of b when the string is bent before it is played.',
  'Example: 8:5/7 8:4/5h 8:4/7 4.:3/7b(full)rv 8m:6/0+5/2 4:r',
]

const DURATION: Record<string, Beats[number]['duration']> = { 1: '1/1', 2: '1/2', 4: '1/4', 8: '1/8', 16: '1/16', 32: '1/32' }
const MARK: Record<string, Note['techniques'][number]> = {
  h: 'hammer', p: 'pull', s: 'slide', i: 'slideIn', o: 'slideOut', v: 'vibrato', g: 'ghost', l: 'letRing', n: 'harmonic', t: 'tie', H: 'pinch', T: 'tap',
}

/** The beats, or null when the text is not a bar: a half-understood bar would look right and be wrong. */
export function parseBeats(text: string): Beats | null {
  const words = text.replace(/[|,;]/g, ' ').replace(/1 1\/2/g, '3/2').trim().split(/\s+/).filter(Boolean)
  const beats = words.map(beat)
  return beats.length && beats.every(b => b !== null) ? beats : null
}

function beat(word: string): Beats[number] | null {
  const m = /^(32|16|8|4|2|1)((?:([.tm])(?!.*\3.*:))*)(?:p(8|16|32))?((?:([.tm])(?!.*\6.*:))*):(.+)$/.exec(word)
  if (!m) return null
  const rest = /^r$/i.test(m[7]!), is = (mark: string) => (m[2]! + m[5]!).includes(mark)
  const notes = rest ? [] : m[7]!.split('+').map(note)
  if (!notes.every(n => n !== null)) return null
  return { duration: DURATION[m[1]!]!, dotted: is('.'), triplet: is('t'), rest, palmMute: is('m'), notes, ...(m[4] && !rest ? { tremolo: Number(m[4]) as 8 | 16 | 32 } : {}) }
}

function note(text: string): Note | null {
  const m = /^(\d{1,2})\/(?:(\d{1,2})|\((\d{1,2})\)|([xX]))((?:as?\(\d{1,2}\)|k\(\d{1,2}\)|[hpsiovglntrHT]|[bB](?:\((?:1\/4|1\/2|full|3\/2|2)\))?)*)$/.exec(text)
  if (!m) return null
  const dead = m[4] !== undefined, out: Note = { string: Number(m[1]), fret: dead ? 0 : Number(m[2] ?? m[3]), bend: 'none', techniques: dead ? ['dead'] : m[3] ? ['ghost'] : [] }
  const add = (t: Note['techniques'][number]) => { if (!out.techniques.includes(t)) out.techniques.push(t) }
  for (const [all, small, fret, letter, amount] of m[5]!.matchAll(/(as?|k)\((\d+)\)|([hpsiovglntrHT])|[bB](?:\((.+?)\))?/g)) {
    if (small === 'k') { out.trill = Number(fret); continue }
    if (small) { out.grace = { fret: Number(fret), ...(small === 'as' ? { slide: true } : {}) }; continue }
    if (letter === 'r') { add('release'); continue }
    if (letter) { add(MARK[letter]!); continue }
    out.bend = amount === '3/2' ? '1 1/2' : (amount ?? 'full') as NonNullable<Note['bend']>
    if (all.startsWith('B')) add('prebend')
  }
  // a release needs a bend
  return out.techniques.includes('release') && out.bend === 'none' ? null : out
}
