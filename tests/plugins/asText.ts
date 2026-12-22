import type { TabAnswer } from '../../src/plugins/tabFromImage/answer'

type Beat = TabAnswer['bars'][number]['beats'][number]
const LETTER: Record<string, string> = { hammer: 'h', pull: 'p', slide: 's', slideIn: 'i', slideOut: 'o', vibrato: 'v', ghost: 'g', letRing: 'l', harmonic: 'n', tie: 't', dead: '' }

/** Beats as the AI writes them. */
export function beatsText(beats: Beat[]): string {
  return beats.map(b => {
    const notes = b.notes.map(n => {
      const t = n.techniques, bend = n.bend && n.bend !== 'none' ? `${t.includes('prebend') ? 'B' : 'b'}(${n.bend === '1 1/2' ? '3/2' : n.bend})${t.includes('release') ? 'r' : ''}` : ''
      return `${n.string}/${t.includes('dead') ? 'x' : n.fret}${t.filter(x => x in LETTER).map(x => LETTER[x]).join('')}${bend}`
    }).join('+')
    return `${b.duration.slice(2)}${b.dotted ? '.' : ''}${b.triplet ? 't' : ''}${b.palmMute ? 'm' : ''}:${b.rest ? 'r' : notes}`
  }).join(' ')
}

/** An answer with parsed bars, turned back into what the AI would have sent. */
export function asText(raw: unknown): unknown {
  if (Array.isArray(raw)) return raw.map(asText)
  if (typeof raw !== 'object' || raw === null) return raw
  const o = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, k === 'beats' && Array.isArray(v) ? beatsText(v as Beat[]) : asText(v)]))
  if ('cutLeft' in o) { o.cut = `${o.cutLeft ? 'L' : ''}${o.cutRight ? 'R' : ''}`; delete o.cutLeft; delete o.cutRight }
  return o
}
