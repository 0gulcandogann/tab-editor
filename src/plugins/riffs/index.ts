/** "Riffs": a notebook for bars worth keeping, to add to any song later. */
import { parseScore, serializeScore } from '../../core/format'
import { newId, type Score } from '../../core/model'
import { pitchName, TUNINGS } from '../../core/tuning'
import { NOTATION_BLOCK } from '../../notation/geometry'
import { standaloneSvg } from '../../render/exportSvg'
import { layoutTab, systemHeight } from '../../render/tabLayout'
import type { Plugin, PluginContext } from '../api'
import { freeName, isBlank, riffEdits, riffFrom } from './riff'
import { idbRiffs, type Riff, type RiffStore } from './store'

const MAX_NAME = 80, SEARCH_FROM = 6, PICTURE_BARS = 2
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e }
const say = (e: unknown) => (e instanceof Error ? e.message : String(e))
const tuningText = (t: number[]) => Object.keys(TUNINGS).find(n => TUNINGS[n]!.join() === t.join()) ?? [...t].reverse().map(pitchName).join(' ')
const same = (a: Score, b: Score) => a.tuning.join() === b.tuning.join() && a.capo === b.capo

/** The tab of the first bars, without the notation: that is all a small picture has room for. */
function tabOnly(score: Score): string {
  const wide = 6000, last = layoutTab(score, wide).systems[0]!.measures.at(-1)!, from = NOTATION_BLOCK + 14
  const w = Math.max(200, Math.min(340, last.x + last.width + 2)), h = systemHeight(score.tuning.length) - from
  return standaloneSvg(score, wide).replace(/width="[\d.]+" height="[\d.]+" viewBox="[^"]*"/, `width="${w}" height="${h}" viewBox="0 ${from} ${w} ${h}"`)
}

