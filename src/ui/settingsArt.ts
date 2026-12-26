/** The pictures in Settings: the app in a small size for each theme, and the strings of a tuning. */
import { pitchName } from '../core/tuning'
import type { ThemeChoice } from './theme'

/** The window in one theme, with a bar of music in it. */
function windowArt(theme: 'light' | 'dark'): string {
  const lines = (y: number, n: number, gap: number) => Array.from({ length: n }, (_, i) => `<path class="a-line" d="M52 ${y + i * gap}H206"/>`).join('')
  const heads = [[70, 46], [92, 42], [114, 38], [136, 42], [158, 34], [180, 38]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="3.4" ry="2.6" transform="rotate(-20 ${x} ${y})"/><path d="M${x! + 3} ${y}V${y! - 15}"/>`).join('')
  const frets = [[70, 5, '0'], [92, 5, '3'], [114, 4, '5'], [136, 4, '7'], [158, 3, '5'], [180, 2, '7']].map(([x, s, f]) => `<rect class="a-paper" x="${Number(x) - 5}" y="${72 + Number(s) * 8 - 5}" width="10" height="10"/><text x="${x}" y="${72 + Number(s) * 8 + 3.4}">${f}</text>`).join('')
  return `<g class="a-${theme}"><rect class="a-paper" width="216" height="126"/><rect class="a-panel" width="216" height="15"/><path class="a-edge" d="M0 15.5H216M40.5 15V126"/>
    <rect class="a-accent" x="8" y="5.5" width="4.5" height="4.5" rx="1"/><rect class="a-soft" x="16" y="6" width="22" height="3.5" rx="1.75"/><rect class="a-ink" x="190" y="4.5" width="18" height="6.5" rx="2"/>
    <rect class="a-pick" x="5" y="22" width="30" height="9" rx="2.5"/><rect class="a-soft" x="9" y="25" width="14" height="3" rx="1.5"/><rect class="a-soft" x="9" y="37" width="18" height="3" rx="1.5"/><rect class="a-soft" x="9" y="48" width="11" height="3" rx="1.5"/>
    ${lines(34, 5, 4)}<g class="a-notes">${heads}</g>${lines(72, 6, 8)}<g class="a-frets">${frets}</g><rect class="a-cursor" x="64" y="106" width="12" height="12" rx="2.5"/></g>`
}
let ids = 0
export function themeArt(choice: ThemeChoice): string {
  const id = `half-${++ids}`
  const body = choice !== 'system' ? windowArt(choice)
    : `<clipPath id="${id}"><path d="M130 0H216V126H86Z"/></clipPath>${windowArt('light')}<g clip-path="url(#${id})">${windowArt('dark')}</g><path class="a-cut" d="M130 0 86 126"/>`
  return `<svg class="art" viewBox="0 0 216 126" aria-hidden="true">${body}</svg>`
}

/** Draws the strings of a tuning into `el`; when they change, the changed ones are plucked. */
export function drawStrings(el: HTMLElement, tuning: number[]): void {
  const was = [...el.querySelectorAll<HTMLElement>('.neck-string')].map(s => s.dataset.midi)
  el.setAttribute('aria-hidden', 'true')
  el.replaceChildren(...tuning.map((midi, i) => {
    const row = document.createElement('div'), peg = document.createElement('b'), line = document.createElement('i')
    row.className = `neck-string${was.length && was[i] !== String(midi) ? ' plucked' : ''}`
    row.dataset.midi = String(midi)
    row.style.setProperty('--n', String(i))
    // the lower a string, the thicker
    row.style.setProperty('--w', `${Math.max(1, Math.min(3.6, 1 + (64 - midi) / 13)).toFixed(1)}px`)
    peg.textContent = pitchName(midi)
    row.append(peg, line)
    return row
  }))
}
