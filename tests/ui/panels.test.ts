// @vitest-environment jsdom
import { clampWidths, loadWidths, mountPanels, PANEL_LIMITS, PANELS_KEY } from '../../src/ui/panels'

function memory(init: Record<string, string> = {}) {
  const data = new Map(Object.entries(init))
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) }, data } as unknown as Storage & { data: Map<string, string> }
}
const frame = () => new Promise(r => setTimeout(r, 40))

function setup(store = memory()) {
  document.body.innerHTML = '<div class="body"><nav class="side"></nav><main></main><aside class="plugins"></aside></div>'
  const body = document.querySelector<HTMLElement>('.body')!
  const life = new AbortController()
  let resized = 0
  const panels = mountPanels(body, { storage: store, onResize: () => { resized++ }, signal: life.signal })
  const handle = (side: 'left' | 'right') => body.querySelector<HTMLElement>(`.resizer[data-side="${side}"]`)!
  const width = (side: 'left' | 'right') => Number.parseFloat(body.style.getPropertyValue(`--${side}`))
  return { body, store, panels, handle, width, resizes: () => resized, life }
}
function drag(el: HTMLElement, dx: number) {
  const ev = (type: string, x: number) => {
    const e = new MouseEvent(type, { bubbles: true, clientX: x })
    Object.defineProperty(e, 'pointerId', { value: 1 })
    el.dispatchEvent(e)
  }
  ev('pointerdown', 100)
  ev('pointermove', 100 + dx)
  ev('pointerup', 100 + dx)
}

test('loadWidths gives defaults for missing or broken storage and clamps stored values', () => {
  expect(loadWidths(memory())).toEqual({ left: 180, right: 220 })
  expect(loadWidths(memory({ [PANELS_KEY]: '{ broken' }))).toEqual({ left: 180, right: 220 })
  expect(loadWidths(memory({ [PANELS_KEY]: JSON.stringify({ left: 9999, right: 10 }) }))).toEqual({ left: 420, right: 180 })
})

test('clampWidths keeps the middle at least 360 and shrinks panels toward their minimum', () => {
  expect(clampWidths({ left: 300, right: 400 }, 2000)).toEqual({ left: 300, right: 400 })
  const tight = clampWidths({ left: 300, right: 400 }, 900)
  expect(tight.left + tight.right).toBeLessThanOrEqual(900 - PANEL_LIMITS.middleMin)
  expect(tight.left).toBeGreaterThanOrEqual(PANEL_LIMITS.left.min)
  expect(tight.right).toBeGreaterThanOrEqual(PANEL_LIMITS.right.min)
  // too narrow for everything: panels stop at their minimum, never negative
  expect(clampWidths({ left: 300, right: 400 }, 400)).toEqual({ left: 140, right: 180 })
})

test('dragging the left handle 60 px right widens the left panel by 60 and saves it on pointerup', () => {
  const { handle, width, store } = setup()
  drag(handle('left'), 60)
  expect(width('left')).toBe(240)
  expect(JSON.parse(store.getItem(PANELS_KEY)!)).toEqual({ left: 240, right: 220 })
  drag(handle('right'), 40) // the right panel grows when dragged left
  expect(width('right')).toBe(180)
})

test('double-click restores the default width', () => {
  const { handle, width } = setup(memory({ [PANELS_KEY]: JSON.stringify({ left: 300, right: 400 }) }))
  expect(width('left')).toBe(300)
  handle('left').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  expect(width('left')).toBe(180)
})

test('ArrowRight on a focused handle widens by 16 and does not reach the editor keymap', () => {
  const { handle, width } = setup()
  let reached = false
  document.addEventListener('keydown', () => { reached = true })
  handle('left').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
  expect(width('left')).toBe(196)
  expect(reached).toBe(false)
  const h = handle('left')
  expect(h.getAttribute('role')).toBe('separator')
  expect(h.tabIndex).toBe(0)
})

test('the tab is laid out again after a resize', async () => {
  const { handle, resizes } = setup()
  drag(handle('left'), 30)
  await frame()
  expect(resizes()).toBeGreaterThan(0)
})

test('a narrow window shrinks the panels on screen but keeps the saved preference', () => {
  const { body, handle, width, store } = setup(memory({ [PANELS_KEY]: JSON.stringify({ left: 300, right: 400 }) }))
  Object.defineProperty(body, 'clientWidth', { configurable: true, get: () => 900 })
  window.dispatchEvent(new Event('resize'))
  expect(width('left') + width('right')).toBeLessThanOrEqual(900 - PANEL_LIMITS.middleMin)
  // a key on the left handle saves the left width, and the right panel's preference stays 400
  handle('left').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))
  expect(JSON.parse(store.getItem(PANELS_KEY)!).right).toBe(400)
  Object.defineProperty(body, 'clientWidth', { configurable: true, get: () => 2000 })
  window.dispatchEvent(new Event('resize'))
  expect(width('right')).toBe(400)
})

test('a panel closes to nothing, opens at its old width, and both are remembered', async () => {
  const { body, panels, handle, width, store, resizes } = setup(memory({ [PANELS_KEY]: JSON.stringify({ left: 300, right: 400 }) }))
  const side = body.querySelector<HTMLElement>('.side')!
  const before = resizes()
  expect(panels.toggle('left')).toBe(false)
  expect(panels.isOpen('left')).toBe(false)
  expect([width('left'), side.hidden, handle('left').hidden]).toEqual([0, true, true])
  expect([width('right'), body.querySelector<HTMLElement>('.plugins')!.hidden]).toEqual([400, false])
  await frame()
  expect(resizes()).toBeGreaterThan(before) // the tab uses the new room
  const next = setup(store)
  expect(next.panels.isOpen('left')).toBe(false)
  expect(next.panels.toggle('left')).toBe(true)
  expect(next.width('left')).toBe(300)
  expect(setup(store).panels.isOpen('left')).toBe(true)
})

test('in a narrow window a closed panel leaves its room to the other one', () => {
  const { body, panels, width } = setup(memory({ [PANELS_KEY]: JSON.stringify({ left: 300, right: 400 }) }))
  Object.defineProperty(body, 'clientWidth', { configurable: true, get: () => 800 })
  panels.toggle('left')
  expect(width('right')).toBe(400)
})
