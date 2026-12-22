// @vitest-environment jsdom
import { mountApp } from '../../src/ui/app'
import { TUNINGS } from '../../src/core/tuning'
import type { AiAccess, AiImage, AiRequest } from '../../src/plugins/api'
import { createTabFromImagePlugin } from '../../src/plugins/tabFromImage'
import { asText } from './asText'
import type { TabAnswer } from '../../src/plugins/tabFromImage/answer'

const flush = () => new Promise(r => setTimeout(r, 0))
const settle = async () => { for (let i = 0; i < 6; i++) await flush() }

const goodAnswer = (extra: Partial<TabAnswer> = {}): TabAnswer => ({
  readable: true, reason: null, tuning: null, timeSignature: null, confidence: 'medium',
  bars: [
    { beats: [{ duration: '1/4', dotted: false, triplet: false, rest: false, palmMute: false, notes: [{ string: 6, fret: 3, techniques: [] }] }] },
    { beats: [{ duration: '1/1', dotted: false, triplet: false, rest: true, palmMute: false, notes: [] }] },
  ],
  ...extra,
})

function fakeAi(answer: () => Promise<unknown>, ready = true) {
  const requests: AiRequest[] = []
  let settings = 0
  const ai: AiAccess = {
    status: async () => ({ ready, label: 'Claude · subscription (Claude Code 3.1.0)', problem: ready ? null : 'Claude Code is not installed: install it' }),
    run: async (req, opts) => {
      requests.push(req)
      return await new Promise((resolve, reject) => {
        opts?.signal?.addEventListener('abort', () => reject(new Error('Cancelled.')))
        answer().then(a => resolve(asText(a)), reject)
      })
    },
    openSettings: () => { settings++ },
  }
  return { ai, requests, settingsOpened: () => settings }
}
// jsdom Blobs handed through the app cannot be read under Vitest, so the fake keys the bytes on the file name
const fakePng = async (blob: Blob): Promise<AiImage> => ({ mime: 'image/png', data: Uint8Array.of(Number(/\d+/.exec((blob as File).name)?.[0] ?? 0)) })

let current: { destroy(): void } | null = null
async function setup(ai?: AiAccess) {
  current?.destroy()
  document.body.innerHTML = ''
  localStorage.clear()
  const root = document.createElement('div')
  document.body.append(root)
  const plugin = { ...createTabFromImagePlugin({ toPng: fakePng }), builtin: true }
  const app = mountApp(root, { plugins: [plugin], confirm: () => true, ...(ai ? { ai } : {}) })
  current = app
  await app.ready
  root.querySelector<HTMLButtonElement>('.plug.panel[data-panel="tab-from-image.panel"] h4 button')!.click()
  await settle()
  const panel = root.querySelector<HTMLElement>('.plug.panel[data-panel="tab-from-image.panel"] .panel-body')!
  return { root, app, panel }
}
afterEach(() => { current?.destroy(); current = null })

function paste(target: EventTarget, files: File[], text = '') {
  const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent
  Object.defineProperty(e, 'clipboardData', {
    value: {
      files,
      items: files.map(f => ({ kind: 'file', type: f.type, getAsFile: () => f })),
      getData: () => text,
    },
  })
  target.dispatchEvent(e)
  return e
}
const image = (n = 1) => new File([new Uint8Array([n, n, n])], `shot-${n}.png`, { type: 'image/png' })
const text = (panel: HTMLElement) => panel.textContent ?? ''
const click = (panel: HTMLElement, action: string) => panel.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.click()

test('pasting an image adds a thumbnail; a fifth image is refused with a message', async () => {
  const { panel } = await setup(fakeAi(async () => goodAnswer()).ai)
  for (let i = 1; i <= 4; i++) paste(document, [image(i)])
  await settle()
  expect(panel.querySelectorAll('.tfi-thumb')).toHaveLength(4)
  paste(document, [image(5)])
  await settle()
  expect(panel.querySelectorAll('.tfi-thumb')).toHaveLength(4)
  expect(text(panel)).toContain('At most 4 images can be read at once.')
  panel.querySelector<HTMLButtonElement>('.tfi-thumb [data-action="remove"]')!.click()
  expect(panel.querySelectorAll('.tfi-thumb')).toHaveLength(3)
})

test('Read tab sends the prompt, the images and TAB_SCHEMA, then inserts one section in one undo step', async () => {
  const f = fakeAi(async () => goodAnswer())
  const { panel, app } = await setup(f.ai)
  paste(document, [image(7)])
  await settle()
  click(panel, 'read')
  await settle()
  expect(f.requests).toHaveLength(1)
  expect(f.requests[0]!.images[0]!.data).toEqual(Uint8Array.of(7))
  expect(f.requests[0]!.prompt).toContain('guitar tab')
  expect((f.requests[0]!.schema as { properties: object }).properties).toHaveProperty('bars')
  const s = app.store.get()
  const draft = s.sections.find(x => x.name === 'From image')!
  expect(draft.measureIds).toHaveLength(2)
  expect(text(panel)).toContain('Read 2 bars · confidence medium · check the rhythm')
  app.store.undo()
  expect(app.store.get().sections.some(x => x.name === 'From image')).toBe(false)
})

test('the new section goes after the cursor section and the cursor moves to it', async () => {
  const { panel, app, root } = await setup(fakeAi(async () => goodAnswer()).ai)
  app.store.apply([{ type: 'addSection', sectionId: 'V', name: 'Verse', measureId: 'MV', placementId: 'PV', at: 1 }])
  paste(document, [image()])
  await settle()
  click(panel, 'read')
  await settle()
  const s = app.store.get()
  expect(s.songOrder.map(p => s.sections.find(x => x.id === p.sectionId)!.name)).toEqual(['Riff 1', 'From image', 'Verse'])
  expect(root.querySelector('.status .pos')!.textContent).toMatch(/^bar 2 /)
})

