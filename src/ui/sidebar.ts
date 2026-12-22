import { nextSectionName } from '../editor/selection'
import type { Edit } from '../core/edits'
import { newId, type Score } from '../core/model'
import { readingOrder } from '../core/order'
import type { Store } from '../core/store'

export interface SidebarDeps {
  store: Store
  getCursorRef(): number
  /** Moves the cursor to `ref`; `keepBeat` keeps the beat index (clamped by the app). */
  jumpTo(ref: number, keepBeat?: boolean): void
  signal: AbortSignal
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const LINK = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.8.8M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.8-.8"/></svg>'
const UNLINK = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M7.5 4.8l1.3-1.3a2.6 2.6 0 0 1 3.7 3.7l-1.3 1.3M8.5 11.2l-1.3 1.3a2.6 2.6 0 0 1-3.7-3.7l1.3-1.3M3 3l10 10"/></svg>'

/** The left sidebar: song order rows plus the add menu. */
export function mountSidebar(el: HTMLElement, deps: SidebarDeps): { render(): void } {
  const { store, signal } = deps
  let renaming: string | null = null
  let menuOpen = false
  let dragId: string | null = null

  const cursorPlacement = (score: Score) => readingOrder(score)[deps.getCursorRef()]?.placementId
  const firstRefOf = (score: Score, placementId: string) => readingOrder(score).findIndex(r => r.placementId === placementId)

  /** Applies edits; a refused edit (RangeError etc.) is ignored. */
  function tryApply(edits: Edit[]): boolean {
    try { store.apply(edits); return true } catch { return false }
  }

  /** Applies a structural edit and keeps the cursor on the same music (its placement and offset). */
  function applyKeepingCursor(edits: Edit[]) {
    const before = store.get()
    const ref = deps.getCursorRef()
    const cur = readingOrder(before)[ref]
    const offset = cur ? ref - firstRefOf(before, cur.placementId) : 0
    if (!tryApply(edits) || !cur) return
    const start = firstRefOf(store.get(), cur.placementId)
    if (start >= 0) deps.jumpTo(start + offset, true)
  }

  function render() {
    const score = store.get()
    const active = cursorPlacement(score)
    const only = score.songOrder.length === 1
    const rows = score.songOrder.map(p => {
      const sec = score.sections.find(s => s.id === p.sectionId)
      const name = sec?.name ?? '?'
      const linked = score.songOrder.filter(x => x.sectionId === p.sectionId).length > 1
      const nameHtml = renaming === p.id
        ? `<input data-role="rename" value="${esc(name)}" aria-label="section name"/>`
        : `<span class="sec-name" title="${esc(name)}">${esc(name)}</span>`
      const ops = [
        `<button data-op="repeat-dec" title="fewer repeats">−</button>`,
        `<button data-op="repeat-inc" title="more repeats">+</button>`,
        linked ? `<button data-op="unlink" title="unlink: make an independent copy" aria-label="unlink">${UNLINK}</button>` : '',
        only ? '' : `<button data-op="remove" title="remove from song">×</button>`,
      ].join('')
      return `<div class="sec${p.id === active ? ' on' : ''}" data-placement="${esc(p.id)}" draggable="true">`
        + `${nameHtml}${linked ? `<span class="sec-linked" title="linked">${LINK}</span>` : ''}`
        + `<small>${sec?.measureIds.length ?? 0}${p.repeat > 1 ? ` ×${p.repeat}` : ''}</small>`
        + `<span class="sec-ops">${ops}</span></div>`
    })
    const menu = menuOpen
      ? `<div class="add-menu"><button data-op="add-new">New section</button>${score.sections.map(s => `<button data-op="place" data-section="${esc(s.id)}">${esc(s.name)}</button>`).join('')}</div>`
      : ''
    el.innerHTML = rows.join('') + `<div class="sec add" role="button">+ add section</div>` + menu
    const input = el.querySelector<HTMLInputElement>('input[data-role="rename"]')
    if (input) { input.focus(); input.select() }
  }

  function commitRename(input: HTMLInputElement) {
    const placementId = renaming
    renaming = null
    const score = store.get()
    const p = score.songOrder.find(x => x.id === placementId)
    const sec = p && score.sections.find(s => s.id === p.sectionId)
    if (sec && input.value.trim() && input.value.trim() !== sec.name) tryApply([{ type: 'renameSection', sectionId: sec.id, name: input.value }])
    render()
  }

  el.addEventListener('click', e => {
    const t = e.target as HTMLElement
    const score = store.get()
    if (t.closest('.sec.add')) { menuOpen = !menuOpen; render(); return }
    const opEl = t.closest<HTMLElement>('[data-op]')
    const row = t.closest<HTMLElement>('.sec[data-placement]')
    const placementId = row?.dataset.placement
    const at = score.songOrder.findIndex(p => p.id === cursorPlacement(score)) + 1
    if (opEl) {
      const op = opEl.dataset.op
      if (op === 'add-new' || op === 'place') {
        menuOpen = false
        const pid = newId()
        let edit: Edit
        if (op === 'add-new') {
          edit = { type: 'addSection', sectionId: newId(), name: nextSectionName(score), measureId: newId(), placementId: pid, at }
        } else edit = { type: 'placeSection', sectionId: opEl.dataset.section!, placementId: pid, at }
        if (tryApply([edit])) deps.jumpTo(firstRefOf(store.get(), pid))
        else render()
        return
      }
      const p = score.songOrder.find(x => x.id === placementId)
      if (!p) return
      if (op === 'repeat-inc' && p.repeat < 16) tryApply([{ type: 'setRepeat', placementId: p.id, repeat: p.repeat + 1 }])
      if (op === 'repeat-dec' && p.repeat > 1) tryApply([{ type: 'setRepeat', placementId: p.id, repeat: p.repeat - 1 }])
      if (op === 'unlink') applyKeepingCursor([{ type: 'unlinkPlacement', placementId: p.id, sectionId: newId() }])
      if (op === 'remove') applyKeepingCursor([{ type: 'removePlacement', placementId: p.id }])
      return
    }
    if (placementId && t.closest('.sec-name')) {
      const ref = firstRefOf(score, placementId)
      if (ref >= 0) deps.jumpTo(ref)
    }
  }, { signal })

  el.addEventListener('dblclick', e => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('.sec[data-placement]')
    if (!row || !(e.target as HTMLElement).closest('.sec-name')) return
    renaming = row.dataset.placement!
    render()
  }, { signal })

