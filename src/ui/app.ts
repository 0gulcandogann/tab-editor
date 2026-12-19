import { createStore, type Store } from '../core/store'
import { createScore } from '../core/model'
import { effectiveTimeSig, readingOrder } from '../core/order'
import { TUNINGS } from '../core/tuning'

/** Major key names for key signatures -7..7. */
const KEY_NAMES = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#']
import { handleKey, initialCursor, type Cursor, type KeyInput, type PendingDigit } from '../editor/keymap'
import { layoutTab } from '../render/tabLayout'
import { renderTabSvg } from '../render/tabSvg'
import { applyTheme, initialTheme, type Theme } from './theme'

const TOOLS: { key: string; label: string }[] = [
  { key: '=', label: 'longer' },
  { key: '-', label: 'shorter' },
  { key: '.', label: 'dot' },
  { key: 't', label: '3 triplet' },
  { key: 'p', label: 'PM' },
  { key: 'h', label: 'h/p' },
  { key: 's', label: '/ slide' },
  { key: 'b', label: 'b bend' },
  { key: 'v', label: '~ vib' },
  { key: 'x', label: 'x dead' },
  { key: 'l', label: '( ) tie' },
  { key: 'r', label: 'rest' },
]

const HINTS = '<span><kbd>0-9</kbd> fret</span><span><kbd>↑</kbd><kbd>↓</kbd> string</span><span><kbd>←</kbd><kbd>→</kbd> move</span><span><kbd>-</kbd><kbd>=</kbd> duration</span><span><kbd>P</kbd> palm mute</span><span><kbd>Ctrl</kbd>+<kbd>Z</kbd> undo</span>'

