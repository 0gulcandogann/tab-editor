/** Line icons, all drawn on the same 16 px grid. The text beside them says what they mean. */
const icon = (body: string, size = 14) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`

export const ICONS = {
  settings: icon('<path d="M1.5 5h7M12.5 5h2M1.5 11h2M7.5 11h7"/><circle cx="10.5" cy="5" r="2"/><circle cx="5.5" cy="11" r="2"/>'),
  light: icon('<circle cx="8" cy="8" r="2.8"/><path d="M8 1.3v1.6M8 13.1v1.6M1.3 8h1.6M13.1 8h1.6M3.3 3.3l1.1 1.1M11.6 11.6l1.1 1.1M3.3 12.7l1.1-1.1M11.6 4.4l1.1-1.1"/>'),
  dark: icon('<path d="M13.4 9.7A5.8 5.8 0 0 1 6.3 2.6a5.8 5.8 0 1 0 7.1 7.1z"/>'),
  system: icon('<rect x="1.6" y="2.6" width="12.8" height="8.4" rx="1.4"/><path d="M5.6 13.6h4.8M8 11v2.6"/>'),
  link: icon('<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.8.8M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.8-.8"/>', 12),
  unlink: icon('<path d="M7.5 4.8l1.3-1.3a2.6 2.6 0 0 1 3.7 3.7l-1.3 1.3M8.5 11.2l-1.3 1.3a2.6 2.6 0 0 1-3.7-3.7l1.3-1.3M3 3l10 10"/>', 12),
  update: icon('<path d="M8 2.2v7.6M4.8 6.8 8 10l3.2-3.2M2.6 13.4h10.8"/>', 18),
  ai: icon('<path d="M7 2.4 8.3 6 12 7.3 8.3 8.6 7 12.2 5.7 8.6 2 7.3 5.7 6zM12.6 10.6l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/>', 18),
  chevron: icon('<path d="M6 3.8 10.2 8 6 12.2"/>', 10),
}

/** The note of a length, as it is written: 1 and 2 are hollow, 8 and shorter have flags. */
export function noteIcon(value: number): string {
  const flags = Math.max(0, Math.log2(value) - 2)
  let out = `<ellipse class="${value <= 2 ? 'open' : 'full'}" cx="4.6" cy="13.2" rx="3" ry="2.1" transform="rotate(-18 4.6 13.2)"/>`
  if (value >= 2) out += '<path d="M7.4 12.6V1.6"/>'
  for (let i = 0; i < flags; i++) out += `<path class="flag" d="M7.4 ${1.8 + i * 2.6}c.3 2 3 2.4 2.7 4.9"/>`
  return `<svg class="note" viewBox="0 0 12 16" width="12" height="16" aria-hidden="true">${out}</svg>`
}

/** What each tool draws in the score, small. Full dots are filled, everything else is a line. */
const tool = (body: string) => `<svg class="tool-icon" viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">${body}</svg>`
const head = (x: number, y: number, r = 2.4) => `<ellipse class="full" cx="${x}" cy="${y}" rx="${r * 1.2}" ry="${r}" transform="rotate(-18 ${x} ${y})"/>`
export const TOOL_ICONS: Record<string, string> = {
  '.': tool(`${head(5.5, 9)}<circle class="full" cx="12.4" cy="8.4" r="1.3"/>`),
  t: tool('<path d="M1.8 6.4V3.6h3.4M10.8 3.6h3.4v2.8"/><text x="8" y="13.4">3</text>'),
  l: tool(`${head(3.4, 11.2, 2)}${head(12.6, 11.2, 2)}<path d="M3.6 7.2c2-3.2 6.8-3.2 8.8 0"/>`),
  r: tool('<path d="M6 1.8 9.8 6 7 8.8l3.6 3.6c-3-1.2-4.6 0-2.8 2.2"/>'),
  h: tool('<path d="M2.4 11.2C4 3.8 12 3.8 13.6 11.2"/>'),
  s: tool('<path d="M2.8 12.4 13.2 3.6"/>'),
  b: tool('<path d="M2.2 13.2c6 0 8-3 8-9.4M7.4 6.4l2.8-3 2.8 3"/>'),
  v: tool('<path d="M1.2 8q1.7-4.4 3.4 0t3.4 0 3.4 0 3.4 0"/>'),
  a: tool(`${head(3.6, 11.4, 1.5)}${head(11.4, 10.4, 2.3)}<path d="M3.6 7.8c1.4-3 5.4-3.6 7.6-1.2"/>`),
  'shift+v': tool('<text class="tr" x="8" y="12">tr</text>'),
  'shift+h': tool('<path d="M3.6 3.4h8.8M8 3.4v9.4"/>'),
  m: tool('<path d="M8 1.6v12.8M4.4 6.4l7.2-2.6M4.4 9.8l7.2-2.6M4.4 13.2l7.2-2.6"/>'),
  w: tool('<path d="M2.4 3.8 8 12.4l5.6-8.6"/>'),
  x: tool('<path d="M4 4l8 8M12 4l-8 8"/>'),
  g: tool('<path d="M5.4 2.6c-2.8 3.2-2.8 7.6 0 10.8M10.6 2.6c2.8 3.2 2.8 7.6 0 10.8"/>'),
  i: tool('<path d="M1.4 8h2.4M6 8h2.4M10.6 8H13M14.4 5.2v5.6"/>'),
  n: tool('<path d="M8 3 12.6 8 8 13 3.4 8z"/>'),
  'shift+n': tool('<path class="full" d="M8 3 12.6 8 8 13 3.4 8z"/>'),
}
