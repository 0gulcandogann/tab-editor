/**
 * The app's own list for every <select>: the system draws its lists in its own colours and shapes.
 * The <select> itself stays: it holds the value, and tells of a change as it always does.
 */
import { closePopup, popup } from './scoreMenu'

const GAP = 5, EDGE = 8, TALLEST = 460
let open: { sel: HTMLSelectElement; close(): void } | null = null
/** the list that this very press on its box has just closed must not open again */
let closed: { sel: HTMLSelectElement; by?: Event } | null = null

function choose(sel: HTMLSelectElement, o: HTMLOptionElement): void {
  open?.close()
  if (o.selected) return
  sel.value = o.value
  sel.dispatchEvent(new Event('input', { bubbles: true }))
  sel.dispatchEvent(new Event('change', { bubbles: true }))
}

function show(sel: HTMLSelectElement): void {
  const box = sel.closest<HTMLElement>('label.chip') ?? sel, el = document.createElement('div'), items: { o: HTMLOptionElement; row: HTMLElement }[] = []
  el.className = 'ctx drop'
  el.setAttribute('role', 'listbox')
  el.setAttribute('aria-label', sel.getAttribute('aria-label') ?? box.textContent!.trim().split(/\s/)[0] ?? '')
  const add = (o: HTMLOptionElement) => {
    const row = document.createElement('div'), name = document.createElement('span')
    row.className = 'drop-item'
    row.setAttribute('role', 'option')
    row.setAttribute('aria-selected', String(o.selected))
    name.textContent = o.dataset.short ?? o.textContent
    row.append(name)
    if (o.dataset.hint) { const h = document.createElement('small'); h.textContent = o.dataset.hint; row.append(h) }
    row.addEventListener('mousemove', () => at(items.findIndex(i => i.row === row), false))
    row.addEventListener('click', () => choose(sel, o))
    items.push({ o, row })
    return row
  }
  let grouped = false
  for (const child of sel.children) {
    if (child instanceof HTMLOptGroupElement) {
      const g = document.createElement('div'), head = document.createElement('div')
      g.setAttribute('role', 'group')
      g.setAttribute('aria-label', child.label)
      head.className = 'drop-head'
      head.textContent = child.label
      g.append(head, ...[...child.querySelectorAll('option')].map(add))
      el.append(g)
      grouped = true
    } else if (child instanceof HTMLOptionElement) {
      if (grouped) { el.append(document.createElement('hr')); grouped = false }
      el.append(add(child))
    }
  }
  if (!items.length) return
  let on = -1
  function at(i: number, scroll = true) {
    if (i === on || !items[i]) return
    items[on]?.row.classList.remove('on')
    on = i
    items[i]!.row.classList.add('on')
    if (scroll) items[i]!.row.scrollIntoView?.({ block: 'nearest' })
  }

  const close = popup(sel.closest<HTMLElement>('.settings, .ai-settings, .tfv, .app') ?? document.body, 0, 0, el, by => {
    box.classList.remove('open')
    open = null
    closed = { sel, by }
  })
  open = { sel, close }
  box.classList.add('open')
  // under its box, or over it where there is more room; as wide as the box at least
  const r = box.getBoundingClientRect(), below = innerHeight - r.bottom - GAP - EDGE, above = r.top - GAP - EDGE
  el.style.minWidth = `${Math.round(r.width)}px`
  const want = Math.min(TALLEST, el.scrollHeight + 2), up = below < want && above > below, h = Math.min(want, up ? above : below)
  el.style.maxHeight = `${Math.max(120, h)}px`
  el.style.top = `${Math.round(up ? r.top - GAP - el.offsetHeight : r.bottom + GAP)}px`
  el.style.left = `${Math.round(Math.max(EDGE, Math.min(r.left, innerWidth - el.offsetWidth - EDGE)))}px`
  el.classList.toggle('up', up)
  const now = Math.max(0, items.findIndex(i => i.o.selected))
  at(now, false)
  el.scrollTop = Math.max(0, items[now]!.row.offsetTop - el.clientHeight / 2)

  let typed = '', last = 0
  window.addEventListener('keydown', function onKey(e) {
    if (!el.isConnected) { window.removeEventListener('keydown', onKey, true); return }
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return
    const n = items.length
    if (e.key === 'ArrowDown') at(Math.min(n - 1, on + 1))
    else if (e.key === 'ArrowUp') at(Math.max(0, on - 1))
    else if (e.key === 'Home') at(0)
    else if (e.key === 'End') at(n - 1)
    else if (e.key === 'Enter' || (e.key === ' ' && !typed)) choose(sel, items[on]!.o)
    else if (e.key === 'Escape' || e.key === 'Tab') close()
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // letters typed quickly find an entry by its beginning
      const t = performance.now()
      typed = (t - last < 700 ? typed : '') + e.key.toLowerCase()
      last = t
      const text = (i: number) => items[i]!.row.firstChild!.textContent!.toLowerCase(), from = typed.length > 1 ? on : on + 1
      for (let k = 0; k < n; k++) if (text((from + k) % n).startsWith(typed)) { at((from + k) % n); break }
    } else { close(); return }
    e.preventDefault()
    e.stopPropagation()
  }, true)
}

/** Takes over every <select> of the page while `signal` lives. */
export function mountDropdowns(signal: AbortSignal): void {
  const boxOf = (t: EventTarget | null): HTMLSelectElement | null => {
    if (!(t instanceof Element)) return null
    const sel = t.closest('select') ?? t.closest('label.chip')?.querySelector('select') ?? null
    return sel && !sel.disabled && !sel.hidden && !sel.multiple ? sel : null
  }
  document.addEventListener('mousedown', e => {
    const sel = e.button === 0 ? boxOf(e.target) : null
    if (!sel) return
    e.preventDefault()
    if (closed?.sel === sel && closed.by === e) return
    show(sel)
  }, { signal, capture: true })
  // a click on the words beside a box would give the focus to it
  document.addEventListener('click', e => { if (boxOf(e.target)) e.preventDefault() }, { signal, capture: true })
  document.addEventListener('keydown', e => {
    const sel = e.target instanceof HTMLSelectElement ? boxOf(e.target) : null
    if (!sel || e.ctrlKey || e.metaKey || !['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    show(sel)
  }, { signal, capture: true })
  signal.addEventListener('abort', closePopup)
}