interface Shown { riff: Riff; score: Score | null; picture: string }
function show(riff: Riff): Shown {
  try {
    const score = parseScore(riff.text), ids = score.sections[0]!.measureIds.slice(0, PICTURE_BARS), few = new Set(ids)
    const start = { ...score, sections: [{ ...score.sections[0]!, name: ' ', measureIds: ids }], measures: score.measures.filter(m => few.has(m.id)), songOrder: score.songOrder.slice(0, 1) }
    return { riff, score, picture: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(tabOnly(start))}` }
  } catch { return { riff, score: null, picture: '' } }
}

export function createRiffsPlugin(store: RiffStore = idbRiffs()): Plugin {
  return {
    id: 'riffs',
    name: 'Riffs',
    version: '1.0.0',
    apiVersion: 1,
    activate(ctx) {
      /** set while the panel is open */
      let refresh: ((name?: string) => void) | null = null
      /** `andName`: its name is asked for at once, in the panel */
      const keep = async (andName = false): Promise<void> => {
        const score = ctx.score.get(), picked = ctx.selection.get()?.measureIds, id = ctx.editor?.cursorSection()?.sectionId
        const section = score.sections.find(s => (picked ? picked.some(m => s.measureIds.includes(m)) : s.id === id)), ids = picked ?? section?.measureIds ?? []
        const notes = score.measures.some(m => ids.includes(m.id) && m.voices.some(v => v.beats.some(b => b.notes.length)))
        if (!notes) { ctx.notify('There are no notes in these bars yet.'); return }
        try {
          const name = freeName((section?.name.trim() || 'Riff').slice(0, MAX_NAME), (await store.list()).map(r => r.name)), riff = riffFrom(score, ids, name)!, key = newId()
          await store.put({ id: key, name, at: Date.now(), text: serializeScore(riff) })
          ctx.notify(`Kept as "${name}" in your riffs.`)
          refresh?.(andName ? key : undefined)
        } catch (e) { ctx.notify(`The riff could not be kept: ${say(e)}`) }
      }
      ctx.commands.register('riffs.keep', 'Keep these bars as a riff', () => keep())
      ctx.panels.register({ id: 'riffs.panel', title: 'Riffs', mount: box => { const p = mountRiffs(box, ctx, store, keep); refresh = p.refresh; return () => { refresh = null; p.stop() } } })
    },
  }
}
export const riffsPlugin = createRiffsPlugin()

function mountRiffs(box: HTMLElement, ctx: PluginContext, store: RiffStore, keep: (andName: boolean) => Promise<void>): { refresh(name?: string): void; stop(): void } {
  box.classList.add('riffs')
  let live = true, find = '', removed: Riff | null = null, all: Shown[] = []
  /** the riff whose name is being typed */
  let naming: { riff: Riff; text: string } | null = null, drawing = false
  const known = new Map<string, Shown>()
  const keepBtn = el('button', 'chip riff-keep'), search = el('input', 'riff-search'), list = el('ul', 'riff-list'), note = el('p', 'riff-note')
  keepBtn.type = 'button'
  search.type = 'search'
  search.placeholder = 'Find a riff'
  search.setAttribute('aria-label', 'Find a riff')
  search.hidden = true
  note.setAttribute('role', 'status')
  box.append(keepBtn, search, note, list)

  const label = () => { const n = ctx.selection.get()?.measureIds.length; keepBtn.textContent = n ? `Keep the ${n === 1 ? 'selected bar' : `${n} selected bars`}` : 'Keep this section' }
  label()
  const off = ctx.events.on('selectionChanged', label)
  // the selection stays while its button is pressed
  keepBtn.addEventListener('mousedown', e => e.preventDefault())
  // kept from here, the riff can be named at once
  keepBtn.addEventListener('click', () => { void saveName().catch(notSaved).then(() => keep(true)) })
  search.addEventListener('input', () => { find = search.value.trim().toLowerCase(); draw() })

  const notSaved = (e: unknown) => ctx.notify(`The riff could not be renamed: ${say(e)}`)
  /** Ends the typing of a name and keeps it. */
  async function saveName() {
    const n = naming, name = n?.text.trim()
    naming = null
    if (n && name && name !== n.riff.name) await store.put({ ...n.riff, name })
  }

  const attempt = (act: () => Promise<void>, what: string) => { act().then(() => refresh(), e => ctx.notify(`${what}: ${say(e)}`)) }
  function add({ riff, score }: Shown) {
    if (!score) return
    const song = ctx.score.get(), blank = isBlank(song)
    try {
      const r = riffEdits(song, score, riff.name, ctx.editor?.cursorSection()?.placementId ?? null)
      ctx.score.apply(r.edits)
      ctx.editor?.reveal(r.sectionId)
      const capo = score.capo !== song.capo ? ` It was written with ${score.capo ? `capo ${score.capo}` : 'no capo'}.` : ''
      if (blank && !same(song, score)) ctx.notify(`The song is now in ${tuningText(score.tuning)}, like the riff.${capo}`)
      else if (!same(song, score)) ctx.notify(`"${riff.name}" was written in ${tuningText(score.tuning)}${score.capo ? `, capo ${score.capo}` : ''}. The frets are the same here, the sound is not.`)
    } catch (e) { ctx.notify(say(e)) }
  }

  function row(s: Shown): HTMLElement {
    const { riff, score } = s, li = el('li', 'riff')
    const button = (text: string, run: () => void, cls = 'chip') => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('mousedown', e => e.preventDefault()); b.addEventListener('click', run); return b }
    if (naming?.riff.id === riff.id) {
      const input = el('input', 'riff-name')
      input.value = naming.text
      input.maxLength = MAX_NAME
      input.setAttribute('aria-label', 'Name of the riff')
      input.addEventListener('input', () => { if (naming) naming.text = input.value })
      input.addEventListener('keydown', e => {
        e.stopPropagation()
        if (e.key === 'Escape') { naming = null; draw() }
        else if (e.key === 'Enter') { if (naming) naming.text = input.value; attempt(saveName, 'The riff could not be renamed') }
      })
      // the browser also says "blur" when a redraw takes the box away: that is no end of typing
      input.addEventListener('blur', () => { if (!drawing && naming) attempt(saveName, 'The riff could not be renamed') })
      li.append(input)
    } else li.append(el('b', 'riff-name', riff.name))
    if (score) {
      const bars = score.sections[0]!.measureIds.length, img = el('img')
      img.src = s.picture
      img.alt = `The beginning of ${riff.name}`
      li.append(img, el('small', '', `${bars} ${bars === 1 ? 'bar' : 'bars'} · ${tuningText(score.tuning)}`))
    } else li.append(el('small', '', 'This riff cannot be read.'))
    const ops = el('div', 'riff-ops')
    // a name that is being typed is kept before anything else happens, except when its riff goes
    if (score) ops.append(
      Object.assign(button('Add', () => { attempt(saveName, 'The riff could not be renamed'); add(s) }), { title: 'Add it to this song, after the section you are in' }),
      button('Rename', () => attempt(async () => { if (naming?.riff.id === riff.id) return; await saveName(); naming = { riff, text: riff.name } }, 'The riff could not be renamed'), 'riff-op'))
    ops.append(button('Delete', () => attempt(async () => { if (naming?.riff.id === riff.id) naming = null; else await saveName(); await store.remove(riff.id); removed = riff }, 'The riff could not be deleted'), 'riff-op'))
    li.append(ops)
    return li
  }

  function draw() {
    const shown = all.filter(s => !find || `${s.riff.name} ${s.score ? tuningText(s.score.tuning) : ''}`.toLowerCase().includes(find))
    search.hidden = all.length < SEARCH_FROM && !find
    note.replaceChildren()
    if (removed) {
      const back = removed, undo = el('button', 'riff-op', 'Undo')
      undo.type = 'button'
      undo.addEventListener('click', () => { removed = null; attempt(() => store.put(back), 'The riff could not be brought back') })
      note.append(`"${back.name}" deleted. `, undo)
    } else if (!all.length) note.textContent = 'Riffs you keep stay here, and can be added to any song.'
    else if (!shown.length) note.textContent = 'No riff has that name.'
    drawing = true
    try { list.replaceChildren(...shown.map(row)) } finally { drawing = false }
    const input = list.querySelector<HTMLInputElement>('input.riff-name')
    if (input && document.activeElement !== input) { input.focus(); input.select() }
  }

  function refresh(name?: string) {
    store.list().then(riffs => {
      if (!live) return
      all = riffs.map(r => { const k = `${r.id} ${r.name}`, s = known.get(k) ?? show(r); known.set(k, s); return s })
      const fresh = name && riffs.find(r => r.id === name)
      if (fresh) naming = { riff: fresh, text: fresh.name }
      if (naming && !riffs.some(r => r.id === naming!.riff.id)) naming = null
      if (removed && riffs.some(r => r.id === removed!.id)) removed = null
      draw()
    }, () => { if (live) { list.replaceChildren(); note.textContent = 'Riffs cannot be kept or shown right now: the storage of the app does not answer.' } })
  }
  refresh()
  return { refresh: name => { removed = null; refresh(name) }, stop: () => { live = false; off() } }
}
