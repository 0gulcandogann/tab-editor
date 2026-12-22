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
  'LENGTH is 1, 2, 4, 8, 16 or 32 (4 = quarter note), then . when dotted, t when in a triplet, m when palm muted, for example 8 or 4. or 8m.',
  'NOTES is r for a rest, or string/fret, with + between notes played together, for example 3/12 or 6/0+5/2+4/2. A dead note has x for its fret.',
  'Marks follow the fret directly: h hammer to the next note, p pull to the next note, s slide to the next note, i slide in, o slide out, v vibrato, g ghost, l let ring, n harmonic, t tied from the note before. A bend is b(1/4), b(1/2), b(full), b(3/2) or b(2); add r when it is released, and write B instead of b when the string is bent before it is played.',
  'Example: 8:5/7 8:4/5h 8:4/7 4.:3/7b(full)rv 8m:6/0+5/2 4:r',
]

const DURATION: Record<string, Beats[number]['duration']> = { 1: '1/1', 2: '1/2', 4: '1/4', 8: '1/8', 16: '1/16', 32: '1/32' }
const MARK: Record<string, Note['techniques'][number]> = {
  h: 'hammer', p: 'pull', s: 'slide', i: 'slideIn', o: 'slideOut', v: 'vibrato', g: 'ghost', l: 'letRing', n: 'harmonic', t: 'tie',
}

/** The beats, or null when the text is not a bar: a half-understood bar would look right and be wrong. */
export function parseBeats(text: string): Beats | null {
  const words = text.replace(/\|/g, ' ').trim().split(/\s+/).filter(Boolean)
  const beats = words.map(beat)
  return beats.length && beats.every(b => b !== null) ? beats : null
}

function beat(word: string): Beats[number] | null {
  const m = /^(32|16|8|4|2|1)(\.?)(t?)(m?):(.+)$/.exec(word)
  if (!m) return null
  const rest = m[5] === 'r'
  const notes = rest ? [] : m[5]!.split('+').map(note)
  if (!notes.every(n => n !== null)) return null
  return { duration: DURATION[m[1]!]!, dotted: m[2] !== '', triplet: m[3] !== '', rest, palmMute: m[4] !== '', notes }
}

function note(text: string): Note | null {
  const m = /^(\d{1,2})\/(\d{1,2}|x)((?:[hpsiovglnt]|[bB]\((?:1\/4|1\/2|full|3\/2|2)\)r?)*)$/.exec(text)
  if (!m) return null
  const out: Note = { string: Number(m[1]), fret: m[2] === 'x' ? 0 : Number(m[2]), bend: 'none', techniques: m[2] === 'x' ? ['dead'] : [] }
  for (const [all, letter, amount] of m[3]!.matchAll(/([hpsiovglnt])|[bB]\((.+?)\)r?/g)) {
    if (letter) { out.techniques.push(MARK[letter]!); continue }
    out.bend = amount === '3/2' ? '1 1/2' : amount as NonNullable<Note['bend']>
    if (all.startsWith('B')) out.techniques.push('prebend')
    if (all.endsWith('r')) out.techniques.push('release')
  }
  return out
}
