import { collapse, copySelection, deleteSelectionEdits, pasteEdits, selectedRange } from '../editor/selection'
import { beatAt, beatRange, clearBeats, copyBeats, pasteBeats, setFret, setValue, targets } from '../editor/beats'
import { mountScorePointer } from './scorePointer'
import { closePopup, openFrets, openMenu, type MenuItem } from './scoreMenu'
import { createStore, type Store } from '../core/store'
import { createScore, newId, type Beat, type Duration, type DurationValue, type Measure, type Note, type Score } from '../core/model'
import { FormatError, parseScore, serializeScore } from '../core/format'
import { bendLabel, MAX_FRET, stringsNeeded, whammyLabel, type Edit } from '../core/edits'
import { AUTOSAVE_MS, debounce, memoryAutosave, type Autosave } from '../io/autosave'
import { browserFileIO, type FileIO, type FileRef } from '../io/files'
import { effectiveTimeSig, readingOrder } from '../core/order'
import { TUNINGS } from '../core/tuning'
import { forgetTuning, keepTuning, nameOfTuning, OWN, ownTunings, sameTuning, spellTuning, tuningByName, tuningOptions } from './tunings'
import { openTuning } from './tuningDialog'
import { mountSidebar } from './sidebar'
import { handleKey, initialCursor, type Cursor, type KeyInput, type PendingDigit } from '../editor/keymap'
import { layoutTab, tabTop, type TabLayout } from '../render/tabLayout'
import { drawTab } from '../render/tabSvg'
import { IMPORT_TYPES } from '../import/read'
import { addTo } from '../import/song'
import type { FetchPage } from '../io/fetchPage'
import { openImport } from './importDialog'
import type { Updater } from '../io/updates'
import { mountUpdates, type UpdateBar } from './updateBar'
import { standaloneSvg, svgToPng, systemSvgs } from '../render/exportSvg'
import { ICONS, noteIcon, TOOL_ICONS } from './icons'
import { applyTheme, onSystemTheme, themeChoice, type ThemeChoice } from './theme'
import { createHistory, memoryHistory, type HistoryStore } from '../io/history'
import { openSettings, type Page } from './settings'
import { mountDropdowns } from './dropdown'
import { mountPalette } from './palette'
import { mountPanels, type Side } from './panels'
import { createPluginHost, keyName } from '../plugins/host'
import type { AiAccess, Plugin, EditorAccess } from '../plugins/api'

/** Time signatures offered in the top bar. */
const TIME_PRESETS = ['2/4', '3/4', '4/4', '5/4', '6/4', '3/8', '5/8', '6/8', '7/8', '9/8', '12/8']
/** Major key names for key signatures -7..7. */
const KEY_NAMES = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#']

/** The tools, in groups: length, tie and rest, the common techniques, the rarer ones, how a note sounds. */
const TOOLS: { key: string; label: string; name: string }[][] = [
  [
    { key: '=', label: 'longer', name: 'Longer note' },
    { key: '-', label: 'shorter', name: 'Shorter note' },
    { key: '.', label: 'dot', name: 'Dotted note' },
    { key: 't', label: 'triplet', name: 'Triplet' },
  ],
  [
    { key: 'l', label: 'tie', name: 'Tie to the previous note' },
    { key: 'r', label: 'rest', name: 'Rest' },
  ],
  [
    { key: 'p', label: 'PM', name: 'Palm mute' },
    { key: 'h', label: 'h/p', name: 'Hammer-on or pull-off' },
    { key: 's', label: 'slide', name: 'Slide' },
    { key: 'b', label: 'bend', name: 'Bend: press again for another amount' },
    { key: 'v', label: 'vib', name: 'Vibrato' },
  ],
  [
    { key: 'a', label: 'grace', name: 'Grace note: type its fret; again for a slide' },
    { key: 'shift+v', label: 'trill', name: 'Trill: type the other fret' },
    { key: 'shift+h', label: 'tap', name: 'Tapping' },
    { key: 'm', label: 'tremolo', name: 'Tremolo picking: press again for another speed' },
    { key: 'w', label: 'bar', name: 'Whammy bar: press again for another move' },
  ],
  [
    { key: 'x', label: 'dead', name: 'Dead note' },
    { key: 'g', label: 'ghost', name: 'Ghost note' },
    { key: 'i', label: 'let ring', name: 'Let ring' },
    { key: 'n', label: 'N.H.', name: 'Natural harmonic' },
    { key: 'shift+n', label: 'P.H.', name: 'Pinch harmonic' },
  ],
]
/** What the note and the beat under the cursor have, by tool. */
const toolsOn = (note: Note | undefined, beat: Beat | undefined, d: Duration): Record<string, boolean> => ({
  '.': d.dots > 0, t: !!d.tuplet, p: !!beat?.palmMute, r: !!beat?.rest,
  h: !!note?.hammerPull, s: !!(note?.slide || note?.slideIn), b: !!note?.bend, v: !!note?.vibrato,
  x: !!note?.dead, g: !!note?.ghost, i: !!note?.letRing, n: !!note?.harmonic, l: !!note?.tieFromPrev,
  'shift+v': !!note?.trill, a: !!note?.grace, 'shift+h': !!note?.tap, 'shift+n': !!note?.pinch, m: !!beat?.tremolo, w: !!beat?.whammy,
})

/** 'shift+h' → 'Shift+H' */
const keyText = (key: string) => key.replace(/^shift\+/, 'Shift+').replace(/.$/, c => c.toUpperCase())

const HINTS = '<span><kbd>0-9</kbd> fret</span><span><kbd>↑</kbd><kbd>↓</kbd> string</span><span><kbd>←</kbd><kbd>→</kbd> move</span><span><kbd>-</kbd><kbd>=</kbd> duration</span><span><kbd>P</kbd> palm mute</span><span><kbd>Ctrl</kbd>+<kbd>Z</kbd> undo</span>'

const DURATION_NAMES: Record<number, string> = { 1: '1/1', 2: '1/2', 4: '1/4', 8: '1/8', 16: '1/16', 32: '1/32', 64: '1/64' }

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** What the desktop app adds: the window title and a say in closing the window. */
export interface DesktopHooks {
  setTitle(title: string): void
  /** fn returns false to keep the window open */
  onCloseRequested(fn: () => boolean | Promise<boolean>): void
}

