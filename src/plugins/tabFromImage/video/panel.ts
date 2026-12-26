/**
 * The video side of the panel. Marking the tab and choosing frames happen in a dialog, where the
 * picture is large enough; reading and its result show in the panel, so the song stays usable.
 */
import type { AiAccess, PluginContext } from '../../api'
import { newId, type Measure, type Score } from '../../../core/model'
import { AnswerError, answerToMeasures, insertDraft } from '../answer'
import type { Kept } from './detect'
import type { FrameAnswer } from './frames'
import { joinFrames, pickFrames, type Joined } from './join'
import { batches, createReader, type Reader } from './reader'
import { canRecord, record, type Recording } from './record'
import { around, dragged, sidesAt, type Sides } from './frame'
import { checkStrings } from './strings'
import { clock, findTab, openVideo, scan, type Region, type VideoSource } from './source'

export const MAX_FRAMES = 40

export interface VideoDeps {
  open(blob: Blob): Promise<VideoSource>
  scan: typeof scan
  locate: typeof findTab
  canRecord(): boolean
  record: typeof record
}
export const realVideo: VideoDeps = { open: b => openVideo(b), scan, locate: findTab, canRecord, record }

export interface VideoPanel {
  /** opens a dropped or chosen file */
  load(file: File): void
  /** stops everything and frees the video */
  destroy(): void
}

