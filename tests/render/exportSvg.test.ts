import { applyEdit } from '../../src/core/edits'
import { createScore } from '../../src/core/model'
import { pngScale, standaloneSvg, systemSvgs } from '../../src/render/exportSvg'
import { layoutTab } from '../../src/render/tabLayout'

const song = () => {
  const s = createScore()
  return applyEdit(s, { type: 'setNote', measureId: s.measures[0]!.id, beat: 0, string: 0, fret: 5 })
}

test('standaloneSvg has an inline style, a background, a title, and no var(--) or cursor', () => {
  const svg = standaloneSvg(song())
  expect(svg.startsWith('<svg')).toBe(true)
  expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"')
  expect(svg).toMatch(/<style>[^<]*\.t-num\s*\{[^}]*fill:\s*#14181f/)
  expect(svg).toContain('<rect width="100%" height="100%" fill="#ecede7"/>')
  expect(svg).toContain('<title>tab.editor score</title>')
  expect(svg).not.toContain('var(--')
  expect(svg).not.toContain('color-mix')
  expect(svg).not.toMatch(/class="(t-cur|n-cursor|s-sel)"/)
  expect(svg).toContain('>5<')
})

test('a song title with <&> is escaped in the export title', () => {
  const s = { ...song(), meta: { title: 'Riff <&> "1"', artist: '' } }
  expect(standaloneSvg(s)).toContain('<title>Riff &lt;&amp;&gt; "1"</title>')
})

test('pngScale stays inside browser canvas limits', () => {
  expect(pngScale(1000, 500)).toBe(2)
  const tall = pngScale(1000, 40000)
  expect(40000 * tall).toBeLessThanOrEqual(16384)
  const big = pngScale(4000, 6000)
  expect(4000 * big * 6000 * big).toBeLessThanOrEqual(16_000_000)
})

test('systemSvgs gives one standalone SVG per system, for printing', () => {
  let s = song()
  for (let i = 1; i < 30; i++) s = applyEdit(s, { type: 'addMeasure', sectionId: s.sections[0]!.id, at: i, measureId: `M${i}` })
  const parts = systemSvgs(s, 600)
  expect(parts.length).toBe(layoutTab(s, 600).systems.length)
  expect(parts.length).toBeGreaterThan(1)
  for (const p of parts) {
    expect(p.startsWith('<svg')).toBe(true)
    expect(p).toContain('<style>')
  }
  expect(parts.join('')).toContain('>5<')
})

test('the larger fraction size of bend labels is kept in exported images', async () => {
  const { exportStyles } = await import('../../src/render/exportSvg')
  expect(exportStyles()).toMatch(/\.t-bfrac\s*\{[^}]*font-size:\s*13px/)
})