export interface AppDeps {
  /** the song to start with (the restored autosave); a new song by default */
  initial?: Score
  autosave?: Autosave
  files?: FileIO
  confirm?: (message: string) => boolean
  /** shown once on start (e.g. the last session could not be restored) */
  notice?: string
  /** plugins to activate (main.ts passes the built-in ones) */
  plugins?: Plugin[]
  /** only in the desktop app */
  desktop?: DesktopHooks
  /** the installed version, when the app knows better than the page (desktop app) */
  version?: string
  /** where earlier versions of songs are kept */
  history?: HistoryStore
  /** finds and installs newer versions (desktop app only) */
  updater?: Updater
  /** gets a page from a link (desktop app only) */
  fetchPage?: FetchPage
  /** the user's AI, for built-in plugins (desktop app only) */
  ai?: AiAccess
  /** the file the restored song belongs to, and whether it had unsaved edits (desktop app) */
  lastFile?: FileState
  /** told whenever the file name, the file or the saved state changes */
  onFileState?(state: FileState): void
}

/** Which file the song is in, and whether it has changes not yet saved there. */
export interface FileState { name: string; handle?: FileRef; dirty: boolean }

export interface App {
  store: Store
  destroy(): void
  /** resolves when the plugins have started */
  ready: Promise<void>
  /** opens a song's text as if it was picked with Open… (a .tabe, or a file a plugin imports) */
  openText(name: string, text: string, handle?: FileRef, opts?: { ask?: boolean }): Promise<void>
  /** shows a short message */
  notify(message: string): void
}

export const UNTITLED = 'untitled.tabe'
const PASTE_WAIT_MS = 250
const NEW_TUNING = 'tab-editor.new-tuning'
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const TOAST_MS = 6000

/** A window with its side panel marked; the mark is filled while the panel is open. */
const panelButton = (side: Side) => `<button class="paneltoggle" data-panel-toggle="${side}" aria-label="${side === 'left' ? 'Sections' : 'Plugins'} panel">
        <svg viewBox="0 0 18 14" width="18" height="14" aria-hidden="true"><rect x="0.75" y="0.75" width="16.5" height="12.5" rx="3"/><rect class="mark" x="${side === 'left' ? 3.25 : 10.75}" y="3.25" width="4" height="7.5" rx="1"/></svg></button>`