  el.addEventListener('keydown', e => {
    const input = e.target as HTMLInputElement
    if (input.dataset?.role !== 'rename') return
    if (e.key === 'Enter') { e.preventDefault(); commitRename(input) }
    else if (e.key === 'Escape') { e.preventDefault(); renaming = null; render() }
  }, { signal })

  el.addEventListener('focusout', e => {
    const input = e.target as HTMLInputElement
    if (input.dataset?.role === 'rename' && renaming) commitRename(input)
  }, { signal })

  el.addEventListener('dragstart', e => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('.sec[data-placement]')
    dragId = row?.dataset.placement ?? null
    if (dragId) (e as DragEvent).dataTransfer?.setData('text/plain', dragId)
  }, { signal })
  el.addEventListener('dragover', e => {
    if (dragId && (e.target as HTMLElement).closest('.sec[data-placement]')) e.preventDefault()
  }, { signal })
  el.addEventListener('drop', e => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('.sec[data-placement]')
    if (!dragId || !row) return
    e.preventDefault()
    const to = store.get().songOrder.findIndex(p => p.id === row.dataset.placement)
    const id = dragId
    dragId = null
    if (to >= 0 && id !== row.dataset.placement) applyKeepingCursor([{ type: 'movePlacement', placementId: id, to }])
  }, { signal })
  el.addEventListener('dragend', () => { dragId = null }, { signal })

  return { render }
}