test('an AI error shows the message, keeps the images and inserts nothing', async () => {
  const { panel, app } = await setup(fakeAi(async () => { throw new Error('Claude Code: Not logged in') }).ai)
  paste(document, [image()])
  await settle()
  click(panel, 'read')
  await settle()
  expect(text(panel)).toContain('Claude Code: Not logged in')
  expect(panel.querySelectorAll('.tfi-thumb')).toHaveLength(1)
  expect(app.store.get().sections).toHaveLength(1)
})

test('readable:false shows the reason and inserts nothing', async () => {
  const { panel, app } = await setup(fakeAi(async () => goodAnswer({ readable: false, reason: 'There is no tab in this picture.', bars: [] })).ai)
  paste(document, [image()])
  await settle()
  click(panel, 'read')
  await settle()
  expect(text(panel)).toContain('There is no tab in this picture.')
  expect(app.store.get().sections).toHaveLength(1)
})

test('Cancel aborts the run and returns to the images state', async () => {
  const { panel, app } = await setup(fakeAi(() => new Promise(() => {})).ai)
  paste(document, [image()])
  await settle()
  click(panel, 'read')
  await settle()
  expect(panel.querySelector('[data-action="cancel"]')).not.toBeNull()
  click(panel, 'cancel')
  await settle()
  expect(panel.querySelector('[data-action="read"]')).not.toBeNull()
  expect(text(panel)).toContain('Cancelled.')
  expect(app.store.get().sections).toHaveLength(1)
})

test('a different tuning offers "Use … tuning", which applies setTuning as its own undo step', async () => {
  const { panel, app } = await setup(fakeAi(async () => goodAnswer({ tuning: ['D', 'A', 'F', 'C', 'G', 'C'] })).ai)
  paste(document, [image()])
  await settle()
  click(panel, 'read')
  await settle()
  const use = panel.querySelector<HTMLButtonElement>('[data-action="use-tuning"]')!
  expect(use.textContent).toBe('Use Drop C tuning')
  use.click()
  expect(app.store.get().tuning).toEqual(TUNINGS['Drop C'])
  app.store.undo()
  expect(app.store.get().tuning).toEqual(TUNINGS['Standard E'])
  expect(app.store.get().sections.some(x => x.name === 'From image')).toBe(true)
})

test('when the AI is not ready the panel shows the problem and opens AI settings', async () => {
  const f = fakeAi(async () => goodAnswer(), false)
  const { panel } = await setup(f.ai)
  paste(document, [image()])
  await settle()
  click(panel, 'read')
  await settle()
  expect(text(panel)).toContain('Claude Code is not installed')
  expect(f.requests).toHaveLength(0)
  click(panel, 'settings')
  expect(f.settingsOpened()).toBe(1)
})

test('without ctx.ai the panel says it needs the desktop app', async () => {
  const { panel } = await setup()
  expect(text(panel)).toContain('Reading tab from an image or a video needs the desktop app.')
})

test('a text paste is not taken by the panel: it goes on to the editor', async () => {
  const { panel } = await setup(fakeAi(async () => goodAnswer()).ai)
  let seenByEditor = false
  const probe = (e: Event) => { seenByEditor = !e.defaultPrevented }
  document.addEventListener('paste', probe, { capture: true })
  paste(document.body, [], 'some text')
  document.removeEventListener('paste', probe, { capture: true })
  await settle()
  expect(seenByEditor).toBe(true)
  expect(panel.querySelectorAll('.tfi-thumb')).toHaveLength(0)
})

test('an image paste is taken by the panel before the editor sees it', async () => {
  const { panel } = await setup(fakeAi(async () => goodAnswer()).ai)
  let prevented = false
  const probe = (e: Event) => { prevented = e.defaultPrevented }
  document.addEventListener('paste', probe, { capture: true })
  paste(document.body, [image(3)])
  document.removeEventListener('paste', probe, { capture: true })
  await settle()
  expect(prevented).toBe(true)
  expect(panel.querySelectorAll('.tfi-thumb')).toHaveLength(1)
})

test('a second click on Read tab while the first is still starting starts no second run', async () => {
  let runs = 0
  const waiting: (() => void)[] = []
  const finishStatus = () => waiting.splice(0).forEach(f => f())
  const ai: AiAccess = {
    status: () => new Promise(r => { waiting.push(() => r({ ready: true, label: 'L', problem: null })) }),
    run: async () => { runs++; return asText(goodAnswer()) },
    openSettings: () => {},
  }
  const { panel, app } = await setup(ai)
  finishStatus() // the status read when the panel opened
  paste(document, [image()])
  await settle()
  click(panel, 'read')
  // the second click of a double-click lands on the button now in that place (Cancel)
  panel.querySelector<HTMLButtonElement>('[data-action="read"], [data-action="cancel"]')!
    .dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }))
  finishStatus()
  await settle()
  expect(runs).toBe(1)
  expect(app.store.get().sections.filter(x => x.name.startsWith('From image'))).toHaveLength(1)
})

test('an answer that arrives after Cancel inserts nothing', async () => {
  let answer!: (v: unknown) => void
  const ai: AiAccess = {
    status: async () => ({ ready: true, label: 'L', problem: null }),
    run: () => new Promise(r => { answer = r }), // like the real service: ignores the abort, answers later
    openSettings: () => {},
  }
  const { panel, app } = await setup(ai)
  paste(document, [image()])
  await settle()
  click(panel, 'read')
  await settle()
  click(panel, 'cancel')
  answer(goodAnswer())
  await settle()
  expect(app.store.get().sections).toHaveLength(1)
  expect(text(panel)).toContain('Cancelled.')
})