export function mountApp(root: HTMLElement, deps: AppDeps = {}): App {
  const life = new AbortController()
  const signal = life.signal
  const store = createStore(deps.initial ?? createScore())
  const autosave = deps.autosave ?? memoryAutosave()
  const files = deps.files ?? browserFileIO()
  const confirmFn = deps.confirm ?? ((m: string) => window.confirm(m))
  // a restored session belongs to the file it was last saved to, if any; otherwise it is in no file yet and counts as unsaved
  const last = deps.initial !== undefined ? deps.lastFile : undefined
  let fileName = last?.name ?? UNTITLED
  let fileHandle: FileRef | undefined = last?.handle
  let dirty = last ? last.dirty : deps.initial !== undefined
  let lastFileKey = ''
  /** set while a song is loaded, so the reset does not count as a change */
  let loading = false
  let cursor: Cursor = initialCursor()
  let pending: PendingDigit | null = null
  applyTheme(document.documentElement, themeChoice(localStorage), localStorage)

  root.innerHTML = `
  <div class="app">
    <header class="topbar">
      ${panelButton('left')}
      <span class="brand">tab<b>.editor</b></span>
      <span class="filewrap"><button class="file" data-action="file" title="file"></button>
        <div class="file-menu" hidden>
          <button data-op="new">New</button>
          <button data-op="open">Open… <kbd>Ctrl+O</kbd></button>
          <button data-op="import">Import… <kbd>Ctrl+I</kbd></button>
          <hr>
          <button data-op="save">Save <kbd>Ctrl+S</kbd></button>
          <button data-op="save-as">Save as… <kbd>Ctrl+Shift+S</kbd></button>
          <hr>
          <button data-op="history">Earlier versions…</button>
          <button data-op="settings">Settings… <kbd>Ctrl+,</kbd></button>
        </div></span>
      <span class="spacer"></span>
      <label class="chip"><span class="word">tuning</span> <select data-action="tuning"></select></label>
      <label class="chip"><span class="word">key</span> <select data-action="key">${KEY_NAMES.map((n, i) => `<option value="${i - 7}"${i === 7 ? '' : ` data-hint="${Math.abs(i - 7)} ${i > 7 ? '♯' : '♭'}"`}>${esc(n)}</option>`).join('')}</select></label>
      <label class="chip" data-role="time-chip"><span class="word">time</span> <select data-action="time"></select></label>
      <button class="chip" data-action="palette" title="commands (Ctrl+K)">Ctrl K <span class="word">commands</span></button>
      <button class="chip gear" data-action="settings" title="settings (Ctrl+,)" aria-label="Settings">${ICONS.settings}</button>
      <span class="exportwrap"><button class="btn" data-action="export">export</button>
        <div class="export-menu" hidden>
          <button data-op="svg">SVG image</button>
          <button data-op="png">PNG image</button>
          <button data-op="print">Print… <kbd>Ctrl+P</kbd></button>
        </div></span>
      ${panelButton('right')}
    </header>
    <div class="body">
      <nav class="side"><div class="label">sections</div><div data-role="sections"></div></nav>
      <main class="main">
        <div class="toolbar">${TOOLS.map((g, i) => `<div class="tools">${i ? '' : '<span class="tool on" data-role="duration" title="Length of the notes you write"></span>'}${g.map(t => `<button class="tool" data-key="${esc(t.key)}" title="${esc(t.name)} (${esc(keyText(t.key))})">${TOOL_ICONS[t.key] ?? ''}<span>${esc(t.label)}</span></button>`).join('')}</div>`).join('')}</div>
        <div class="scroll"><div class="editor" data-role="editor"></div></div>
      </main>
      <aside class="plugins">
        <div class="label">plugins</div>
        <div data-role="panels"></div>
      </aside>
    </div>
    <footer class="status"><span class="pos"></span>${HINTS}</footer>
    <div class="update" role="status" hidden></div>
  </div>`

  const $ = <T extends Element>(sel: string) => root.querySelector(sel) as T
  const editor = $<HTMLElement>('[data-role="editor"]')
  const tuningSel = $<HTMLSelectElement>('select[data-action="tuning"]')
  const keySel = $<HTMLSelectElement>('select[data-action="key"]')
  const timeSel = $<HTMLSelectElement>('select[data-action="time"]')
  const sidebar = mountSidebar($<HTMLElement>('[data-role="sections"]'), {
    store,
    getCursorRef: () => cursor.ref,
    jumpTo: (ref, keepBeat) => { pending = null; cursor = { ...collapse(cursor), ref, beat: keepBeat ? cursor.beat : 0 }; aim = !keepBeat; render() },
    signal,
  })

  mountDropdowns(signal)

  // ---- plugins ----
  let lastSelKey = ''
  let lastTitle = ''
  /** the cursor, for plugins and imports */
  const editorAccess: EditorAccess = {
    cursorSection() {
      const ref = readingOrder(store.get())[cursor.ref]
      return ref ? { sectionId: ref.sectionId, placementId: ref.placementId } : null
    },
    reveal(sectionId) {
      const ref = readingOrder(store.get()).findIndex(r => r.sectionId === sectionId)
      if (ref < 0) return
      pending = null
      cursor = { ...collapse(cursor), ref, beat: 0 }
      aim = true
      render()
    },
  }
  const host = createPluginHost({
    store,
    getSelection() {
      const sel = selectedRange(cursor)
      if (!sel) return null
      return { measureIds: readingOrder(store.get()).slice(sel.from, sel.to + 1).map(r => r.measureId) }
    },
    editor: editorAccess,
    ai: deps.ai,
    report(name, err) {
      console.warn(`tab.editor: plugin ${name} failed`, err)
      toast(`${name}: ${errText(err)}`)
    },
    notify: message => toast(message),
  })
  const palette = mountPalette(root.querySelector('.app')!, {
    list: () => host.commands(),
    run: id => { void host.runCommand(id) },
  }, signal)

  /** the layout on screen, for mouse clicks */
  let layout: TabLayout | null = null
  const main = $<HTMLElement>('.scroll')
  /** the bar the page last followed the cursor to; `aim` asks for its line at the top */
  let shownRef = 0
  /** where the tab of the cursor's line was: when a line above or this one needs more room, it stays under the eyes */
  let tabWas: { ref: number; y: number } | null = null
  let aim = false
  /** Scrolls so that the cursor's line is in view: just enough, or to the top of the page. */
  function followCursor(toTop: boolean) {
    const svg = editor.querySelector('svg.tab'), sys = layout?.systems.find(s => s.measures.some(m => m.ref === cursor.ref))
    if (!svg || !sys) return
    const view = main.getBoundingClientRect(), top = svg.getBoundingClientRect().top + sys.y - view.top - 16
    const under = top + 16 + sys.height + 16 - view.height
    if ((toTop || top < 0) && sys === layout!.systems[0]) main.scrollTop = 0
    else if (toTop || top < 0) main.scrollTop += top
    else if (under > 0) main.scrollTop += Math.min(under, top) // a line taller than the page shows from its top
  }
  let listed = ''
  /** The tuning list, with the song's tuning chosen; one without a name is shown by its notes. */
  function showTuning(tuning: number[]) {
    const name = nameOfTuning(localStorage, tuning), key = `${name ?? tuning.join()} ${ownTunings(localStorage).map(o => o.name).join()}`
    if (key !== listed) {
      listed = key
      const option = (value: string, text: string) => { const o = document.createElement('option'); o.value = value; o.textContent = text; return o }
      tuningSel.replaceChildren(...(name ? [] : [option('', spellTuning(tuning))]), ...tuningOptions(localStorage), option(OWN, 'Your own…'))
    }
    tuningSel.value = name ?? ''
  }
  function render() {
    const score = store.get()
    const refs = readingOrder(score)
    cursor = { ...cursor, ref: Math.max(0, Math.min(cursor.ref, refs.length - 1)) }
    // a selection whose anchor no longer exists (after undo, say) is dropped
    if (cursor.anchor !== undefined && cursor.anchor > refs.length - 1) cursor = collapse(cursor)
    if (cursor.from && !beatAt(score, cursor.from)) cursor = collapse(cursor)
    const curRef = refs[cursor.ref]
    const curBeats = score.measures.find(m => m.id === curRef?.measureId)?.voices[0]?.beats.length ?? 1
    cursor = { ...cursor, beat: Math.max(0, Math.min(cursor.beat, curBeats - 1)), string: Math.max(0, Math.min(cursor.string, score.tuning.length - 1)) }
    const width = Math.max(320, editor.clientWidth || 900)
    layout = layoutTab(score, width, { slots: true })
    drawTab(editor, score, layout, cursor)
    const line = layout.systems.find(s => s.measures.some(m => m.ref === cursor.ref)), tabNow = line && { ref: line.measures[0]!.ref, y: tabTop(line) }
    if (tabNow && tabWas?.ref === tabNow.ref && main.scrollTop > 0) main.scrollTop += tabNow.y - tabWas.y
    tabWas = tabNow ?? null

    const ref = refs[cursor.ref]
    sidebar.render()

    const ts = effectiveTimeSig(score, cursor.ref)
    const tsText = `${ts.num}/${ts.den}`
    const options = TIME_PRESETS.includes(tsText) ? TIME_PRESETS : [...TIME_PRESETS, tsText]
    timeSel.innerHTML = options.map(o => `<option value="${o}">${o}</option>`).join('') + '<option value="other">other…</option>'
    timeSel.value = tsText
    const d = cursor.duration
    const curBeat = score.measures.find(m => m.id === curRef?.measureId)?.voices[0]?.beats[cursor.beat]
    const curNote = curBeat?.notes.find(n => n.string === cursor.string), has = toolsOn(curNote, curBeat, d)
    for (const b of root.querySelectorAll<HTMLElement>('.toolbar [data-key]')) if (b.dataset.key! in has) b.setAttribute('aria-pressed', String(has[b.dataset.key!]))
    $<HTMLElement>('.toolbar [data-key="b"] span').textContent = curNote?.bend ? bendLabel(curNote.bend.semitones) : 'bend'
    $<HTMLElement>('.toolbar [data-key="w"] span').textContent = curBeat?.whammy ? whammyLabel(curBeat.whammy.semitones) : 'bar'
    $<HTMLElement>('[data-role=\"duration\"]').innerHTML = `${noteIcon(d.value)}<span>${DURATION_NAMES[d.value]}${d.dots ? '.'.repeat(d.dots) : ''}${d.tuplet ? ' ×3' : ''}</span>`
    showTuning(score.tuning)
    keySel.value = String(score.keySignature)
    const sel = selectedRange(cursor), beats = beatRange(cursor) ? targets(score, cursor).length : 0
    $<HTMLElement>('.status .pos').textContent = `bar ${cursor.ref + 1} · beat ${cursor.beat + 1} · string ${cursor.string + 1}` +
      (sel ? ` · ${sel.to - sel.from + 1} bar${sel.to > sel.from ? 's' : ''} selected` : beats ? ` · ${beats} beat${beats > 1 ? 's' : ''} selected` : '') +
      (pending?.into && pending.digit < 0 ? ` · type the fret of the ${pending.into === 'grace' ? 'grace note' : 'trill'}` : '')
    const shown = document.createElement('span')
    shown.textContent = fileName
    fileBtn.replaceChildren(shown, dirty ? ' •' : '')
    fileBtn.title = dirty ? `${fileName} (not saved)` : fileName
    const title = `${fileName}${dirty ? ' •' : ''} — tab.editor`
    if (deps.desktop && title !== lastTitle) { lastTitle = title; deps.desktop.setTitle(title) }
    const fileKey = JSON.stringify([fileName, fileHandle && 'path' in fileHandle ? fileHandle.path : !!fileHandle, dirty])
    if (deps.onFileState && fileKey !== lastFileKey) { lastFileKey = fileKey; deps.onFileState({ name: fileName, handle: fileHandle, dirty }) }
    if (aim || cursor.ref !== shownRef) followCursor(aim)
    shownRef = cursor.ref
    aim = false
    // tell plugins only once the page shows the new selection
    const selKey = sel ? `${sel.from}-${sel.to}` : ''
    if (selKey !== lastSelKey) { lastSelKey = selKey; host.emit('selectionChanged') }
  }

  // ---- files ----
  const fileBtn = $<HTMLButtonElement>('[data-action="file"]')
  const fileMenu = $<HTMLElement>('.file-menu')
  let toastTimer: ReturnType<typeof setTimeout> | undefined
  function toast(message: string) {
    root.querySelector('.toast')?.remove()
    const el = document.createElement('div')
    el.className = 'toast'
    el.setAttribute('role', 'alert')
    el.textContent = message
    root.querySelector('.app')!.append(el)
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => el.remove(), TOAST_MS)
  }

  // ---- earlier versions ----
  const pathOf = (h?: FileRef) => (h && 'path' in h ? h.path : null)
  const history = createHistory(deps.history ?? memoryHistory(), { storage: localStorage, newId })
  const keep = (reason: 'edit' | 'save' | 'before', text = serializeScore(store.get())) => history.keep(text, store.get().measures.length, reason)
  /** Puts an earlier version in place of the song, as a change that can be undone. */
  function goBack(score: Score) {
    keep('before')
    pending = null
    cursor = { ...initialCursor(), duration: cursor.duration }
    aim = true
    store.commit(score)
    toast('This is the earlier version. Ctrl+Z brings the other one back.')
  }

  /** Replaces the song: history, cursor and selection start over. */
  function load(score: Score, name: string, handle?: FileRef) {
    keep('before')
    loading = true
    cursor = { ...initialCursor(), duration: cursor.duration }
    aim = true
    pending = null
    store.reset(score)
    loading = false
    fileName = name
    fileHandle = handle
    dirty = false
    const path = pathOf(handle)
    history.opened(path, serializeScore(score))
    if (path) keep('edit')
    render()
  }
  const mayDiscard = () => !dirty || confirmFn(`Discard unsaved changes to ${fileName}?`)

  async function openFile() {
    if (!mayDiscard()) return
    let opened
    try { opened = await files.open(host.importers().flatMap(i => i.extensions)) } catch (e) { toast(`Could not open: ${errText(e)}`); return }
    if (!opened) return
    await openText(opened.name, opened.text, opened.handle)
  }

  async function openText(name: string, text: string, handle?: FileRef, opts: { ask?: boolean } = {}) {
    if (opts.ask && !mayDiscard()) return
    const opened = { name, text, handle }
    const importers = host.importers()
    const lower = opened.name.toLowerCase()
    const importer = lower.endsWith('.tabe') ? undefined : importers.find(i => i.extensions.some(x => lower.endsWith(x)))
    let score: Score
    try {
      const got = importer ? await host.runImporter(importer.id, opened.text) : parseScore(opened.text)
      if (!got) return // the plugin failed and was reported
      score = got
    } catch (e) {
      if (!importer && !(e instanceof FormatError)) throw e
      toast(`Could not open ${opened.name}: ${errText(e)}`)
      return
    }
    if (!importer) { load(score, opened.name, opened.handle); return }
    // an imported song is not a .tabe file yet: it gets a .tabe name and counts as unsaved
    load(score, opened.name.replace(/\.[^.]*$/, '') + '.tabe')
    dirty = true
    render()
  }

  async function saveFile(asNew: boolean) {
    let r
    try { r = await files.save(serializeScore(store.get()), fileName, asNew ? undefined : fileHandle) } catch (e) {
      toast(`Could not save: ${errText(e)}`)
      return
    }
    if (!r) return
    fileName = r.name
    fileHandle = r.handle
    dirty = false
    history.saved(pathOf(fileHandle))
    keep('save')
    render()
  }

  function newSong() {
    if (!mayDiscard()) return
    load(createScore({ tuning: tuningByName(localStorage, newTuning())! }), UNTITLED)
  }

  /** Text tab, a link or a Guitar Pro file, as a new song or as parts of this one. */
  function showImport(file?: File) {
    pending = null
    openImport(root.querySelector<HTMLElement>('.app')!, {
      ...(deps.fetchPage ? { fetchPage: deps.fetchPage } : {}),
      tuning: () => ({ tuning: store.get().tuning, capo: store.get().capo }),
      open(score, name) {
        if (!mayDiscard()) return false
        load(score, `${name.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Tab'}.tabe`)
        dirty = true
        render()
        return true
      },
      add(score) {
        const at = editorAccess.cursorSection()?.placementId ?? null
        store.commit(addTo(store.get(), score, at))
        editorAccess.reveal(score.songOrder[0]!.sectionId)
        return true
      },
    }, file)
  }
  const importable = (f: File | undefined) => !!f && IMPORT_TYPES.some(t => f.name.toLowerCase().endsWith(t))
  document.addEventListener('dragover', e => { if (!e.defaultPrevented && e.dataTransfer?.types.includes('Files')) e.preventDefault() }, { signal })
  document.addEventListener('drop', e => {
    const f = e.dataTransfer?.files[0]
    if (e.defaultPrevented || !f) return
    e.preventDefault() // else the browser would leave the page and show the file
    if (importable(f)) showImport(f)
    else toast(`${f.name} cannot be opened here. Drop a Guitar Pro or text file.`)
  }, { signal })

  // ---- settings ----
  const newTuning = () => { const n = localStorage.getItem(NEW_TUNING) ?? ''; return tuningByName(localStorage, n) ? n : 'Standard E' }
  const setTheme = (choice: ThemeChoice) => { applyTheme(document.documentElement, choice, localStorage) }
  onSystemTheme(localStorage, () => setTheme('system'), signal)
  let updates: UpdateBar | undefined
  function showSettings(page?: Page) {
    pending = null
    openSettings(root.querySelector<HTMLElement>('.app')!, {
      version: deps.version ?? __APP_VERSION__, theme: () => themeChoice(localStorage), setTheme,
      newTuning, setNewTuning: n => localStorage.setItem(NEW_TUNING, n),
      history, restore: goBack, songName: () => fileName.replace(/\.tabe$/i, ''),
      ...(updates ? { updates } : {}), ...(deps.ai ? { ai: deps.ai } : {}),
    }, page)
  }

  function fileOp(op: string | undefined) {
    fileMenu.hidden = true
    if (op === 'new') newSong()
    else if (op === 'open') void openFile()
    else if (op === 'import') showImport()
    else if (op === 'save') void saveFile(false)
    else if (op === 'save-as') void saveFile(true)
    else if (op === 'history') showSettings('history')
    else if (op === 'settings') showSettings()
  }
  fileBtn.addEventListener('click', () => { fileMenu.hidden = !fileMenu.hidden }, { signal })
  fileMenu.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-op]')
    if (b) fileOp(b.dataset.op)
  }, { signal })
  document.addEventListener('mousedown', e => {
    if (!fileMenu.hidden && !(e.target as Element).closest?.('.filewrap')) fileMenu.hidden = true
  }, { signal })

  // ---- export ----
  const exportBtn = $<HTMLButtonElement>('[data-action="export"]')
  const exportMenu = $<HTMLElement>('.export-menu')
  const baseName = () => fileName.replace(/\.tabe$/i, '') || 'score'
  async function exportAs(op: string | undefined) {
    exportMenu.hidden = true
    if (op === 'print') { window.print(); return }
    if (op?.startsWith('plugin:')) {
      const x = host.exporters().find(e => e.id === op.slice('plugin:'.length))
      const blob = x && await host.runExporter(x.id)
      try {
        if (x && blob) await files.download(blob, `${baseName()}${x.extension}`)
      } catch (e) {
        toast(`Could not export: ${errText(e)}`)
      }
      return
    }
    if (op !== 'svg' && op !== 'png') return
    const svg = standaloneSvg(store.get())
    try {
      if (op === 'svg') await files.download(new Blob([svg], { type: 'image/svg+xml' }), `${baseName()}.svg`)
      else await files.download(await svgToPng(svg), `${baseName()}.png`)
    } catch (e) {
      toast(`Could not export: ${errText(e)}`)
    }
  }
  exportBtn.addEventListener('click', () => { exportMenu.hidden = !exportMenu.hidden; fileMenu.hidden = true }, { signal })
  exportMenu.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-op]')
    if (b) void exportAs(b.dataset.op)
  }, { signal })
  document.addEventListener('mousedown', e => {
    if (!exportMenu.hidden && !(e.target as Element).closest?.('.exportwrap')) exportMenu.hidden = true
  }, { signal })

  // ---- autosave ----
  let warned = false
  const saveNow = debounce(() => {
    const text = serializeScore(store.get())
    keep('edit', text)
    autosave.save(text).then(() => { warned = false }, e => {
      if (warned) return
      warned = true
      console.warn('tab.editor: autosave failed', e)
      toast("Autosave isn't working right now. Save your song with Ctrl+S.")
    })
  }, AUTOSAVE_MS)
  window.addEventListener('pagehide', () => saveNow.flush(), { signal })

  /** What Ctrl+C / Ctrl+X took, kept inside the app: whole bars, or beats. */
  let clipboard: { bars: Measure[] } | { beats: Beat[] } | null = null
  /** the last beats pasted: pasting again without doing anything else goes on behind them */
  let pasted: { score: Score; ref: number; beat: number } | null = null
  /** true while an edit runs that says itself what is selected afterwards; after any other change nothing is */
  let keeping = false
  function applyKeeping(edits: Edit[], opts?: { mergeWithPrevious?: boolean }) { keeping = true; try { store.apply(edits, opts) } finally { keeping = false } }
  /** Applies edits and moves the cursor; an edit that cannot be done changes nothing. */
  function edit(edits: Edit[], to: Cursor, opts?: { mergeWithPrevious?: boolean }): boolean {
    const back = cursor
    pending = null
    cursor = to
    if (!edits.length) { render(); return true }
    try { applyKeeping(edits, opts); return true } catch (err) { cursor = back; if (err instanceof RangeError) return false; throw err }
  }
  function clipboardKey(k: 'c' | 'x' | 'v') {
    const score = store.get()
    if (k === 'v') {
      if (!clipboard) return
      const need = stringsNeeded('bars' in clipboard ? clipboard.bars.flatMap(m => m.voices.flatMap(v => v.beats)) : clipboard.beats)
      if (need > score.tuning.length) { toast(`The copied notes need ${need} strings; this song has ${score.tuning.length}.`); return }
      if ('bars' in clipboard) { const r = pasteEdits(score, cursor, clipboard.bars, newId()); if (r) edit(r.edits, r.cursor); return }
      const again = pasted?.score === score && pasted.ref === cursor.ref && pasted.beat === cursor.beat && !beatRange(cursor) && !selectedRange(cursor)
      const r = pasteBeats(score, cursor, clipboard.beats, again)
      if (r && edit(r.edits, r.cursor)) pasted = { score: store.get(), ref: cursor.ref, beat: cursor.beat }
      return
    }
    // with nothing selected it is the chord under the cursor
    if (!selectedRange(cursor)) {
      clipboard = { beats: copyBeats(score, cursor) }
      if (k === 'x') edit(clearBeats(score, cursor), collapse(cursor))
      return
    }
    clipboard = { bars: copySelection(score, cursor) }
    if (k === 'c') return
    const r = deleteSelectionEdits(score, cursor)
    edit(r.edits, r.cursor)
  }

  function runKey(k: KeyInput): boolean {
    const r = handleKey(store.get(), cursor, pending, k)
    if (!r.handled) return false
    cursor = r.cursor
    pending = r.pending
    if (r.edits.length) applyKeeping(r.edits, { mergeWithPrevious: r.mergeWithPrevious }) // store emits → render
    else render()
    followCursor(false) // also when the page was scrolled away by hand
    return true
  }

  /** a window is open that has the keyboard to itself */
  const covered = () => !!root.querySelector('[aria-modal="true"]')
  document.addEventListener('keydown', e => {
    if (covered()) return
    const target = e.target
    if (target instanceof Element && target.closest('select, input, textarea, [contenteditable="true"]')) return
    const ctrl = e.ctrlKey || e.metaKey
    if (ctrl && !e.altKey) {
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); pending = null; store.undo(); return }
      if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); pending = null; store.redo(); return }
      if (k === 'c' || k === 'x') { e.preventDefault(); pending = null; clipboardKey(k); return }
      // Ctrl+V is left to the browser: its paste event (below) pastes bars, unless a panel took it for an image
      if (k === 'v') { if (!e.shiftKey && !e.repeat) { clearTimeout(noPaste); noPaste = setTimeout(() => { pastedAt = performance.now(); clipboardKey('v') }, PASTE_WAIT_MS) } return }
      if (k === 's') { e.preventDefault(); pending = null; void saveFile(e.shiftKey); return }
      if (k === 'o') { e.preventDefault(); pending = null; void openFile(); return }
      if (k === 'i' && !e.shiftKey) { e.preventDefault(); showImport(); return }
      if (k === ',') { e.preventDefault(); showSettings(); return }
      if (k === 'k') { e.preventDefault(); pending = null; palette.open(); return }
      if (k === 'b' && !e.shiftKey) { e.preventDefault(); togglePanel('left'); return }
    }
    if (ctrl && e.altKey && !e.shiftKey && (e.code === 'KeyB' || e.key.toLowerCase() === 'b')) { e.preventDefault(); togglePanel('right'); return }
    if (ctrl || e.altKey) {
      const id = host.commandForKey(keyName(e))
      if (id) { e.preventDefault(); pending = null; void host.runCommand(id); return }
    }
    const handled = runKey({ key: e.key, ctrl, shift: e.shiftKey, alt: e.altKey, time: performance.now() })
    if (handled) e.preventDefault()
  }, { signal })

  // should the browser send no paste event at all, the bars or beats are pasted anyway, and only once
  let noPaste: ReturnType<typeof setTimeout> | undefined, pastedAt = -Infinity
  window.addEventListener('paste', () => clearTimeout(noPaste), { signal, capture: true })
  signal.addEventListener('abort', () => clearTimeout(noPaste))
  document.addEventListener('paste', e => {
    if (e.defaultPrevented || covered()) return
    const target = e.target
    if (target instanceof Element && target.closest('select, input, textarea, [contenteditable="true"]')) return
    e.preventDefault()
    pending = null
    if (performance.now() - pastedAt > 1000) clipboardKey('v')
  }, { signal })

  // ---- the mouse in the score ----
  const press = (key: string, ctrl = false) => { runKey({ key, ctrl, shift: false, alt: false, time: performance.now() }) }
  const many = (n: number, what: string) => (n === 1 ? what : `${n} ${what}s`)
  let nudged = { at: '', t: -Infinity }
  function showFrets(x: number, y: number) {
    const note = beatAt(store.get(), cursor)?.notes.find(n => n.string === cursor.string)
    openFrets(root.querySelector<HTMLElement>('.app')!, x + 14, y + 12, { // beside the note, not over it
      max: MAX_FRET, now: note ? note.fret : null, dead: !!note?.dead,
      pick: f => edit(setFret(store.get(), cursor, f), collapse(cursor)),
      mute: () => { if (!note) edit(setFret(store.get(), cursor, 0), collapse(cursor)); press('x') },
      clear: () => press('Delete'),
    })
  }
  function showMenu(x: number, y: number, onString: boolean) {
    const score = store.get(), bars = selectedRange(cursor), beats = targets(score, cursor).length, b = beatAt(score, cursor)
    const what = bars ? many(bars.to - bars.from + 1, 'bar') : many(beats, 'beat')
    const held = clipboard && ('bars' in clipboard ? many(clipboard.bars.length, 'bar') : many(clipboard.beats.length, 'beat'))
    const one = !bars && beats === 1
    const insert = (at: number) => { const id = readingOrder(store.get())[cursor.ref]!.measureId; edit([{ type: 'insertBeat', measureId: id, at, duration: cursor.duration }], { ...collapse(cursor), beat: at }) }
    const items: MenuItem[] = [
      { lengths: b?.duration.value ?? 4, run: v => { if (edit(setValue(store.get(), cursor, v as DurationValue), cursor)) { cursor = { ...cursor, duration: { ...cursor.duration, value: v as DurationValue } }; render() } } },
      'line',
      { label: `Cut ${what}`, keys: 'Ctrl+X', run: () => clipboardKey('x') },
      { label: `Copy ${what}`, keys: 'Ctrl+C', run: () => clipboardKey('c') },
      { label: held ? `Paste ${held}${'bars' in clipboard! ? ' after this one' : ' here'}` : 'Paste', keys: 'Ctrl+V', off: !held, run: () => clipboardKey('v') },
      'line',
      ...(one ? [
        ...(onString ? [{ label: 'Choose a fret…', run: () => showFrets(x, y) }] : []),
        { label: 'Insert a beat before', run: () => insert(cursor.beat) },
        { label: 'Insert a beat after', keys: 'Enter', run: () => insert(cursor.beat + 1) },
      ] : []),
      { label: one ? 'Make it a rest' : 'Make them rests', keys: 'R', off: targets(score, cursor).every(t => beatAt(score, t)?.rest), run: () => press('r') },
      { label: `Delete ${what}`, keys: 'Backspace', run: () => press('Backspace') },
      'line',
      ...(bars
        ? [{ label: 'Make a section of them', keys: 'Ctrl+G', run: () => press('g', true) },
          ...(host.commands().some(c => c.id === 'riffs.keep') ? [{ label: `Keep ${what} as a riff`, run: () => { void host.runCommand('riffs.keep') } }] : [])]
        : [
            ...(host.commands().some(c => c.id === 'riffs.keep') ? [{ label: 'Keep this section as a riff', run: () => { void host.runCommand('riffs.keep') } }] : []),
            { label: 'Select this bar', run: () => { cursor = { ...collapse(cursor), beat: 0, anchor: cursor.ref }; render() } },
            { label: 'Add a bar after this one', keys: 'Ctrl+Enter', run: () => press('Enter', true) },
            { label: 'Delete this bar', keys: 'Ctrl+Backspace', off: score.sections.find(s => s.id === readingOrder(score)[cursor.ref]?.sectionId)?.measureIds.length === 1, run: () => press('Backspace', true) },
          ]),
    ]
    openMenu(root.querySelector<HTMLElement>('.app')!, x, y, items)
  }
  mountScorePointer({
    editor, scroller: main, signal,
    score: store.get, layout: () => layout, cursor: () => cursor,
    point(c) { pending = null; cursor = c; shownRef = c.ref; render() },
    apply: (edits, c) => { shownRef = c.ref; edit(edits, c) },
    add(ref, string, bar) {
      const score = store.get(), beats = score.measures.find(m => m.id === readingOrder(score)[ref]?.measureId)?.voices[0]?.beats ?? []
      cursor = { ...collapse(cursor), ref, beat: beats.length - 1, string }
      if (bar) press('ArrowRight')
      else edit([{ type: 'insertBeat', measureId: readingOrder(score)[ref]!.measureId, at: beats.length, duration: cursor.duration }], { ...cursor, beat: beats.length })
    },
    menu: showMenu,
    frets: showFrets,
    nudge(by) {
      const n = beatAt(store.get(), cursor)?.notes.find(x => x.string === cursor.string), at = `${cursor.ref} ${cursor.beat} ${cursor.string}`, t = performance.now()
      if (n && edit(setFret(store.get(), cursor, n.fret + by), cursor, { mergeWithPrevious: nudged.at === at && t - nudged.t < 900 })) nudged = { at, t }
    },
  })
  signal.addEventListener('abort', closePopup)

  root.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-key], [data-action="settings"], [data-panel-toggle]')
    if (!btn) return
    if (btn.dataset.panelToggle) { togglePanel(btn.dataset.panelToggle as Side); return }
    if (btn.dataset.action === 'settings') { showSettings(updates?.state().is === 'found' ? 'updates' : undefined); return }
    const key = btn.dataset.key!, shift = key.startsWith('shift+')
    runKey({ key: shift ? key.slice(6) : key, ctrl: false, shift, alt: false, time: performance.now() })
  }, { signal })

  // Keep focus off the buttons so Space/Enter never re-click them while typing tab.
  root.addEventListener('mousedown', e => {
    if ((e.target as Element).closest?.('[data-key], [data-panel-toggle]')) e.preventDefault()
  }, { signal })

  const setTime = (num: number, den: number): boolean => {
    const ref = readingOrder(store.get())[cursor.ref]
    if (!ref) return false
    try { store.apply([{ type: 'setTimeSignature', measureId: ref.measureId, timeSignature: { num, den } }]); return true } catch { return false }
  }

  timeSel.addEventListener('change', () => {
    if (timeSel.value !== 'other') {
      const [num, den] = timeSel.value.split('/').map(Number) as [number, number]
      setTime(num, den)
      timeSel.blur()
      return
    }
    const chip = $<HTMLElement>('[data-role="time-chip"]')
    timeSel.hidden = true
    const input = document.createElement('input')
    input.dataset.role = 'time-input'
    input.placeholder = 'n/d'
    input.size = 5
    chip.append(input)
    input.focus()
    const close = () => { input.remove(); timeSel.hidden = false; render() }
    input.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return }
      if (e.key !== 'Enter') return
      e.preventDefault()
      const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(input.value)
      if (m && setTime(Number(m[1]), Number(m[2]))) close()
      else input.setAttribute('aria-invalid', 'true')
    }, { signal })
    input.addEventListener('blur', () => { if (input.isConnected) close() }, { signal })
  }, { signal })

  /** Why the song cannot have this tuning, or null when it has it now. */
  function setTuning(tuning: number[]): string | null {
    const used = stringsNeeded(store.get().measures.flatMap(m => m.voices.flatMap(v => v.beats)))
    if (used > tuning.length) return `There are notes on string ${used}, and this tuning has ${tuning.length} strings. Move or clear those notes first.`
    if (!sameTuning(tuning, store.get().tuning)) store.apply([{ type: 'setTuning', tuning }])
    return null
  }
  function ownTuning() {
    pending = null
    const tuning = store.get().tuning, name = nameOfTuning(localStorage, tuning), mine = name !== undefined && !Object.hasOwn(TUNINGS, name)
    openTuning(root.querySelector<HTMLElement>('.app')!, {
      tuning, ...(mine ? { name, forget: () => { forgetTuning(localStorage, name); render() } } : {}),
      use(t, n) {
        const problem = setTuning(t)
        if (problem) return problem
        if (n && !keepTuning(localStorage, n, t)) toast('The tuning is used, but it could not be kept in the list.')
        render()
        return null
      },
    })
  }

  keySel.addEventListener('change', () => {
    store.apply([{ type: 'setKeySignature', keySignature: Number(keySel.value) }])
    keySel.blur()
  }, { signal })

  tuningSel.addEventListener('change', () => {
    const pick = tuningSel.value, tuning = tuningByName(localStorage, pick)
    tuningSel.blur()
    if (pick === OWN) { render(); ownTuning(); return }
    const problem = tuning && setTuning(tuning)
    if (problem) { toast(problem); render() }
  }, { signal })

  // every score change clears the selection: its refs are indices into the old reading order
  // (keys that edit already return a collapsed cursor; this covers undo, redo and the sidebar)
  // the song as it was opened is the first thing to come back to
  if (deps.initial !== undefined) { history.resumed(pathOf(fileHandle), ''); keep('edit') }
  const unsubscribe = store.subscribe(() => {
    if (!loading) dirty = true
    saveNow()
    if (!keeping) cursor = collapse(cursor)
    render()
    host.emit('scoreChanged')
  })
  signal.addEventListener('abort', unsubscribe)
  window.addEventListener('resize', render, { signal })
  const panels = mountPanels($<HTMLElement>('.body'), { storage: localStorage, onResize: render, signal })
  const labelPanel = (side: Side) => {
    const btn = $<HTMLButtonElement>(`[data-panel-toggle="${side}"]`), open = panels.isOpen(side)
    btn.setAttribute('aria-expanded', String(open))
    btn.title = `${open ? 'Hide' : 'Show'} ${side === 'left' ? 'sections (Ctrl+B)' : 'plugins (Ctrl+Alt+B)'}`
  }
  function togglePanel(side: Side) { panels.toggle(side); labelPanel(side) }
  labelPanel('left')
  labelPanel('right')
  render()
  if (deps.notice) toast(deps.notice)
  // print: one SVG per system, so a page break never cuts through a staff
  const printArea = document.createElement('div')
  printArea.className = 'print-score'
  root.querySelector('.app')!.append(printArea)
  window.addEventListener('beforeprint', () => {
    printArea.innerHTML = systemSvgs(store.get(), 1000).map(s => `<div class="print-system">${s}</div>`).join('')
  }, { signal })
  window.addEventListener('afterprint', () => { printArea.innerHTML = '' }, { signal })
  signal.addEventListener('abort', () => { saveNow.flush(); clearTimeout(toastTimer) })

  $<HTMLButtonElement>('[data-action="palette"]').addEventListener('click', () => palette.open(), { signal })
  host.addBuiltinCommand('app.new', 'New song', newSong)
  host.addBuiltinCommand('app.open', 'Open…', openFile, 'Ctrl+O')
  host.addBuiltinCommand('app.import', 'Import tab or a Guitar Pro file…', () => showImport(), 'Ctrl+I')
  host.addBuiltinCommand('app.tuning', 'Your own tuning…', ownTuning)
  host.addBuiltinCommand('app.settings', 'Settings…', () => showSettings(), 'Ctrl+,')
  host.addBuiltinCommand('app.history', 'Earlier versions of this song…', () => showSettings('history'))
  host.addBuiltinCommand('app.save', 'Save', () => saveFile(false), 'Ctrl+S')
  host.addBuiltinCommand('app.save-as', 'Save as…', () => saveFile(true), 'Ctrl+Shift+S')
  host.addBuiltinCommand('app.export-svg', 'Export SVG', () => exportAs('svg'))
  host.addBuiltinCommand('app.export-png', 'Export PNG', () => exportAs('png'))
  host.addBuiltinCommand('app.print', 'Print…', () => exportAs('print'), 'Ctrl+P')
  host.addBuiltinCommand('app.toggle-sections', 'Show or hide sections', () => togglePanel('left'), 'Ctrl+B')
  host.addBuiltinCommand('app.toggle-plugins', 'Show or hide plugins', () => togglePanel('right'), 'Ctrl+Alt+B')
  if (deps.updater) {
    const bar = updates = mountUpdates($<HTMLElement>('.update'), {
      updater: deps.updater, storage: localStorage, notify: toast,
      // the new version starts with the autosaved song; when that cannot be kept, nothing is installed
      beforeInstall: async () => {
        await autosave.save(serializeScore(store.get()))
        // good to have, but an update does not wait for it for long
        await Promise.race([keep('before'), new Promise(r => setTimeout(r, 2000))])
      },
    })
    const gear = $<HTMLElement>('[data-action="settings"]'), news = () => { const s = bar.state(); gear.classList.toggle('news', s.is === 'found'); gear.title = s.is === 'found' ? `${s.version} is out` : 'settings (Ctrl+,)' }
    signal.addEventListener('abort', bar.subscribe(news))
    signal.addEventListener('abort', bar.stop)
    news()
    host.addBuiltinCommand('app.check-updates', 'Check for a new version', () => bar.checkNow())
    host.addBuiltinCommand('app.toggle-updates', 'Turn looking for new versions on or off', () => { bar.turn(!bar.isOn()); toast(bar.isOn() ? 'New versions are looked for when the app starts, and every few hours.' : 'New versions are no longer looked for.') })
  }
  if (deps.ai) { const ai = deps.ai; host.addBuiltinCommand('app.ai-settings', 'AI settings…', () => ai.openSettings()) }

  const cleanups: (() => void)[] = []
  signal.addEventListener('abort', () => cleanups.forEach(fn => { try { fn() } catch (e) { console.warn(e) } }))
  function showPlugins() {
    const box = $<HTMLElement>('[data-role="panels"]')
    box.replaceChildren(...host.panels().map(p => {
      const el = document.createElement('div')
      el.className = 'plug panel'
      el.dataset.panel = p.id
      const h = document.createElement('h4')
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.setAttribute('aria-expanded', 'false')
      btn.innerHTML = ICONS.chevron
      btn.append(p.title)
      h.append(btn)
      const body = document.createElement('div')
      body.className = 'panel-body'
      body.hidden = true
      el.append(h, body)
      let mounted = false
      btn.addEventListener('click', () => {
        body.hidden = !body.hidden
        btn.setAttribute('aria-expanded', String(!body.hidden))
        if (!body.hidden && !mounted) {
          mounted = true
          const cleanup = p.mount(body)
          if (typeof cleanup === 'function') cleanups.push(cleanup)
        }
      }, { signal })
      return el
    }))
    exportMenu.querySelectorAll('[data-op^="plugin:"]').forEach(b => b.remove())
    for (const x of host.exporters()) {
      const b = document.createElement('button')
      b.dataset.op = `plugin:${x.id}`
      b.textContent = x.title
      exportMenu.insertBefore(b, exportMenu.querySelector('[data-op="print"]'))
    }
  }
  const ready = host.activate(deps.plugins ?? [], () => { if (!signal.aborted) showPlugins() })
  deps.desktop?.onCloseRequested(() => signal.aborted || mayDiscard())
  return { store, destroy: () => life.abort(), ready, openText, notify: toast }
}
