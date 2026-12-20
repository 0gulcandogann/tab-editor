/**
 * "Tab from image": paste or drop a screenshot of tab, and the user's AI reads it into a new,
 * editable section (one undo step). Desktop app only: it needs ctx.ai.
 */
import { TUNINGS } from '../../core/tuning'
import type { AiImage, Plugin, PluginContext } from '../api'
import { AnswerError, TAB_SCHEMA, answerToMeasures, insertDraft, parseAnswer } from './answer'
import { toPng as realToPng } from './images'
import { buildPrompt } from './prompt'

export const MAX_IMAGES = 4

interface Shot { blob: Blob; png: AiImage; url: string | null }

const tuningName = (t: number[]) =>
  Object.entries(TUNINGS).find(([, v]) => v.length === t.length && v.every((x, i) => x === t[i]))?.[0]
const sameTuning = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i])
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** A preview address for the thumbnail; without one the thumbnail shows its number instead. */
function thumbnailUrl(f: Blob): string | null {
  try {
    return typeof URL.createObjectURL === 'function' ? URL.createObjectURL(f) : null
  } catch {
    return null
  }
}

function mountPanel(el: HTMLElement, ctx: PluginContext, toPng: (b: Blob) => Promise<AiImage>): () => void {
  el.classList.add('tfi')
  if (!ctx.ai) {
    el.innerHTML = '<p class="tfi-note">Reading tab from an image needs the desktop app.</p>'
    return () => {}
  }
  const ai = ctx.ai
  const life = new AbortController()
  const shots: Shot[] = []
  let running: AbortController | null = null
  let timer: ReturnType<typeof setInterval> | undefined
  let note = ''
  let problem = false
  let offer: { tuning: number[]; name: string } | null = null
  let label = ''

  const render = () => {
    const reading = running !== null
    el.innerHTML = `
      <div class="tfi-drop" data-role="drop" tabindex="0">Paste (Ctrl+V) or drop a screenshot of tab
        <button class="chip" data-action="pick">Choose…</button>
        <input type="file" accept="image/*" multiple hidden data-role="file">
      </div>
      <div class="tfi-thumbs">${shots.map((s, i) => `
        <span class="tfi-thumb">${s.url ? `<img src="${s.url}" alt="">` : `<span class="tfi-ph">${i + 1}</span>`}
          ${reading ? '' : `<button data-action="remove" data-index="${i}" title="Remove" aria-label="Remove image ${i + 1}">×</button>`}</span>`).join('')}
      </div>
      <p class="tfi-label">${esc(label)} <button class="tfi-link" data-action="settings">Change</button></p>
      <div class="tfi-row">
        ${reading
          ? `<span class="tfi-spin" aria-hidden="true"></span><span data-role="elapsed">Reading…</span><button class="chip" data-action="cancel">Cancel</button>`
          : `<button class="btn" data-action="read" ${shots.length ? '' : 'disabled'}>Read tab</button>`}
      </div>
      ${note ? `<p class="tfi-note${problem ? ' tfi-problem' : ''}" role="status">${esc(note)}</p>` : ''}
      ${offer && !reading ? `<button class="chip" data-action="use-tuning">Use ${esc(offer.name)} tuning</button>` : ''}`
  }
  const say = (text: string, isProblem = false) => { note = text; problem = isProblem; render() }

  const add = async (files: File[]) => {
    for (const f of files.filter(f => f.type.startsWith('image/'))) {
      if (shots.length >= MAX_IMAGES) { say(`At most ${MAX_IMAGES} images can be read at once.`, true); return }
      try {
        const png = await toPng(f)
        const url = thumbnailUrl(f)
        shots.push({ blob: f, png, url })
        offer = null
        say('')
      } catch (e) {
        say(message(e), true)
      }
    }
  }
  const imagesIn = (data: DataTransfer | null): File[] => {
    if (!data) return []
    const fromItems = [...(data.items ?? [])].filter(i => i.kind === 'file').map(i => i.getAsFile()).filter((f): f is File => !!f)
    return (fromItems.length ? fromItems : [...(data.files ?? [])]).filter(f => f.type.startsWith('image/'))
  }

  const read = async () => {
    const status = await ai.status()
    label = status.label
    if (!status.ready) { say(status.problem ?? 'The AI is not set up.', true); return }
    running = new AbortController()
    const started = Date.now()
    offer = null
    say('')
    timer = setInterval(() => {
      const t = el.querySelector('[data-role="elapsed"]')
      if (t) t.textContent = `Reading… ${Math.round((Date.now() - started) / 1000)} s`
    }, 1000)
    try {
      const raw = await ai.run({ prompt: buildPrompt(shots.length), images: shots.map(s => s.png), schema: TAB_SCHEMA }, { signal: running.signal })
      const answer = parseAnswer(raw)
      const score = ctx.score.get()
      const { measures, tuning, warnings } = answerToMeasures(answer, score)
      const edits = insertDraft(score, measures, ctx.editor?.cursorSection()?.placementId ?? null)
      ctx.score.apply(edits)
      const added = edits[0]
      if (added?.type === 'addSection') ctx.editor?.reveal(added.sectionId)
      const n = measures.length
      const done = [`Read ${n} bar${n === 1 ? '' : 's'}`, `confidence ${answer.confidence}`]
      if (answer.confidence !== 'high') done.push('check the rhythm')
      if (tuning && !sameTuning(tuning, score.tuning)) {
        offer = { tuning, name: tuningName(tuning) ?? (answer.tuning ?? []).join(' ') }
      }
      running = null
      say([done.join(' · '), ...warnings].join('. '))
    } catch (e) {
      running = null
      say(e instanceof AnswerError ? e.message : message(e), true)
    } finally {
      running = null
      clearInterval(timer)
      render()
    }
  }

  el.addEventListener('click', e => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')
    const action = btn?.dataset.action
    if (action === 'read') void read()
    else if (action === 'cancel') running?.abort()
    else if (action === 'settings') ai.openSettings()
    else if (action === 'pick') el.querySelector<HTMLInputElement>('[data-role="file"]')?.click()
    else if (action === 'remove') {
      const [s] = shots.splice(Number(btn!.dataset.index), 1)
      if (s?.url) URL.revokeObjectURL(s.url)
      render()
    } else if (action === 'use-tuning' && offer) {
      try { ctx.score.apply([{ type: 'setTuning', tuning: offer.tuning }]); offer = null; render() } catch (err) { say(message(err), true) }
    }
  }, { signal: life.signal })
  el.addEventListener('change', e => {
    const input = e.target as HTMLInputElement
    if (input.dataset.role === 'file' && input.files) { void add([...input.files]); input.value = '' }
  }, { signal: life.signal })
  el.addEventListener('dragover', e => { e.preventDefault() }, { signal: life.signal })
  el.addEventListener('drop', e => {
    e.preventDefault()
    void add(imagesIn(e.dataTransfer))
  }, { signal: life.signal })
  // a pasted screenshot is taken only while the panel is open, and only when it holds an image
  document.addEventListener('paste', e => {
    if (el.hidden || running) return
    const t = e.target as Element | null
    if (t?.closest?.('input, textarea, [contenteditable="true"]')) return
    const files = imagesIn(e.clipboardData)
    if (!files.length) return
    e.preventDefault()
    void add(files)
  }, { signal: life.signal })

  render()
  void ai.status().then(s => { label = s.label; if (!running) render() }, () => {})
  return () => {
    life.abort()
    running?.abort()
    clearInterval(timer)
    for (const s of shots) if (s.url) URL.revokeObjectURL(s.url)
  }
}

export function createTabFromImagePlugin(opts: { toPng?: (b: Blob) => Promise<AiImage> } = {}): Plugin {
  const toPng = opts.toPng ?? (b => realToPng(b))
  return {
    id: 'tab-from-image',
    name: 'Tab from image',
    version: '1.0.0',
    apiVersion: 1,
    activate(ctx) {
      ctx.panels.register({ id: 'tab-from-image.panel', title: 'Tab from image', mount: el => mountPanel(el, ctx, toPng) })
    },
  }
}

export const tabFromImagePlugin = createTabFromImagePlugin()
