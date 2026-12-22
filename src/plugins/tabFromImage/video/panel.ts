/**
 * The video side of the panel. Marking the tab and choosing frames happen in a dialog, where the
 * picture is large enough; reading and its result show in the panel, so the song stays usable.
 */
import type { AiAccess, Edit, PluginContext } from '../../api'
import { newId, type Score } from '../../../core/model'
import { answerToMeasures, insertDraft } from '../answer'
import type { Kept } from './detect'
import type { FrameAnswer } from './frames'
import { joinFrames, pickFrames, type Joined } from './join'
import { createReader, PER_REQUEST, type Reader } from './reader'
import { canRecord, record, type Recording } from './record'
import { clock, openVideo, scan, type Region, type VideoSource } from './source'

export const MAX_FRAMES = 40

export interface VideoDeps {
  open(blob: Blob): Promise<VideoSource>
  scan: typeof scan
  canRecord(): boolean
  record: typeof record
}
export const realVideo: VideoDeps = { open: b => openVideo(b), scan, canRecord, record }

export interface VideoPanel {
  /** opens a dropped or chosen file */
  load(file: File): void
  /** stops everything and frees the video */
  destroy(): void
}

const WHOLE: Region = { x: 0, y: 0, w: 1, h: 1 }
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const narrow = (r: Region, rows: Kept['rows']): Region => (rows ? { ...r, y: r.y + rows.top * r.h, h: (rows.bottom - rows.top) * r.h } : r)

