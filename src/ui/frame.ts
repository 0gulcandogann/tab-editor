/**
 * The desktop window frame: a frosted, see-through title bar with flat window buttons, and the
 * app below it. Only the desktop app loads this file (and its CSS); the browser build has no frame.
 */
import './frame.css'
import markUrl from './app-mark.png'

/** What the frame needs from the real window; tests pass a fake. */
export interface WindowControls {
  minimize(): void
  toggleMaximize(): void
  /** goes through the window's close request, so the unsaved-changes prompt still runs */
  close(): void
  isMaximized(): Promise<boolean>
  onResized(fn: () => void): void
  /** the window backdrop (Acrylic) follows the app's theme */
  setTheme(theme: 'light' | 'dark'): void
}

export interface Frame {
  /** where the app is mounted */
  content: HTMLElement
  setTitle(title: string): void
  destroy(): void
}

const svg = (body: string) => `<svg viewBox="0 0 10 10" aria-hidden="true">${body}</svg>`
const ICON = {
  minimize: svg('<path d="M1.5 5h7"/>'),
  maximize: svg('<rect x="1.5" y="1.5" width="7" height="7" rx="1.6"/>'),
  restore: svg('<rect x="1.5" y="3.2" width="5.3" height="5.3" rx="1.2"/><path d="M3.4 3.2v-.5c0-.6.4-1 1-1h2.9c.6 0 1 .4 1 1v2.9c0 .6-.4 1-1 1h-.5"/>'),
  close: svg('<path d="M2 2l6 6M8 2l-6 6"/>'),
}
const MARK = `<img class="tb-mark" src="${markUrl}" alt="" draggable="false">`

/**
 * On Windows the frame draws its own window buttons over the frosted backdrop. On macOS the system's
 * own buttons (red, yellow, green) sit on the left of the title bar, so the frame draws none.
 */
export function mountFrame(root: HTMLElement, win: WindowControls, platform: 'windows' | 'macos' = 'windows'): Frame {
  const doc = root.ownerDocument
  const html = doc.documentElement
  const view = doc.defaultView ?? window
  html.classList.add('desktop')
  html.dataset.platform = platform
  const mac = platform === 'macos'
  root.innerHTML = `
  <div class="frame" data-max="false" data-platform="${platform}">
    <header class="titlebar" data-tauri-drag-region>
      ${mac ? '' : MARK}
      <span class="tb-title" data-tauri-drag-region>tab.editor</span>
      ${mac ? '' : `<div class="tb-controls">
        <button class="tb-btn" data-win="minimize" aria-label="Minimize" title="Minimize" tabindex="-1">${ICON.minimize}</button>
        <button class="tb-btn" data-win="maximize" aria-label="Maximize" title="Maximize" tabindex="-1">${ICON.maximize}</button>
        <button class="tb-btn close" data-win="close" aria-label="Close" title="Close" tabindex="-1">${ICON.close}</button>
      </div>`}
    </header>
    <div class="frame-body"></div>
  </div>`
  const frame = root.querySelector<HTMLElement>('.frame')!
  const title = root.querySelector<HTMLElement>('.tb-title')!
  const content = root.querySelector<HTMLElement>('.frame-body')!
  const controls = root.querySelector<HTMLElement>('.tb-controls')
  const maxBtn = root.querySelector<HTMLButtonElement>('[data-win="maximize"]')

  controls?.addEventListener('click', e => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-win]')
    if (btn?.dataset.win === 'minimize') win.minimize()
    else if (btn?.dataset.win === 'maximize') win.toggleMaximize()
    else if (btn?.dataset.win === 'close') win.close()
  })
  // the buttons never take the keyboard away from the editor
  controls?.addEventListener('mousedown', e => e.preventDefault())

  let alive = true
  const syncMax = async () => {
    const max = await win.isMaximized()
    if (!alive) return
    frame.dataset.max = String(max)
    const label = max ? 'Restore' : 'Maximize'
    if (maxBtn && maxBtn.getAttribute('aria-label') !== label) {
      maxBtn.setAttribute('aria-label', label)
      maxBtn.title = label
      maxBtn.innerHTML = max ? ICON.restore : ICON.maximize
    }
  }
  win.onResized(() => { void syncMax() })
  void syncMax()

  let lastTheme = ''
  const syncTheme = () => {
    const theme = html.dataset.theme === 'dark' ? 'dark' : 'light'
    if (theme !== lastTheme) { lastTheme = theme; win.setTheme(theme) }
  }
  syncTheme()
  const themeWatch = new MutationObserver(syncTheme)
  themeWatch.observe(html, { attributes: true, attributeFilter: ['data-theme'] })

  // the empty parts of the app's own top bar move the window too
  const markDrag = () => content
    .querySelectorAll('.topbar, .topbar > .spacer, .topbar > .brand')
    .forEach(el => el.setAttribute('data-tauri-drag-region', ''))
  const appWatch = new MutationObserver(markDrag)
  appWatch.observe(content, { childList: true })

  const onBlur = () => frame.classList.add('inactive')
  const onFocus = () => frame.classList.remove('inactive')
  view.addEventListener('blur', onBlur)
  view.addEventListener('focus', onFocus)

  return {
    content,
    setTitle: t => { title.textContent = t },
    destroy() {
      alive = false
      themeWatch.disconnect()
      appWatch.disconnect()
      view.removeEventListener('blur', onBlur)
      view.removeEventListener('focus', onFocus)
      html.classList.remove('desktop')
      delete html.dataset.platform
    },
  }
}
