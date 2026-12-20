// @vitest-environment jsdom
import { mountPalette } from '../../src/ui/palette'

const cmds = [
  { id: 'app.new', title: 'New song' },
  { id: 'app.export-svg', title: 'Export SVG' },
  { id: 'app.export-png', title: 'Export PNG' },
]
function setup() {
  document.body.innerHTML = ''
  const box = document.createElement('div')
  document.body.append(box)
  const run = vi.fn()
  const p = mountPalette(box, { list: () => cmds, run })
  return { box, p, run }
}
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
const items = (box: Element) => [...box.querySelectorAll('.palette li')].map(li => li.textContent)

test('typing filters, arrows move, Enter runs and closes, Esc closes', () => {
  const { box, p, run } = setup()
  expect(p.isOpen()).toBe(false)
  p.open()
  const input = box.querySelector<HTMLInputElement>('.palette input')!
  expect(document.activeElement).toBe(input)
  expect(items(box)).toEqual(['New song', 'Export SVG', 'Export PNG'])
  input.value = 'EXPORT'; input.dispatchEvent(new Event('input'))
  expect(items(box)).toEqual(['Export SVG', 'Export PNG'])
  key(input, 'ArrowDown')
  expect(box.querySelector('.palette li.on')!.textContent).toBe('Export PNG')
  key(input, 'ArrowDown') // stays on the last
  key(input, 'Enter')
  expect(run).toHaveBeenCalledWith('app.export-png')
  expect(p.isOpen()).toBe(false)
  p.open()
  expect(items(box)).toEqual(['New song', 'Export SVG', 'Export PNG']) // filter reset
  key(box.querySelector('.palette input')!, 'Escape')
  expect(p.isOpen()).toBe(false)
  expect(run).toHaveBeenCalledTimes(1)
})

test('a click runs a command; an outside click closes; no match shows a note', () => {
  const { box, p, run } = setup()
  p.open()
  ;(box.querySelectorAll('.palette li')[1] as HTMLElement).dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  expect(run).toHaveBeenCalledWith('app.export-svg')
  p.open()
  const input = box.querySelector<HTMLInputElement>('.palette input')!
  input.value = 'zzz'; input.dispatchEvent(new Event('input'))
  expect(box.querySelector('.palette .empty')!.textContent).toMatch(/No command/)
  key(input, 'Enter')
  expect(run).toHaveBeenCalledTimes(1)
  document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  expect(p.isOpen()).toBe(false)
})