export function mountVideo(host: HTMLElement, ctx: PluginContext, ai: AiAccess, deps: VideoDeps,
  /** offers the tuning the video shows; null takes the offer back */
  onTuning: (tuning: number[] | null, names: string[] | null) => void): VideoPanel {
  let src: VideoSource | null = null
  let title = ''
  let region = WHOLE
  let from = 0, to = 0
  let kept: Kept[] = []
  let on: boolean[] = []
  let reader: Reader | null = null
  let read: Kept[] = []
  /** the joined result in the song: the id of each bar, in order */
  let placed: { joined: Joined; ids: string[] } | null = null
  /** what is running now; aborting it stops everything it would still do */
  let work: AbortController | null = null
  let recording: { rec: Recording; since: number } | null = null
  let state: 'idle' | 'opening' | 'recording' | 'dialog' | 'reading' | 'failed' | 'done' = 'idle'
  let note = '', problem = false
  let dlg: HTMLElement | null = null
  let timer: ReturnType<typeof setInterval> | undefined
  let gone = false

  // ---- panel ----
  const render = () => {
    if (gone) return
    const status = note ? `<p class="tfi-note${problem ? ' tfi-problem' : ''}" role="status">${esc(note)}</p>` : ''
    const b = (action: string, text: string, cls = 'chip', extra = '') => `<button class="${cls}" data-v="${action}" ${extra}>${text}</button>`
    const again = state === 'done' && placed ? [...new Map(placed.joined.unread.map(u => [u.item, u])).values()] : []
    host.innerHTML =
      state === 'recording' ? `<div class="tfi-row"><span class="tfv-dot" aria-hidden="true"></span><span data-role="clock">Recording 0:00</span>${b('stop', 'Stop', 'btn')}${b('discard', 'Discard')}</div>`
      : state === 'opening' ? '<div class="tfi-row"><span class="tfi-spin" aria-hidden="true"></span>Opening the video…</div>'
      : state === 'reading' ? `<div class="tfi-row"><span class="tfi-spin" aria-hidden="true"></span><span data-role="clock">${esc(note)}</span>${b('cancel', 'Cancel')}</div>`
      : state === 'dialog' ? ''
      : status + (state === 'failed' || state === 'done'
        ? `<div class="tfi-row tfv-wrap">${state === 'failed' ? b('retry', 'Retry', 'btn') : ''}${again.map(u => b('reread', `Read ${clock(u.t)} again`, 'chip', `data-item="${u.item}"`)).join('')}${b('clear', 'Clear')}</div>`
        : '') + (deps.canRecord() ? `<div class="tfi-row">${b('record', 'Record screen')}</div>` : '')
  }
  const say = (text: string, isProblem = false) => { note = text; problem = isProblem; render() }
  const every = (tick: () => string) => {
    clearInterval(timer)
    const show = () => { const el = host.querySelector('[data-role="clock"]'); if (el) el.textContent = tick() }
    show()
    timer = setInterval(show, 1000)
  }

  // ---- lifetime ----
  const closeDialog = () => { dlg?.remove(); dlg = null }
  /** Stops whatever runs and forgets the video. */
  const reset = () => {
    work?.abort()
    work = null
    recording?.rec.discard()
    recording = null
    clearInterval(timer)
    closeDialog()
    src?.close()
    src = null
    reader = null
    placed = null
    kept = []
    on = []
    state = 'idle'
    note = ''
    problem = false
    onTuning(null, null)
  }

  const open = async (blob: Blob, name: string) => {
    reset()
    const ctl = work = new AbortController()
    title = name
    state = 'opening'
    render()
    try {
      const got = await deps.open(blob)
      if (ctl.signal.aborted) { got.close(); return }
      src = got
      region = WHOLE
      from = 0
      to = got.duration
      state = 'dialog'
      render()
      setup()
    } catch (e) {
      if (ctl.signal.aborted) return
      state = 'idle'
      say(message(e), true)
    }
  }

  // ---- dialog ----
  const dialog = (body: string) => {
    if (!dlg) {
      dlg = document.createElement('div')
      dlg.className = 'tfv'
      dlg.tabIndex = -1
      dlg.setAttribute('role', 'dialog')
      dlg.setAttribute('aria-modal', 'true')
      dlg.setAttribute('aria-label', 'Tab from video')
      dlg.addEventListener('click', onClick)
      dlg.addEventListener('keydown', e => {
        e.stopPropagation() // the song behind must not get these keys
        if (e.key === 'Escape') { e.preventDefault(); reset(); render() }
      })
      ;(host.closest('.app') ?? document.body).append(dlg)
    }
    dlg.innerHTML = `<div class="tfv-box"><div class="tfv-head"><h3>${esc(title)}</h3><button class="chip" data-v="close" aria-label="Close">×</button></div>${body}</div>`
    dlg.focus()
    return dlg
  }

  const setup = (text = '') => {
    const video = src!
    const el = dialog(`
      <p class="tfv-hint">Drag a box around the tab. Leave out the player and the title if you can.</p>
      <div class="tfv-stage" style="aspect-ratio:${video.width}/${video.height};max-width:min(100%, ${(56 * video.width / video.height).toFixed(1)}vh)"><img alt="" draggable="false"><div class="tfv-mark" hidden></div></div>
      <label class="tfv-range">From <input type="range" data-range="from" min="0" max="${video.duration}" step="0.1" value="${from}"><output></output></label>
      <label class="tfv-range">To <input type="range" data-range="to" min="0" max="${video.duration}" step="0.1" value="${to}"><output></output></label>
      ${text ? `<p class="tfi-problem" role="alert">${esc(text)}</p>` : ''}
      <div class="tfi-row"><button class="btn" data-v="scan">Find tab</button><button class="chip" data-v="whole">Whole picture</button></div>`)
    const stage = el.querySelector<HTMLElement>('.tfv-stage')!, img = stage.querySelector('img')!, mark = stage.querySelector<HTMLElement>('.tfv-mark')!
    const showMark = () => {
      mark.hidden = region === WHOLE
      Object.assign(mark.style, { left: `${region.x * 100}%`, top: `${region.y * 100}%`, width: `${region.w * 100}%`, height: `${region.h * 100}%` })
    }
    let wanted = -1
    const picture = (t: number) => {
      wanted = t
      video.thumbnail(t, WHOLE).then(u => { if (wanted === t) img.src = u }, () => {})
    }
    const [a, b] = [...el.querySelectorAll<HTMLInputElement>('[data-range]')] as [HTMLInputElement, HTMLInputElement]
    const times = () => { [a, b].forEach((x, i) => { x.parentElement!.querySelector('output')!.textContent = clock(i ? to : from) }) }
    a.addEventListener('input', () => { from = Math.min(+a.value, Math.max(0, to - 1)); a.value = String(from); times(); picture(from) })
    b.addEventListener('input', () => { to = Math.max(+b.value, Math.min(video.duration, from + 1)); b.value = String(to); times(); picture(to) })
    let start: { x: number; y: number } | null = null
    const point = (e: PointerEvent) => {
      const r = stage.getBoundingClientRect()
      return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }
    }
    stage.addEventListener('pointerdown', e => { start = point(e); stage.setPointerCapture?.(e.pointerId) })
    stage.addEventListener('pointermove', e => {
      if (!start) return
      const p = point(e)
      region = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }
      showMark()
    })
    const drop = () => {
      if (!start) return
      start = null
      if (region.w < 0.05 || region.h < 0.05) region = WHOLE // a click, not a box
      showMark()
    }
    stage.addEventListener('pointerup', drop)
    stage.addEventListener('pointercancel', drop)
    showMark()
    times()
    picture(from)
  }

  const find = async () => {
    const video = src!
    const ctl = work = new AbortController()
    const el = dialog('<p>Looking for the tab… <span data-role="pct">0%</span></p><progress max="1" value="0"></progress>')
    try {
      const found = await deps.scan(video, { from, to, region, signal: ctl.signal, onProgress: f => {
        el.querySelector<HTMLProgressElement>('progress')!.value = f
        el.querySelector('[data-role="pct"]')!.textContent = `${Math.round(f * 100)}%`
      } })
      if (ctl.signal.aborted) return
      if (!found.length) { setup('No tab was found in this part of the video.'); return }
      kept = found
      on = found.map(k => k.sameAs === null)
      choose()
    } catch (e) {
      if (!ctl.signal.aborted) setup(message(e))
    }
  }

  const choose = () => {
    const video = src!
    const el = dialog(`
      <p class="tfv-hint">Each picture is read once. Switch off the ones without tab.</p>
      <div class="tfv-frames">${kept.map((k, i) => `<label class="tfv-frame"><img alt="Frame at ${clock(k.t)}"><span><input type="checkbox" data-frame="${i}" ${on[i] ? 'checked' : ''}> ${clock(k.t)}${k.sameAs !== null ? ` · same as ${clock(k.sameAs)}` : ''}</span></label>`).join('')}</div>
      <p data-role="count" role="status"></p>
      <div class="tfi-row"><button class="btn" data-v="read">Read tab</button><button class="chip" data-v="back">Back</button></div>`)
    const count = () => {
      const n = on.filter(Boolean).length
      el.querySelector('[data-role="count"]')!.textContent = n > MAX_FRAMES
        ? `${n} frames. At most ${MAX_FRAMES} frames can be read: switch some off, or go back and shorten the range.`
        : `${many(n, 'frame')}, ${many(Math.ceil(n / PER_REQUEST), 'request')}`
      el.querySelector<HTMLButtonElement>('[data-v="read"]')!.disabled = n === 0 || n > MAX_FRAMES
    }
    el.querySelector('.tfv-frames')!.addEventListener('change', e => {
      const box = e.target as HTMLInputElement
      on[Number(box.dataset.frame)] = box.checked
      count()
    })
    const imgs = el.querySelectorAll<HTMLImageElement>('.tfv-frame img')
    kept.forEach((k, i) => { video.thumbnail(k.t, narrow(region, k.rows)).then(u => { imgs[i]!.src = u }, () => {}) })
    count()
  }

  // ---- reading ----
  const summary = (j: Joined) => [
    `Read ${many(j.answer.bars.length, 'bar')} · confidence ${j.answer.confidence}`,
    j.check.length ? `check bar${j.check.length > 1 ? 's' : ''} ${j.check.join(', ')}` : j.answer.confidence === 'high' ? '' : 'check the rhythm',
    ...j.unread.map(u => `could not read ${clock(u.t)} (bar ${u.bar} left empty)`),
  ].filter(Boolean).join(' · ')
  const join = (answers: FrameAnswer[], score: Score) => joinFrames(answers.map((answer, i) => ({ kept: read[i]!, answer })), score.tuning.length)

  const run = async () => {
    const ctl = work = new AbortController()
    const started = Date.now()
    let step = `Reading 1 of ${reader!.requests}`
    state = 'reading'
    note = step
    render()
    every(() => `${step} · ${Math.round((Date.now() - started) / 1000)} s`)
    try {
      const status = await ai.status()
      if (ctl.signal.aborted) throw new Error('Cancelled.')
      if (!status.ready) throw new Error(status.problem ?? 'The AI is not set up.')
      const answers = await reader!.run({ signal: ctl.signal, onProgress: (d, n) => { step = `Reading ${Math.min(d + 1, n)} of ${n}` } })
      if (ctl.signal.aborted) throw new Error('Cancelled.')
      // the song may have changed while this was read: use it as it is now
      const score = ctx.score.get()
      const joined = join(answers, score)
      const { measures, tuning, warnings } = answerToMeasures(joined.answer, score)
      const edits = insertDraft(score, measures, ctx.editor?.cursorSection()?.placementId ?? null, 'From video')
      ctx.score.apply(edits)
      const [add, fill] = edits
      placed = { joined, ids: fill?.type === 'replaceMeasures' ? measures.map((_, i) => `${fill.pasteId}.${i}`) : [] }
      if (add?.type === 'addSection') ctx.editor?.reveal(add.sectionId)
      onTuning(tuning, joined.answer.tuning)
      state = 'done'
      note = [summary(joined), ...warnings].join('. ')
      problem = false
    } catch (e) {
      if (work !== ctl) return // cleared meanwhile
      state = 'failed'
      note = message(e)
      problem = true
    } finally {
      if (work === ctl) { work = null; clearInterval(timer); render() }
    }
  }

  /** Reads one frame again and puts what it holds in place of its empty bars. */
  const reread = async (item: number) => {
    const before = placed!
    const ctl = work = new AbortController()
    const started = Date.now()
    const t = clock(read[item]!.t)
    state = 'reading'
    note = `Reading ${t} again`
    render()
    every(() => `Reading ${t} again · ${Math.round((Date.now() - started) / 1000)} s`)
    let result = '', bad = false
    try {
      const answers = await reader!.reread(item, ctl.signal)
      const score = ctx.score.get()
      const joined = join(answers, score)
      const old = before.joined, holes = old.unread.filter(u => u.item === item).map(u => u.bar - 1)
      if (joined.unread.some(u => u.item === item) && joined.answer.bars.length === old.answer.bars.length && joined.unread.length === old.unread.length) {
        throw new Error(`${t} still could not be read.`)
      }
      // one empty bar may stand for a whole frame: then everything between its neighbours is new
      const same = joined.answer.bars.length === old.answer.bars.length
      const ids = [...before.ids], edits: Edit[] = []
      for (const hole of same ? holes : holes.slice(0, 1)) {
        const bars = joined.answer.bars.slice(hole, same ? hole + 1 : joined.answer.bars.length - (old.answer.bars.length - hole - 1))
        const id = before.ids[hole]!
        const section = score.sections.find(s => s.measureIds.includes(id))
        const measure = score.measures.find(m => m.id === id)
        if (!section || !measure) throw new Error('The empty bar is no longer in the song. Nothing was changed.')
        if (measure.voices.some(v => v.beats.some(b => b.notes.length))) throw new Error('The bar is no longer empty. Nothing was changed.')
        if (!bars.length) continue
        const { measures } = answerToMeasures({ ...joined.answer, bars }, score)
        delete measures[0]!.timeSignature
        if (measure.timeSignature) measures[0]!.timeSignature = measure.timeSignature
        const pasteId = newId()
        edits.push({ type: 'replaceMeasures', sectionId: section.id, from: section.measureIds.indexOf(id), count: 1, pasteId, measures })
        ids.splice(hole, 1, ...measures.map((_, i) => `${pasteId}.${i}`))
      }
      if (edits.length) ctx.score.apply(edits)
      placed = { joined, ids }
      result = summary(joined)
    } catch (e) {
      if (work !== ctl) return
      result = message(e)
      bad = true
    }
    if (work !== ctl) return
    work = null
    clearInterval(timer)
    state = 'done'
    say(result, bad)
  }

  const startRecording = async () => {
    reset()
    render()
    const ctl = work = new AbortController()
    try {
      const rec = await deps.record({ onStop: blob => { recording = null; clearInterval(timer); void open(blob, 'Screen recording') } })
      if (ctl.signal.aborted) { rec.discard(); return }
      recording = { rec, since: Date.now() }
      state = 'recording'
      render()
      every(() => `Recording ${clock((Date.now() - recording!.since) / 1000)}`)
    } catch (e) {
      if (ctl.signal.aborted) return
      // closing the system's dialog is not a problem to report
      say(e instanceof Error && e.name === 'NotAllowedError' ? '' : `The screen could not be recorded: ${message(e)}`, true)
    }
  }

  function onClick(e: Event) {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-v]')
    switch (btn?.dataset.v) {
      case 'record': void startRecording(); break
      case 'stop': recording?.rec.stop(); break
      case 'discard': case 'clear': case 'close': reset(); render(); break
      case 'whole': region = WHOLE; setup(); break
      case 'scan': void find(); break
      case 'back': setup(); break
      case 'read': {
        const video = src!, area = region
        read = pickFrames(kept, on)
        reader = createReader(ai, read.map(k => () => video.png(k.t, area, k.rows)))
        closeDialog()
        void run()
        break
      }
      // a double-click on the button before must not cancel at once
      case 'cancel': if ((e as MouseEvent).detail < 2) work?.abort(); break
      case 'retry': void run(); break
      case 'reread': void reread(Number(btn.dataset.item)); break
    }
  }
  host.addEventListener('click', onClick)
  render()

  return {
    load: file => { void open(file, file.name) },
    destroy() {
      reset()
      gone = true
      host.removeEventListener('click', onClick)
      host.replaceChildren()
    },
  }
}
