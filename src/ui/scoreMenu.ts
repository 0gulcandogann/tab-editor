/** Small pop-ups over the score: the right-click menu and the fret picker. Only one is open at a time. */
import { noteIcon } from './icons'

export type MenuItem = { label: string; keys?: string; off?: boolean; run(): void } | 'line' | { lengths: number; run(value: number): void }

let closeOpen: (() => void) | null = null
/** Closes the pop-up that is open, if any. */
export const closePopup = () => closeOpen?.()

export function popup(root: HTMLElement, x: number, y: number, el: HTMLElement, gone?: (by?: Event) => void): () => void {
  closePopup()
  const life = new AbortController(), { signal } = life
  const close = (by?: Event) => { if (signal.aborted) return; life.abort(); el.remove(); if (closeOpen === close) closeOpen = null; gone?.(by) }
  closeOpen = close
  root.append(el)
  const w = el.offsetWidth, h = el.offsetHeight
  el.style.left = `${Math.max(6, Math.min(x, innerWidth - w - 6))}px`
  el.style.top = `${Math.max(6, y + h > innerHeight - 6 ? y - h : y)}px`
  window.addEventListener('mousedown', e => { if (!el.contains(e.target as Node)) close(e) }, { signal, capture: true })
  window.addEventListener('blur', () => close(), { signal })
  window.addEventListener('resize', () => close(), { signal })
  window.addEventListener('wheel', e => { if (!el.contains(e.target as Node)) close() }, { signal, passive: true, capture: true })
  el.addEventListener('mousedown', e => e.preventDefault()) // the keyboard stays with the score
  el.addEventListener('contextmenu', e => e.preventDefault())
  return () => close()
}

export function openMenu(root: HTMLElement, x: number, y: number, items: MenuItem[]): void {
  const el = document.createElement('div')
  el.className = 'ctx'
  el.setAttribute('role', 'menu')
  const done = (run: () => void) => () => { close(); run() }
  for (const item of items) {
    if (item === 'line') { el.append(document.createElement('hr')); continue }
    if ('lengths' in item) {
      const row = document.createElement('div')
      row.className = 'ctx-lengths'
      for (const v of [1, 2, 4, 8, 16, 32]) {
        const b = document.createElement('button')
        b.type = 'button'
        b.innerHTML = noteIcon(v)
        b.title = `1/${v}`
        b.setAttribute('aria-label', `length 1/${v}`)
        b.setAttribute('aria-pressed', String(v === item.lengths))
        b.addEventListener('click', done(() => item.run(v)))
        row.append(b)
      }
      el.append(row)
      continue
    }
    const b = document.createElement('button')
    b.type = 'button'
    b.setAttribute('role', 'menuitem')
    b.textContent = item.label
    b.disabled = !!item.off
    if (item.keys) { const k = document.createElement('kbd'); k.textContent = item.keys; b.append(k) }
    b.addEventListener('click', done(item.run))
    el.append(b)
  }
  const close = popup(root, x, y, el)
  // arrows and Enter work in it, Escape closes it; any other key closes it and goes to the score
  window.addEventListener('keydown', function onKey(e) {
    if (!el.isConnected) { window.removeEventListener('keydown', onKey, true); return }
    const all = [...el.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)')], i = all.findIndex(b => b.classList.contains('on'))
    const move = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (move) { all[i]?.classList.remove('on'); all[(i + move + all.length + (i < 0 && move < 0 ? 1 : 0)) % all.length]?.classList.add('on') }
    else if (e.key === 'Enter' && i >= 0) all[i]!.click()
    else { if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return; close(); if (e.key !== 'Escape') return }
    e.preventDefault()
    e.stopPropagation()
  }, true)
}

/** Frets 0 to `max` to click on. */
export function openFrets(root: HTMLElement, x: number, y: number, o: { max: number; now: number | null; dead: boolean; pick(fret: number): void; mute(): void; clear(): void }): void {
  const el = document.createElement('div')
  el.className = 'ctx frets'
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-label', 'Fret')
  const add = (label: string, run: () => void, cls = '') => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = cls
    b.textContent = label
    b.addEventListener('click', () => { close(); run() })
    el.append(b)
    return b
  }
  for (let f = 0; f <= o.max; f++) add(String(f), () => o.pick(f)).setAttribute('aria-pressed', String(f === o.now && !o.dead))
  add('× dead', o.mute, 'wide').setAttribute('aria-pressed', String(o.dead))
  add('clear', o.clear, 'wide').disabled = o.now === null
  const close = popup(root, x, y, el)
  window.addEventListener('keydown', function onKey(e) {
    window.removeEventListener('keydown', onKey, true)
    if (!el.isConnected) return
    close()
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation() }
  }, true)
}
