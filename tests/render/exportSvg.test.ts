import { applyEdit } from '../../src/core/edits'
import { createScore } from '../../src/core/model'
import { standaloneSvg } from '../../src/render/exportSvg'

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
