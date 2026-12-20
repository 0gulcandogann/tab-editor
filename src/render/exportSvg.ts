import type { Score } from '../core/model'
import css from '../ui/styles.css?raw'
import { layoutTab } from './tabLayout'
import { renderTabSvg } from './tabSvg'

/** The light theme's accent, oklch(.62 .17 28), in sRGB for viewers without oklch support. */
const ACCENT_RGB = '217,84,72'
const PAPER = '#ecede7'

const esc = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)

/** The light theme's custom properties, read from the :root block of styles.css. */
function lightVars(): Map<string, string> {
  const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
  const vars = new Map<string, string>()
  for (const m of root.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) vars.set(m[1]!, m[2]!.trim())
  return vars
}

/** The score rules of styles.css (svg.tab, .t-*, .n-*, .s-*) with every variable resolved to a plain colour. */
function scoreStyle(): string {
  const vars = lightVars()
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .map(m => [m[1]!.trim(), m[2]!.trim()] as const)
    .filter(([sel]) => sel.split(',').every(p => /^(svg\.tab|\.[tns]-[\w-]+)$/.test(p.trim())))
  const resolve = (v: string): string =>
    v
      .replace(/color-mix\(in oklch, var\(--accent\) (\d+)%, transparent\)/g, (_, p) => `rgba(${ACCENT_RGB},${Number(p) / 100})`)
      .replace(/var\(--accent-(\d+)\)/g, (_, p) => `rgba(${ACCENT_RGB},${Number(p) / 100})`)
      .replace(/var\(--accent\)/g, `rgb(${ACCENT_RGB})`)
      .replace(/var\(--([\w-]+)\)/g, (_, name) => resolve(vars.get(name) ?? 'currentColor'))
  return rules.map(([sel, body]) => `${sel.replace('svg.tab', 'svg')}{${resolve(body)}}`).join('')
}

/** A self-contained SVG of the score in the light theme, without cursor or selection. */
export function standaloneSvg(score: Score, width = 1000): string {
  const svg = renderTabSvg(score, layoutTab(score, width), null)
  const open = svg.indexOf('>') + 1
  const title = esc(score.meta.title.trim() || 'tab.editor score')
  const head = `<title>${title}</title><style>${scoreStyle()}</style><rect width="100%" height="100%" fill="${PAPER}"/>`
  return svg.slice(0, open) + head + svg.slice(open)
}

/** Rasterizes an SVG string to a PNG blob (browser only). */
export async function svgToPng(svg: string, scale = 2): Promise<Blob> {
  const img = new Image()
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('the score image could not be drawn'))
      img.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(img.width * scale)
    canvas.height = Math.ceil(img.height * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no canvas')
    ctx.scale(scale, scale)
    ctx.drawImage(img, 0, 0)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png'))
  } finally {
    URL.revokeObjectURL(url)
  }
}
