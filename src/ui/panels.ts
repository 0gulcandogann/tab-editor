/**
 * The sections panel (left) and the plugins panel (right) can be resized by dragging their inner
 * edge, by the arrow keys on a focused edge, and reset with a double-click. Each can also be closed.
 * Widths and which panels are closed are remembered.
 */
export interface PanelWidths { left: number; right: number }
export type Side = keyof PanelWidths

export interface Panels {
  /** opens or closes a panel; returns whether it is open now */
  toggle(side: Side): boolean
  isOpen(side: Side): boolean
}

export const PANEL_LIMITS = { left: { min: 140, max: 420, def: 180 }, right: { min: 180, max: 520, def: 220 }, middleMin: 360 }
export const PANELS_KEY = 'tab-editor.panels'
const STEP = 16

const fit = (n: number, side: 'left' | 'right') => Math.min(PANEL_LIMITS[side].max, Math.max(PANEL_LIMITS[side].min, Math.round(n)))

/** Fits the widths to the limits and the available width (panels shrink toward their minimum first). */
export function clampWidths(w: PanelWidths, total: number): PanelWidths {
  let left = fit(w.left, 'left')
  let right = fit(w.right, 'right')
  let over = left + right + PANEL_LIMITS.middleMin - total
  if (over > 0) {
    // shrink both panels in proportion to the room each has above its minimum
    const spareL = left - PANEL_LIMITS.left.min, spareR = right - PANEL_LIMITS.right.min
    const fromR = Math.min(spareR, Math.max(over - spareL, Math.ceil(over * spareR / Math.max(1, spareL + spareR))))
    right -= fromR
    over -= fromR
    left -= Math.min(spareL, Math.max(0, over))
  }
  return { left, right }
}

export function loadWidths(storage: Pick<Storage, 'getItem'>): PanelWidths {
  const def = { left: PANEL_LIMITS.left.def, right: PANEL_LIMITS.right.def }
  try {
    const v = JSON.parse(storage.getItem(PANELS_KEY) ?? 'null') as Partial<PanelWidths> | null
    if (!v || typeof v !== 'object') return def
    return {
      left: typeof v.left === 'number' ? fit(v.left, 'left') : def.left,
      right: typeof v.right === 'number' ? fit(v.right, 'right') : def.right,
    }
  } catch {
    return def
  }
}

function loadClosed(storage: Pick<Storage, 'getItem'>): Record<Side, boolean> {
  try {
    const v = JSON.parse(storage.getItem(PANELS_KEY) ?? 'null') as { closed?: unknown } | null
    const list = Array.isArray(v?.closed) ? v.closed : []
    return { left: list.includes('left'), right: list.includes('right') }
  } catch {
    return { left: false, right: false }
  }
}

export function mountPanels(body: HTMLElement, deps: { storage: Storage; onResize(): void; signal: AbortSignal }): Panels {
  const { signal } = deps
  /** what the user chose; what is shown is this fitted to the window */
  let pref = loadWidths(deps.storage)
  const closed = loadClosed(deps.storage)
  let widths = pref
  let queued = false
  const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f: () => void) => setTimeout(f, 16)
  const total = () => body.clientWidth || Number.POSITIVE_INFINITY
  const apply = () => {
    // a closed panel takes no room, so it is left out of the sum
    const min = (side: Side) => (closed[side] ? PANEL_LIMITS[side].min : pref[side])
    const spare = (closed.left ? PANEL_LIMITS.left.min : 0) + (closed.right ? PANEL_LIMITS.right.min : 0)
    widths = clampWidths({ left: min('left'), right: min('right') }, total() + spare)
    for (const side of ['left', 'right'] as const) {
      if (closed[side]) widths[side] = 0
      const panel = body.querySelector<HTMLElement>(side === 'left' ? '.side' : '.plugins')
      if (panel) panel.hidden = closed[side]
      const edge = body.querySelector<HTMLElement>(`.resizer[data-side="${side}"]`)
      if (edge) edge.hidden = closed[side]
    }
    body.style.setProperty('--left', `${widths.left}px`)
    body.style.setProperty('--right', `${widths.right}px`)
    if (!queued) {
      queued = true
      raf(() => { queued = false; if (!signal.aborted) deps.onResize() })
    }
  }
  const save = () => { try { deps.storage.setItem(PANELS_KEY, JSON.stringify({ ...pref, ...(closed.left || closed.right ? { closed: (['left', 'right'] as const).filter(s => closed[s]) } : {}) })) } catch { /* storage full or blocked */ } }
  const set = (side: 'left' | 'right', w: number) => { pref = { ...pref, [side]: fit(w, side) }; apply() }

  for (const side of ['left', 'right'] as const) {
    const h = document.createElement('div')
    h.className = 'resizer'
    h.dataset.side = side
    h.tabIndex = 0
    h.setAttribute('role', 'separator')
    h.setAttribute('aria-orientation', 'vertical')
    h.setAttribute('aria-label', side === 'left' ? 'Resize the sections panel' : 'Resize the plugins panel')
    h.title = 'Drag to resize · double-click to reset'
    body.append(h)
    // the right panel grows when its edge moves left
    const sign = side === 'left' ? 1 : -1
    let start: { x: number; w: number } | null = null
    h.addEventListener('pointerdown', e => {
      start = { x: e.clientX, w: widths[side] }
      h.classList.add('dragging')
      h.setPointerCapture?.((e as PointerEvent).pointerId)
      e.preventDefault()
    }, { signal })
    h.addEventListener('pointermove', e => {
      if (!start) return
      set(side, start.w + sign * (e.clientX - start.x))
    }, { signal })
    const end = () => {
      if (!start) return
      start = null
      h.classList.remove('dragging')
      save()
    }
    h.addEventListener('pointerup', end, { signal })
    h.addEventListener('pointercancel', end, { signal })
    h.addEventListener('dblclick', () => {
      set(side, PANEL_LIMITS[side].def)
      save()
    }, { signal })
    h.addEventListener('keydown', e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      e.stopPropagation() // the editor must not move its cursor
      const dir = e.key === 'ArrowRight' ? 1 : -1
      set(side, widths[side] + sign * dir * STEP)
      save()
    }, { signal })
  }
  window.addEventListener('resize', apply, { signal })
  apply()
  return {
    toggle(side) {
      closed[side] = !closed[side]
      apply()
      save()
      return !closed[side]
    },
    isOpen: side => !closed[side],
  }
}
