// @vitest-environment jsdom
import { mountFrame, type WindowControls } from '../../src/ui/frame'
import frameCss from '../../src/ui/frame.css?raw'

function fakeWindow(maximized = false) {
  let resized: (() => void) | undefined
  const state = { maximized }
  const win: WindowControls & { resize(): void } = {
    minimize: vi.fn(),
    toggleMaximize: vi.fn(),
    close: vi.fn(),
    isMaximized: vi.fn(async () => state.maximized),
    onResized: fn => { resized = fn },
    setTheme: vi.fn(),
    resize: () => resized?.(),
  }
  return { win, state }
}
const flush = () => new Promise(r => setTimeout(r, 0))
let frame: ReturnType<typeof mountFrame> | null = null
function mount(win: WindowControls) {
  frame?.destroy()
  document.body.innerHTML = ''
  delete document.documentElement.dataset.theme
  const root = document.createElement('div')
  document.body.append(root)
  frame = mountFrame(root, win)
  return { root, frame }
}
afterEach(() => { frame?.destroy(); frame = null })

test('the frame has a draggable title bar and an empty content area inside the root', () => {
  const { root, frame } = mount(fakeWindow().win)
  const bar = root.querySelector('.titlebar')!
  expect(bar.hasAttribute('data-tauri-drag-region')).toBe(true)
  expect(bar.querySelector('.tb-title')!.hasAttribute('data-tauri-drag-region')).toBe(true)
  expect(root.contains(frame.content)).toBe(true)
  expect(frame.content.children.length).toBe(0)
  expect(bar.contains(frame.content)).toBe(false)
})

test('the window buttons minimize, maximize and close', () => {
  const { win } = fakeWindow()
  const { root } = mount(win)
  const click = (name: string) => (root.querySelector(`[data-win="${name}"]`) as HTMLButtonElement).click()
  click('minimize'); click('maximize'); click('close')
  expect(win.minimize).toHaveBeenCalledTimes(1)
  expect(win.toggleMaximize).toHaveBeenCalledTimes(1)
  expect(win.close).toHaveBeenCalledTimes(1)
})

test('setTitle shows the window title', () => {
  const { root, frame } = mount(fakeWindow().win)
  frame.setTitle('riff.tabe • — tab.editor')
  expect(root.querySelector('.tb-title')!.textContent).toBe('riff.tabe • — tab.editor')
})

test('when maximized the button reads Restore and the frame is marked; restoring undoes it', async () => {
  const { win, state } = fakeWindow()
  const { root } = mount(win)
  const max = () => root.querySelector('[data-win="maximize"]') as HTMLButtonElement
  await flush()
  expect(max().getAttribute('aria-label')).toBe('Maximize')
  state.maximized = true
  win.resize(); await flush()
  expect(max().getAttribute('aria-label')).toBe('Restore')
  expect((root.querySelector('.frame') as HTMLElement).dataset.max).toBe('true')
  state.maximized = false
  win.resize(); await flush()
  expect(max().getAttribute('aria-label')).toBe('Maximize')
  expect((root.querySelector('.frame') as HTMLElement).dataset.max).toBe('false')
})

test('the window theme follows the app theme', async () => {
  const { win } = fakeWindow()
  mount(win)
  expect(win.setTheme).toHaveBeenLastCalledWith('light')
  document.documentElement.dataset.theme = 'dark'
  await flush()
  expect(win.setTheme).toHaveBeenLastCalledWith('dark')
})

test('the app top bar becomes a drag region once the app is inside the frame', async () => {
  const { frame } = mount(fakeWindow().win)
  frame.content.innerHTML = '<div class="app"><header class="topbar"><span class="spacer"></span><button>x</button></header></div>'
  await flush()
  expect(frame.content.querySelector('.topbar')!.hasAttribute('data-tauri-drag-region')).toBe(true)
  expect(frame.content.querySelector('.spacer')!.hasAttribute('data-tauri-drag-region')).toBe(true)
  expect(frame.content.querySelector('button')!.hasAttribute('data-tauri-drag-region')).toBe(false)
})

test('printing leaves out the title bar and lets the song run over several pages', () => {
  const print = /@media print\s*{([\s\S]*)}\s*$/.exec(frameCss)?.[1] ?? ''
  expect(print).toMatch(/\.titlebar\s*{[^}]*display:\s*none/)
  expect(print).toMatch(/\.frame-body[^{]*{[^}]*overflow:\s*visible/)
  expect(print).toMatch(/html\.desktop body[^{]*{[^}]*overflow:\s*visible/)
})

test('on macOS the frame leaves room for the system window buttons and draws none of its own', () => {
  frame?.destroy()
  document.body.innerHTML = ''
  const root = document.createElement('div')
  document.body.append(root)
  frame = mountFrame(root, fakeWindow().win, 'macos')
  expect(root.querySelectorAll('[data-win]').length).toBe(0)
  expect((root.querySelector('.frame') as HTMLElement).dataset.platform).toBe('macos')
  expect(document.documentElement.dataset.platform).toBe('macos')
  expect(root.querySelector('.titlebar')!.hasAttribute('data-tauri-drag-region')).toBe(true)
})

test('on Windows the frame draws its own window buttons', () => {
  const { root } = mount(fakeWindow().win)
  expect(root.querySelectorAll('[data-win]').length).toBe(3)
  expect((root.querySelector('.frame') as HTMLElement).dataset.platform).toBe('windows')
})