const DURATION_NAMES: Record<number, string> = { 1: '1/1', 2: '1/2', 4: '1/4', 8: '1/8', 16: '1/16', 32: '1/32', 64: '1/64' }

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export function mountApp(root: HTMLElement): { store: Store; destroy(): void } {
  const life = new AbortController()
  const signal = life.signal
  const store = createStore(createScore())
  let cursor: Cursor = initialCursor()
  let pending: PendingDigit | null = null
  let theme: Theme = initialTheme(localStorage)
  applyTheme(document.documentElement, theme, localStorage)

  root.innerHTML = `
  <div class="app">
    <header class="topbar">
      <span class="brand">tab<b>.editor</b></span><span class="file">untitled.tabe</span>
      <span class="spacer"></span>
      <label class="chip">tuning <select data-action="tuning">${Object.keys(TUNINGS).map(n => `<option>${esc(n)}</option>`).join('')}</select></label>
      <label class="chip">key <select data-action="key">${KEY_NAMES.map((n, i) => `<option value="${i - 7}">${esc(n)}</option>`).join('')}</select></label>
      <span class="chip">time <em data-role="time"></em></span>
      <button class="chip" disabled title="coming soon">Ctrl K commands</button>
      <button class="chip" data-action="theme" title="toggle theme"></button>
      <button class="btn" disabled title="coming soon">export</button>
    </header>
    <div class="body">
      <nav class="side"><div class="label">sections</div><div data-role="sections"></div></nav>
      <main class="main">
        <div class="toolbar"><span class="tool on" data-role="duration"></span>${TOOLS.map(t => `<button class="tool" data-key="${esc(t.key)}">${esc(t.label)}</button>`).join('')}</div>
        <div class="sechead"><b data-role="section-title"></b></div>
        <div class="editor" data-role="editor"></div>
      </main>
      <aside class="plugins">
        <div class="label">plugins</div>
        <div class="plug"><h4>▶ YouTube panel</h4><p>Video side by side, loop and slow down.</p></div>
        <div class="plug"><h4>◎ Tab from screenshot · AI</h4><p>Draft tab from an image.</p></div>
        <div class="plug"><h4>+ install plugin</h4><p>Community-made plugins.</p></div>
      </aside>
    </div>
    <footer class="status"><span class="pos"></span>${HINTS}</footer>
  </div>`

  const $ = <T extends Element>(sel: string) => root.querySelector(sel) as T
  const editor = $<HTMLElement>('[data-role="editor"]')
  const tuningSel = $<HTMLSelectElement>('select[data-action="tuning"]')
  const keySel = $<HTMLSelectElement>('select[data-action="key"]')
  const themeBtn = $<HTMLButtonElement>('[data-action="theme"]')

  function render() {
    const score = store.get()
    const refs = readingOrder(score)
    cursor = { ...cursor, ref: Math.max(0, Math.min(cursor.ref, refs.length - 1)) }
    const curRef = refs[cursor.ref]
    const curBeats = score.measures.find(m => m.id === curRef?.measureId)?.voices[0]?.beats.length ?? 1
    cursor = { ...cursor, beat: Math.max(0, Math.min(cursor.beat, curBeats - 1)), string: Math.max(0, Math.min(cursor.string, score.tuning.length - 1)) }
    const width = Math.max(320, editor.clientWidth || 900)
    editor.innerHTML = renderTabSvg(score, layoutTab(score, width), cursor)

    const ref = refs[cursor.ref]
    const placementId = ref?.placementId
    $<HTMLElement>('[data-role="sections"]').innerHTML = score.songOrder
      .map(p => {
        const sec = score.sections.find(s => s.id === p.sectionId)
        const name = sec ? esc(sec.name) : '?'
        return `<div class="sec${p.id === placementId ? ' on' : ''}">${name} <small>${sec?.measureIds.length ?? 0}${p.repeat > 1 ? ` ×${p.repeat}` : ''}</small></div>`
      })
      .join('') + '<div class="sec add" title="coming soon">+ add section</div>'
    const section = score.sections.find(s => s.id === ref?.sectionId)
    $<HTMLElement>('[data-role="section-title"]').textContent = section?.name ?? ''

    const ts = effectiveTimeSig(score, cursor.ref)
    $<HTMLElement>('[data-role="time"]').textContent = `${ts.num}/${ts.den}`
    const d = cursor.duration
    $<HTMLElement>('[data-role="duration"]').textContent = `♪ ${DURATION_NAMES[d.value]}${d.dots ? '.'.repeat(d.dots) : ''}${d.tuplet ? ' ×3' : ''}`
    const tuningName = Object.keys(TUNINGS).find(n => TUNINGS[n]!.join() === score.tuning.join())
    if (tuningName) tuningSel.value = tuningName
    keySel.value = String(score.keySignature)
    $<HTMLElement>('.status .pos').textContent = `bar ${cursor.ref + 1} · beat ${cursor.beat + 1} · string ${cursor.string + 1}`
    themeBtn.textContent = theme === 'dark' ? '☀' : '☾'
  }

  function runKey(k: KeyInput): boolean {
    const r = handleKey(store.get(), cursor, pending, k)
    if (!r.handled) return false
    cursor = r.cursor
    pending = r.pending
    if (r.edits.length) store.apply(r.edits, { mergeWithPrevious: r.mergeWithPrevious }) // store emits → render
    else render()
    return true
  }

  document.addEventListener('keydown', e => {
    const target = e.target
    if (target instanceof Element && target.closest('select, input, textarea, [contenteditable="true"]')) return
    const ctrl = e.ctrlKey || e.metaKey
    if (ctrl && !e.altKey) {
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); pending = null; store.undo(); return }
      if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); pending = null; store.redo(); return }
    }
    const handled = runKey({ key: e.key, ctrl, shift: e.shiftKey, alt: e.altKey, time: performance.now() })
    if (handled) e.preventDefault()
  }, { signal })

  root.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-key], [data-action="theme"]')
    if (!btn) return
    if (btn.dataset.action === 'theme') {
      theme = theme === 'dark' ? 'light' : 'dark'
      applyTheme(document.documentElement, theme, localStorage)
      render()
      return
    }
    runKey({ key: btn.dataset.key!, ctrl: false, shift: false, alt: false, time: performance.now() })
  }, { signal })

  // Keep focus off the buttons so Space/Enter never re-click them while typing tab.
  root.addEventListener('mousedown', e => {
    if ((e.target as Element).closest?.('[data-key], [data-action="theme"]')) e.preventDefault()
  }, { signal })

  keySel.addEventListener('change', () => {
    store.apply([{ type: 'setKeySignature', keySignature: Number(keySel.value) }])
    keySel.blur()
  }, { signal })

  tuningSel.addEventListener('change', () => {
    const tuning = TUNINGS[tuningSel.value]
    if (tuning) store.apply([{ type: 'setTuning', tuning }])
    tuningSel.blur()
  }, { signal })

  const unsubscribe = store.subscribe(render)
  signal.addEventListener('abort', unsubscribe)
  window.addEventListener('resize', render, { signal })
  render()
  return { store, destroy: () => life.abort() }
}