const WHOLE: Region = { x: 0, y: 0, w: 1, h: 1 }
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** the time a picture shows: a moment, or the stretch of a scroll */
const span = (k: Kept) => (k.strip ? `${clock(k.t)}–${clock(k.strip.until)}` : clock(k.t))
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
  /** the joined result, and each of its bars as it went into the song */
  let placed: { joined: Joined; bars: { id: string; notes: string }[] } | null = null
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
  /** the app behind the dialog can be neither clicked nor focused */
  const behind = (off: boolean) => { for (const el of dlg?.parentElement?.children ?? []) if (el !== dlg) el.toggleAttribute('inert', off) }
  const closeDialog = () => { behind(false); dlg?.remove(); dlg = null }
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
      view = WHOLE
      from = 0
      to = got.duration
      state = 'dialog'
      render()
      setup()
      void focus()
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
      behind(true)
    }
    dlg.innerHTML = `<div class="tfv-box"><div class="tfv-head"><h3>${esc(title)}</h3><button class="chip" data-v="close" aria-label="Close">×</button></div>${body}</div>`
    dlg.focus()
    return dlg
  }

  /** the part of the picture on the stage: all of it, or the surroundings of the frame */
  let view = WHOLE
  let looking = false
  /** why there is no focus */
  let missed = ''
  /** brings the dialog's picture, frame, hint and buttons up to date */
  let show = () => {}

  const setup = (text = '') => {
    const video = src!
    const el = dialog(`
      <p class="tfv-hint" data-role="hint" role="status"></p>
      <div class="tfv-stage"><img alt="" draggable="false"><div class="tfv-mark" tabindex="0" role="application" aria-label="Frame around the tab. Arrow keys move it, Shift with arrow keys changes its size." hidden></div></div>
      <label class="tfv-range">From <input type="range" data-range="from" min="0" max="${video.duration}" step="0.1" value="${from}"><output></output></label>
      <label class="tfv-range">To <input type="range" data-range="to" min="0" max="${video.duration}" step="0.1" value="${to}"><output></output></label>
      ${text ? `<p class="tfi-problem" role="alert">${esc(text)}</p>` : ''}
      <div class="tfi-row"><button class="btn" data-v="scan"></button><button class="chip" data-role="zoom"></button></div>`)
    const stage = el.querySelector<HTMLElement>('.tfv-stage')!, img = stage.querySelector('img')!, mark = stage.querySelector<HTMLElement>('.tfv-mark')!
    const part = <T extends string>(role: T) => el.querySelector<HTMLElement>(`[data-role="${role}"]`)!
    let at = from, busy = false, again = false
    /** one picture at a time; what changes meanwhile is fetched once, at the end */
    const picture = () => {
      if (busy) { again = true; return }
      busy = true
      video.thumbnail(at, view).then(u => { if (!again) img.src = u }, () => {}).finally(() => {
        busy = false
        if (again) { again = false; if (el.isConnected && stage.isConnected) picture() }
      })
    }
    const showMark = () => {
      mark.hidden = region === WHOLE
      const pct = (v: number) => `${v * 100}%`
      Object.assign(mark.style, { left: pct((region.x - view.x) / view.w), top: pct((region.y - view.y) / view.h), width: pct(region.w / view.w), height: pct(region.h / view.h) })
    }
    show = () => {
      const focused = view !== WHOLE, shape = (view.w * video.width) / (view.h * video.height)
      stage.classList.toggle('focused', focused)
      stage.style.aspectRatio = String(shape)
      stage.style.maxWidth = `min(100%, ${(56 * shape).toFixed(1)}vh)`
      const hint = looking ? 'Looking for the tab… You can also drag a box around it.'
        : focused ? 'Focused on the tab. Only what is inside the frame is read: drag its edges if something is cut off.'
        : missed ? `${missed} Drag a box around it.`
        : 'Drag a box around the tab, or press Focus on tab.'
      if (part('hint').textContent !== hint) part('hint').textContent = hint // said once by a screen reader
      const [action, label] = focused ? ['whole', 'Whole picture'] : ['focus', 'Focus on tab']
      const zoom = part('zoom')
      if (looking && document.activeElement === zoom) el.focus() // the keys must stay in the dialog
      zoom.hidden = looking
      zoom.dataset.v = action
      zoom.textContent = label!
      mark.tabIndex = focused ? 0 : -1
      el.querySelector('[data-v="scan"]')!.textContent = focused ? 'Continue' : 'Find tab'
      showMark()
      picture()
    }
    const [a, b] = [...el.querySelectorAll<HTMLInputElement>('[data-range]')] as [HTMLInputElement, HTMLInputElement]
    const times = () => { [a, b].forEach((x, i) => { x.parentElement!.querySelector('output')!.textContent = clock(i ? to : from) }) }
    a.addEventListener('input', () => { from = Math.min(+a.value, Math.max(0, to - 1)); a.value = String(from); times(); at = from; picture() })
    b.addEventListener('input', () => { to = Math.max(+b.value, Math.min(video.duration, from + 1)); b.value = String(to); times(); at = to; picture() })

    // the search goes on in the range that was chosen meanwhile
    for (const x of [a, b]) x.addEventListener('change', () => { if (looking) void focus() })

    /** what the pointer holds: a new box from `x`,`y`, or sides of the frame as it was */
    let hold: { x: number; y: number; sides: Sides | null; was: Region } | null = null
    const point = (e: PointerEvent) => {
      const r = stage.getBoundingClientRect()
      return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)), r }
    }
    const sides = (e: PointerEvent) => {
      const { r } = point(e), left = (region.x - view.x) / view.w * r.width, top = (region.y - view.y) / view.h * r.height
      return sidesAt({ x: e.clientX - r.left, y: e.clientY - r.top }, { left, top, right: left + region.w / view.w * r.width, bottom: top + region.h / view.h * r.height }, 10)
    }
    stage.addEventListener('pointerdown', e => {
      const p = point(e), s = view === WHOLE ? null : sides(e)
      if (view !== WHOLE && !s) return
      if (looking) { work?.abort(); looking = false }
      hold = { x: p.x, y: p.y, sides: s, was: region }
      stage.setPointerCapture?.(e.pointerId)
    })
    stage.addEventListener('pointermove', e => {
      if (!hold) {
        const s = view === WHOLE ? null : sides(e)
        stage.style.cursor = !s ? '' : s.l && s.r ? 'move' : s.l || s.r ? (s.t || s.b ? (s.l === s.t ? 'nwse-resize' : 'nesw-resize') : 'ew-resize') : 'ns-resize'
        return
      }
      const p = point(e)
      region = hold.sides ? dragged(hold.was, hold.sides, (p.x - hold.x) * view.w, (p.y - hold.y) * view.h)
        : { x: Math.min(hold.x, p.x), y: Math.min(hold.y, p.y), w: Math.abs(p.x - hold.x), h: Math.abs(p.y - hold.y) }
      showMark()
    })
    const drop = () => {
      if (!hold) return
      const drawn = !hold.sides
      hold = null
      if (!drawn) { view = around(region); show(); return }
      if (region === WHOLE || region.w < 0.03 || region.h < 0.03) { region = WHOLE; show(); return } // a click, not a box
      void focus(region)
    }
    stage.addEventListener('pointerup', drop)
    stage.addEventListener('pointercancel', drop)
    mark.addEventListener('keydown', e => {
      const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
      if (view === WHOLE || (!dx && !dy)) return
      e.preventDefault()
      const size = e.shiftKey
      region = dragged(region, { l: !size, t: !size, r: !size || dx !== 0, b: !size || dy !== 0 }, dx * view.w * 0.01, dy * view.h * 0.02)
      view = around(region)
      show()
    })
    times()
    show()
  }

  /** Looks for the tab in the whole picture, or in a drawn box, and zooms to it. */
  const focus = async (box: Region | null = null) => {
    work?.abort()
    const ctl = work = new AbortController()
    looking = true
    missed = ''
    if (!box) { region = WHOLE; view = WHOLE }
    show()
    let spot: Region | null = null
    try { spot = await deps.locate(src!, { from, to, region: box ?? WHOLE, signal: ctl.signal }) } catch (e) { missed = message(e) }
    if (ctl.signal.aborted || work !== ctl) return
    work = null
    looking = false
    spot ??= box
    if (spot) { region = spot; view = around(spot); missed = '' } else missed ||= 'The tab was not found by itself.'
    show()
  }

  const find = async () => {
    const video = src!
    work?.abort()
    looking = false
    const exact = view !== WHOLE
    const ctl = work = new AbortController()
    const el = dialog('<p>Looking for the tab… <span data-role="pct">0%</span></p><progress max="1" value="0"></progress>')
    let hint = ''
    try {
      const found = await deps.scan(video, { from, to, region, exact, signal: ctl.signal, onHint: h => { hint = h }, onRegion: r => { if (!ctl.signal.aborted) { region = r; view = around(r) } }, onProgress: f => {
        el.querySelector<HTMLProgressElement>('progress')!.value = f
        el.querySelector('[data-role="pct"]')!.textContent = `${Math.round(f * 100)}%`
      } })
      if (ctl.signal.aborted) return
      if (!found.length) { setup(hint || 'No tab was found in this part of the video.'); return }
      kept = found
      on = found.map(k => k.sameAs === null)
      choose(hint)
    } catch (e) {
      if (!ctl.signal.aborted) setup(message(e))
    }
  }

  /** says what was found, so that three long pictures do not look like three moments */
  const found = () => {
    const strips = kept.filter(k => k.strip)
    if (!strips.length) return 'Each picture is read once. Switch off the ones without tab.'
    const end = Math.max(...kept.map(k => k.strip?.until ?? k.t))
    return `The tab scrolls, so its moments were joined into ${strips.length === 1 ? 'one long picture' : `${strips.length} long pictures`}. Together they hold the tab from ${clock(kept[0]!.t)} to ${clock(end)}.`
  }
  const choose = (hint = '') => {
    const video = src!
    const el = dialog(`
      <p class="tfv-hint">${found()}</p>
      ${hint ? `<p class="tfv-hint" role="alert">${esc(hint)}</p>` : ''}
      <div class="tfv-frames">${kept.map((k, i) => `<label class="tfv-frame${k.strip ? ' wide' : ''}"><img alt="Frame at ${span(k)}"><span><input type="checkbox" data-frame="${i}" ${on[i] ? 'checked' : ''}> ${span(k)}${k.sameAs !== null ? ` · same as ${clock(k.sameAs)}` : ''}</span></label>`).join('')}</div>
      <p data-role="count" role="status"></p>
      <div class="tfi-row"><button class="btn" data-v="read">Read tab</button><button class="chip" data-v="back">Back</button></div>`)
    const count = () => {
      const n = on.filter(Boolean).length
      el.querySelector('[data-role="count"]')!.textContent = n > MAX_FRAMES
        ? `${n} frames. At most ${MAX_FRAMES} frames can be read: switch some off, or go back and shorten the range.`
        : `${many(n, kept.some(k => k.strip) ? 'long picture' : 'frame')}, ${many(batches(pickFrames(kept, on).map(k => !!k.strip)).length, 'request')}`
      el.querySelector<HTMLButtonElement>('[data-v="read"]')!.disabled = n === 0 || n > MAX_FRAMES
    }
    el.querySelector('.tfv-frames')!.addEventListener('change', e => {
      const box = e.target as HTMLInputElement
      on[Number(box.dataset.frame)] = box.checked
      count()
    })
    const imgs = el.querySelectorAll<HTMLImageElement>('.tfv-frame img')
    kept.forEach((k, i) => { video.thumbnail(k.strip ? k : k.t, narrow(region, k.strip ? null : k.rows)).then(u => { imgs[i]!.src = u }, () => {}) })
    count()
  }

  // ---- reading ----
  const summary = (j: Joined) => [
    `Read ${many(j.answer.bars.length, 'bar')} · confidence ${j.answer.confidence}`,
    j.check.length ? `check bar${j.check.length > 1 ? 's' : ''} ${j.check.join(', ')}` : j.answer.confidence === 'high' ? '' : 'check the rhythm',
    ...j.unread.map(u => `could not read ${clock(u.t)} (bar ${u.bar} left empty)`),
  ].filter(Boolean).join(' · ')
  const join = (answers: FrameAnswer[], score: Score) => joinFrames(answers.map((answer, i) => ({ kept: read[i]!, answer })), score.tuning.length)

  const notesOf = (m: Measure) => JSON.stringify(m.voices.map(v => v.beats.map(b => [b.rest, b.palmMute ?? false, b.tremolo, b.whammy, b.duration, b.notes])))
  /** the bars with these ids as the song has them now */
  const inSong = (ids: string[]) => {
    const { measures } = ctx.score.get()
    return ids.map(id => ({ id, notes: notesOf(measures.find(m => m.id === id)!) }))
  }
  const makeReader = () => {
    const video = src!, area = region
    return createReader(ai, read.map(k => () => video.png(k, area)), read.map(k => !!k.strip),
      (a, picture) => checkStrings(a, picture, a.tuning?.length ?? ctx.score.get().tuning.length).answer)
  }

  const run = async () => {
    const ctl = work = new AbortController()
    const started = Date.now()
    let step = `Reading, 0 of ${reader!.requests} done`
    state = 'reading'
    note = step
    render()
    every(() => `${step} · ${Math.round((Date.now() - started) / 1000)} s`)
    let nothingRead = false
    try {
      const stopped = new Promise<never>((_, no) => ctl.signal.addEventListener('abort', () => no(new Error('Cancelled.')), { once: true }))
      stopped.catch(() => {})
      const status = await Promise.race([ai.status(), stopped])
      if (!status.ready) throw new Error(status.problem ?? 'The AI is not set up.')
      const answers = await reader!.run({ signal: ctl.signal, onProgress: (d, n) => { step = `Reading, ${d} of ${n} done` } })
      if (ctl.signal.aborted) throw new Error('Cancelled.')
      nothingRead = !answers.some(a => a.hasTab && a.readable)
      // the song may have changed while this was read: use it as it is now
      const score = ctx.score.get()
      const joined = join(answers, score)
      const { measures, tuning, warnings } = answerToMeasures(joined.answer, score)
      const edits = insertDraft(score, measures, ctx.editor?.cursorSection()?.placementId ?? null, 'From video')
      ctx.score.apply(edits)
      const [add, fill] = edits
      placed = { joined, bars: fill?.type === 'replaceMeasures' ? inSong(measures.map((_, i) => `${fill.pasteId}.${i}`)) : [] }
      if (add?.type === 'addSection') ctx.editor?.reveal(add.sectionId)
      onTuning(tuning, joined.answer.tuning)
      state = 'done'
      note = [summary(joined), ...warnings].join('. ')
      problem = false
    } catch (e) {
      if (work !== ctl) return // cleared meanwhile
      // nothing could be read: the next try must ask again, not join the same answers
      if (e instanceof AnswerError && nothingRead) reader = makeReader()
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
      const was = before.joined.answer.bars.map(b => JSON.stringify(b)), now = joined.answer.bars.map(b => JSON.stringify(b))
      // only the bars between the first and the last difference are replaced
      let head = 0, tail = 0
      while (head < Math.min(was.length, now.length) && was[head] === now[head]) head++
      while (tail < Math.min(was.length, now.length) - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++
      if (joined.unread.some(u => u.item === item) || (head === was.length && head === now.length)) throw new Error(`${t} still could not be read.`)
      if (head === now.length - tail) head > 0 ? head-- : tail-- // never replace bars with nothing: take a neighbour along
      const old = before.bars.slice(head, was.length - tail)
      const id = old[0]?.id
      const section = score.sections.find(s => id !== undefined && s.measureIds.includes(id))
      const from = section?.measureIds.indexOf(id!) ?? -1
      old.forEach((b, i) => {
        const m = score.measures.find(x => x.id === b.id)
        if (!m || section?.measureIds[from + i] !== b.id || notesOf(m) !== b.notes) throw new Error(`Bar ${head + i + 1} was changed since it was read. Nothing was replaced.`)
      })
      if (!section) throw new Error('These bars are no longer in the song. Nothing was replaced.')
      const { measures } = answerToMeasures({ ...joined.answer, bars: joined.answer.bars.slice(head, now.length - tail) }, score)
      const meter = score.measures.find(m => m.id === id)?.timeSignature
      delete measures[0]!.timeSignature
      if (meter) measures[0]!.timeSignature = meter
      const pasteId = newId()
      ctx.score.apply([{ type: 'replaceMeasures', sectionId: section.id, from, count: old.length, pasteId, measures }])
      const bars = [...before.bars]
      bars.splice(head, old.length, ...inSong(measures.map((_, i) => `${pasteId}.${i}`)))
      placed = { joined, bars }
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
      every(() => {
        // with the panel folded nothing would show that the screen is still being recorded
        if (host.closest('[hidden]')) rec.stop()
        return `Recording ${clock((Date.now() - (recording?.since ?? Date.now())) / 1000)}`
      })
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
      case 'whole': region = WHOLE; view = WHOLE; missed = ''; show(); break
      case 'focus': void focus(); break
      case 'scan': void find(); break
      case 'back': setup(); break
      case 'read': {
        read = pickFrames(kept, on)
        reader = makeReader()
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
