// @vitest-environment jsdom
import { parseScore, serializeScore } from '../../src/core/format'
import { createScore } from '../../src/core/model'
import { standaloneSvg } from '../../src/render/exportSvg'
import { mountApp } from '../../src/ui/app'

const EVIL = `"><img src=x onerror=alert(1)><script>alert(2)</script></title></svg>'\`&`

test('text in a song file is only ever text: on the page, in Settings and in exported pictures', async () => {
  localStorage.clear()
  const s = JSON.parse(serializeScore(createScore()))
  s.meta = { title: EVIL, artist: EVIL }
  s.sections[0] = { id: `${EVIL}s`, name: EVIL, measureIds: [`${EVIL}m`] }
  s.measures[0].id = `${EVIL}m`; s.measures[0].voices[0].beats[0].id = `${EVIL}b`
  s.songOrder = [{ id: `${EVIL}p`, sectionId: `${EVIL}s`, repeat: 1 }, { id: `${EVIL}q`, sectionId: `${EVIL}s`, repeat: 2 }]
  const score = parseScore(JSON.stringify(s)), root = document.createElement('div')
  document.body.append(root)
  const app = mountApp(root, { initial: score, lastFile: { name: EVIL, handle: { path: `C:/${EVIL}` }, dirty: true } })
  const wait = () => new Promise(r => setTimeout(r, 20))
  await wait()
  root.querySelector<HTMLElement>('.sec-name')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  root.querySelector<HTMLElement>('.sec.add')!.click()
  root.querySelector<HTMLElement>('[data-op="history"]')!.click()
  await wait()
  expect(root.querySelector('.sec-name')!.textContent).toBe(EVIL)
  const foreign = [...document.querySelectorAll('*')].filter(e => /^(script|iframe|object|embed)$/i.test(e.tagName) || e.getAttribute('src') === 'x' || [...e.attributes].some(a => /^on/i.test(a.name)))
  expect(foreign.map(e => e.outerHTML)).toEqual([])
  const svg = new DOMParser().parseFromString(standaloneSvg(score), 'image/svg+xml')
  expect(svg.querySelector('parsererror')).toBeNull(); expect(svg.querySelectorAll('script, img')).toHaveLength(0)
  app.destroy()
})
