/** The Import window: a link, pasted text tab or a file becomes a song, after a look at its first bars. */
import type { Score } from '../core/model'
import { IMPORT_TYPES, readImport } from '../import/read'
import { ImportError, toScore, type ImportedSong } from '../import/song'
import { checkLink, isLink, type FetchPage } from '../io/fetchPage'
import { standaloneSvg } from '../render/exportSvg'

export interface ImportDeps {
  /** only in the desktop app */
  fetchPage?: FetchPage
  /** how the open song is tuned */
  tuning(): { tuning: number[]; capo: number }
  /** both return false when the user kept what is open */
  open(score: Score, name: string): boolean
  add(score: Score): boolean
}
const PREVIEW_BARS = 4
const MAX_FILE = 50_000_000

export function openImport(root: HTMLElement, deps: ImportDeps, file?: File): void {
  root.querySelector('.import')?.remove()
  const life = new AbortController(), { signal } = life
  const dlg = document.createElement('div')
  dlg.className = 'ai-settings import'
  dlg.setAttribute('role', 'dialog')
  dlg.setAttribute('aria-label', 'Import')
  dlg.innerHTML = `
    <div class="ai-box">
      <h3>Import</h3>
      <textarea data-role="source" rows="7" spellcheck="false" aria-label="Text tab or a link" placeholder="${deps.fetchPage ? 'Paste text tab, or a link to a page or file with tab' : 'Paste text tab'}"></textarea>
      <div class="ai-row">
        <button class="chip" data-action="file">Choose a file…</button>
        <button class="chip" data-action="get" hidden>Open the link</button>
        <span class="ai-note">Guitar Pro (.gp, .gpx, .gp5, .gp4, .gp3) or text</span>
        <input type="file" accept="${IMPORT_TYPES.join(',')}" hidden>
      </div>
      <p class="ai-line" data-role="status" role="status"></p>
      <div data-role="found" hidden>
        <label class="ai-row" data-role="track-row">Track <select data-role="track"></select></label>
        <div class="import-preview"><img alt="The first bars"></div>
        <p class="ai-note" data-role="notes"></p>
      </div>
      <div class="ai-row">
        <button class="chip" data-action="add" disabled>Add to this song</button>
        <span class="spacer"></span>
        <button class="chip" data-action="close">Cancel</button>
        <button class="btn" data-action="open" disabled>Open as new song</button>
      </div>
    </div>`
  root.append(dlg)
  const $ = <T extends Element>(sel: string) => dlg.querySelector(sel) as T
  const source = $<HTMLTextAreaElement>('[data-role="source"]'), picker = $<HTMLInputElement>('input[type="file"]')
  const track = $<HTMLSelectElement>('[data-role="track"]'), status = $<HTMLElement>('[data-role="status"]'), found = $<HTMLElement>('[data-role="found"]')
  const openBtn = $<HTMLButtonElement>('[data-action="open"]'), addBtn = $<HTMLButtonElement>('[data-action="add"]'), getBtn = $<HTMLButtonElement>('[data-action="get"]')
  let song: ImportedSong | null = null, result: { score: Score; notes: string[] } | null = null, name = ''
  /** only the answer to the last question counts */
  let turn = 0, timer: ReturnType<typeof setTimeout> | undefined

  const close = () => { turn++; clearTimeout(timer); life.abort(); dlg.remove() }
  const say = (text: string, bad = false) => { status.textContent = text; status.classList.toggle('bad', bad) }
  const clear = () => { song = null; result = null; found.hidden = true; openBtn.disabled = addBtn.disabled = true }

  function showTrack() {
    result = null
    openBtn.disabled = addBtn.disabled = true
    if (!song) return
    const at = Number(track.value), t = song.tracks[at]!
    try {
      result = toScore(song, at)
      const first = toScore({ ...song, title: '', artist: '', tracks: [{ ...t, bars: t.bars.slice(0, PREVIEW_BARS).map(({ time, beats }) => ({ time, beats })) }] }, 0).score
      $<HTMLImageElement>('.import-preview img').src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(standaloneSvg(first, 900))}`
    } catch (e) { found.hidden = true; say(e instanceof Error ? e.message : String(e), true); return }
    found.hidden = false
    const parts = result.score.sections.length, bars = t.bars.length
    say(`${[song.title, song.artist].filter(Boolean).join(' — ') || 'Tab'}: ${bars} ${bars === 1 ? 'bar' : 'bars'}${parts > 1 ? ` in ${parts} parts` : ''}, ${t.tuning.length} strings`)
    const here = deps.tuning(), fits = result.score.tuning.length === here.tuning.length
    const same = here.capo === result.score.capo && here.tuning.join() === result.score.tuning.join()
    $<HTMLElement>('[data-role="notes"]').textContent = [...result.notes, ...(!fits ? [`The open song has ${here.tuning.length} strings, so this can only be opened as a new song.`]
      : same ? [] : ['It is in another tuning than the open song, or has another capo: added to it, the frets are kept and sound different.'])].join(' ')
    openBtn.disabled = false
    addBtn.disabled = !fits
  }

  async function show(get: () => Promise<Uint8Array>, title: string, busy: string) {
    const mine = ++turn
    clear()
    say(busy)
    try {
      const got = await readImport(await get())
      if (mine !== turn) return
      song = got
      name = got.title || title
      track.replaceChildren(...got.tracks.map((t, i) => {
        const o = document.createElement('option')
        o.value = String(i)
        o.disabled = t.drums || !t.bars.length
        o.textContent = t.name + (o.disabled ? ' (no tab)' : t.tuning.length === 6 ? '' : ` (${t.tuning.length} strings)`)
        return o
      }))
      track.value = String(got.tracks.findIndex(t => !t.drums && t.bars.length))
      $<HTMLElement>('[data-role="track-row"]').hidden = got.tracks.length < 2
      showTrack()
    } catch (e) {
      if (mine !== turn) return
      say(e instanceof ImportError ? e.message : `It could not be read: ${e instanceof Error ? e.message : String(e)}`, true)
    }
  }

  const fromFile = (f: File) => show(async () => {
    if (f.size > MAX_FILE) throw new ImportError('The file is too large.')
    return new Uint8Array(await f.arrayBuffer())
  }, f.name.replace(/\.[^.]*$/, ''), `Reading ${f.name}…`)
  function getLink() {
    const link = source.value
    if (!deps.fetchPage) { say('Links can only be opened in the desktop app. Copy the tab from the page and paste it here.', true); return }
    void show(async () => { checkLink(link); return deps.fetchPage!(link) }, 'Tab', 'Opening the link…')
  }
  source.addEventListener('input', () => {
    clearTimeout(timer)
    turn++
    clear()
    say('')
    const link = isLink(source.value)
    getBtn.hidden = !link
    // a link is only asked for on a click or Enter; text is read as it comes
    if (!link && source.value.trim()) timer = setTimeout(() => { const text = source.value; void show(async () => new TextEncoder().encode(text), 'Tab', 'Reading…') }, 250)
  }, { signal })
  source.addEventListener('keydown', e => { if (e.key === 'Enter' && isLink(source.value)) { e.preventDefault(); getLink() } }, { signal })
  picker.addEventListener('change', () => { const f = picker.files?.[0]; picker.value = ''; if (f) void fromFile(f) }, { signal })
  track.addEventListener('change', showTrack, { signal })
  dlg.addEventListener('dragover', e => e.preventDefault(), { signal })
  dlg.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); const f = e.dataTransfer?.files[0]; if (f) void fromFile(f) }, { signal })
  dlg.addEventListener('click', e => {
    if (e.target === dlg) { close(); return }
    const action = (e.target as Element).closest<HTMLElement>('[data-action]')?.dataset.action
    if (action === 'close') close()
    else if (action === 'file') picker.click()
    else if (action === 'get') getLink()
    else if (action === 'open' && result) { if (deps.open(result.score, name)) close() }
    else if (action === 'add' && result) {
      try { if (deps.add(result.score)) close() } catch (x) { say(x instanceof Error ? x.message : String(x), true) }
    }
  }, { signal })
  // nothing typed or pasted here may reach the song behind the window
  dlg.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') close() }, { signal })
  dlg.addEventListener('paste', e => e.stopPropagation(), { signal })
  source.focus()
  if (file) void fromFile(file)
}
