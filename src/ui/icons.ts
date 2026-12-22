/** Line icons, all drawn on the same 16 px grid. The text beside them says what they mean. */
const icon = (body: string, size = 14) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`

export const ICONS = {
  settings: icon('<path d="M1.5 5h7M12.5 5h2M1.5 11h2M7.5 11h7"/><circle cx="10.5" cy="5" r="2"/><circle cx="5.5" cy="11" r="2"/>'),
  light: icon('<circle cx="8" cy="8" r="2.8"/><path d="M8 1.3v1.6M8 13.1v1.6M1.3 8h1.6M13.1 8h1.6M3.3 3.3l1.1 1.1M11.6 11.6l1.1 1.1M3.3 12.7l1.1-1.1M11.6 4.4l1.1-1.1"/>'),
  dark: icon('<path d="M13.4 9.7A5.8 5.8 0 0 1 6.3 2.6a5.8 5.8 0 1 0 7.1 7.1z"/>'),
  system: icon('<rect x="1.6" y="2.6" width="12.8" height="8.4" rx="1.4"/><path d="M5.6 13.6h4.8M8 11v2.6"/>'),
  link: icon('<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.8.8M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.8-.8"/>', 12),
  unlink: icon('<path d="M7.5 4.8l1.3-1.3a2.6 2.6 0 0 1 3.7 3.7l-1.3 1.3M8.5 11.2l-1.3 1.3a2.6 2.6 0 0 1-3.7-3.7l1.3-1.3M3 3l10 10"/>', 12),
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
