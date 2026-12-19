import type { MeasureBox } from './tabLayout'

/** Escapes text for SVG content. */
export const escText = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Repeat signs and placement-boundary double barlines for one measure on one staff.
 * `top`/`bottom` are the staff's outer lines; `dotYs` are the two y positions of repeat dots.
 * `last` is true for the song's final measure (no double barline there).
 */
export function placementMarks(m: MeasureBox, top: number, bottom: number, dotYs: [number, number], last: boolean): string {
  let out = ''
  const right = m.x + m.width
  const vline = (cls: string, x: number) => `<line class="${cls}" x1="${x}" x2="${x}" y1="${top}" y2="${bottom}"/>`
  const thick = (x: number) => `<rect class="s-rep-thick" x="${x}" y="${top}" width="3" height="${bottom - top}"/>`
  const dots = (x: number) => dotYs.map(y => `<circle class="s-rep-dot" cx="${x}" cy="${y}" r="1.8"/>`).join('')
  if (m.repeat > 1 && m.placementStart) out += thick(m.x) + vline('n-bar', m.x + 6) + dots(m.x + 10)
  if (m.repeat > 1 && m.placementEnd) out += dots(right - 10) + vline('n-bar', right - 6) + thick(right - 3)
  else if (m.placementEnd && !last) out += vline('s-double', right - 3)
  return out
}
