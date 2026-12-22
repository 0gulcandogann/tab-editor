// @vitest-environment jsdom
import { mountApp } from '../../../src/ui/app'
import type { AiAccess, AiRequest } from '../../../src/plugins/api'
import { createTabFromImagePlugin } from '../../../src/plugins/tabFromImage'
import { asText } from '../asText'
import type { Kept } from '../../../src/plugins/tabFromImage/video/detect'
import type { VideoDeps } from '../../../src/plugins/tabFromImage/video/panel'

const settle = async (n = 12) => { for (let i = 0; i < n; i++) await new Promise(r => setTimeout(r, 0)) }
const k = (t: number, o: Partial<Kept> = {}): Kept => ({ t, how: t ? 'page' : 'start', shift: 0, rows: null, sameAs: null, ...o })
type Shape = 'ok' | 'unread'
const frameOf = (fret: number, shape: Shape = 'ok') => ({ hasTab: true, readable: shape === 'ok', tuning: null, timeSignature: null, confidence: 'high',
  bars: shape === 'ok' ? [{ left: 0, right: 1, cutLeft: false, cutRight: false, beats: [{ duration: '1/1', dotted: false, triplet: false, rest: false, palmMute: false, notes: [{ string: 6, fret, bend: 'none', techniques: [] }] }] }] : [] })

let current: { destroy(): void } | null = null
afterEach(() => { current?.destroy(); current = null })

async function setup(o: { kept?: Kept[]; ai?: (req: AiRequest, call: number) => Promise<unknown> | undefined; open?: VideoDeps['open']; scan?: VideoDeps['scan']; locate?: VideoDeps['locate']; canRecord?: boolean } = {}) {
  document.body.innerHTML = ''; localStorage.clear()
  const calls: AiRequest[] = [], aborted: boolean[] = []
  let closed = 0
  const ai: AiAccess = {
    status: async () => ({ ready: true, label: 'Claude', problem: null }), openSettings: () => {},
    run: async (req, opts) => {
      calls.push(req)
      opts?.signal?.addEventListener('abort', () => aborted.push(true))
      return asText(await (o.ai?.(req, calls.length) ?? { frames: req.images.map(i => frameOf(i.data[0]!)) }))
    },
  }
  const rec = { stop: vi.fn(), discard: vi.fn(), give: (_: Blob) => {} }
  const video: VideoDeps = {
    open: o.open ?? (async () => ({ duration: 60, width: 640, height: 360, close: () => { closed++ }, thumbnail: async () => 'data:,', gray: async () => { throw new Error('unused') },
      png: async frame => ({ mime: 'image/png', data: Uint8Array.of(frame.t % 24) }) })),
    scan: o.scan ?? (async () => o.kept ?? [k(0), k(4), k(8)]),
    locate: o.locate ?? (async () => null),
    canRecord: () => o.canRecord ?? true,
    record: async r => { rec.give = r.onStop; return rec },
  }
  const root = document.createElement('div'); document.body.append(root)
  const plugin = { ...createTabFromImagePlugin({ toPng: async () => ({ mime: 'image/png', data: Uint8Array.of(1) }), video }), builtin: true }
  const app = mountApp(root, { plugins: [plugin], confirm: () => true, ai })
  current = app
  await app.ready
  root.querySelector<HTMLButtonElement>('.plug.panel[data-panel="tab-from-image.panel"] h4 button')!.click()
  await settle()
  const panel = root.querySelector<HTMLElement>('.plug.panel[data-panel="tab-from-image.panel"] .panel-body')!
  const dlg = () => document.querySelector<HTMLElement>('.tfv')
  const btn = (a: string) => document.querySelector<HTMLButtonElement>(`[data-v="${a}"]`)
  const click = async (a: string) => { btn(a)!.click(); await settle() }
  const drop = async (type: string) => {
    const e = new Event('drop', { bubbles: true, cancelable: true })
    const f = new File([new Uint8Array([1])], type.startsWith('video') ? 'riff.mp4' : 'a.png', { type })
    Object.defineProperty(e, 'dataTransfer', { value: { files: [f], items: [] } })
    panel.querySelector('.tfi-drop')!.dispatchEvent(e); await settle()
  }
  const toFrames = async () => { await drop('video/mp4'); await click('scan') }
  const frets = () => { const s = app.store.get(); const sec = s.sections.find(x => x.name === 'From video'); return sec?.measureIds.map(id => { const b = s.measures.find(m => m.id === id)!.voices[0]!.beats[0]!; return b.rest ? '-' : b.notes[0]!.fret }) }
  return { app, root, panel, dlg, btn, click, drop, toFrames, frets, calls, aborted, rec, closed: () => closed }
}

test('dropping a video opens the preview; dropping an image still adds a screenshot', async () => {
  const s = await setup()
  await s.drop('image/png')
  expect(s.panel.querySelectorAll('.tfi-thumb')).toHaveLength(1)
  expect(s.dlg()).toBeNull()
  await s.drop('video/mp4')
  expect(s.dlg()!.textContent).toContain('riff.mp4')
  expect(s.btn('scan')).not.toBeNull()
  expect(s.calls).toHaveLength(0)
})

test('a video that cannot be opened shows why in the panel', async () => {
  const s = await setup({ open: async () => { throw new Error('This video cannot be played here.') } })
  await s.drop('video/mp4')
  expect(s.dlg()).toBeNull()
  expect(s.panel.textContent).toContain('This video cannot be played here.')
})

test('frames marked sameAs start off; switching one on changes the request count', async () => {
  const s = await setup({ kept: [k(0), k(4), k(8), k(12), k(16, { sameAs: 0 })] })
  await s.toFrames()
  expect(s.dlg()!.textContent).toContain('4 frames, 2 requests')
  expect(s.dlg()!.textContent).toContain('same as 0:00')
  const box = s.dlg()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[4]!
  expect(box.checked).toBe(false)
  box.click(); await settle()
  expect(s.dlg()!.textContent).toContain('5 frames, 3 requests')
})

test('over 40 frames, Read tab is off and says why; no tab found says so', async () => {
  const s = await setup({ kept: Array.from({ length: 41 }, (_, i) => k(i)) })
  await s.toFrames()
  expect(s.btn('read')!.disabled).toBe(true)
  expect(s.dlg()!.textContent).toContain('At most 40 frames')
  const none = await setup({ kept: [] })
  await none.toFrames()
  expect(none.dlg()!.textContent).toContain('No tab was found')
})

test('a read inserts one From video section in one undo step, and the dialog closes while it reads', async () => {
  const waiting: (() => void)[] = [], go = () => waiting.splice(0).forEach(f => f())
  const s = await setup({ ai: req => new Promise(r => { waiting.push(() => r({ frames: req.images.map(i => frameOf(i.data[0]!)) })) }) })
  await s.toFrames()
  await s.click('read')
  expect(s.dlg()).toBeNull()
  expect(s.panel.textContent).toContain('Reading, 0 of 2 done')
  go(); await settle()
  expect(s.frets()).toEqual([0, 4, 8])
  expect(s.panel.textContent).toContain('Read 3 bars')
  s.app.store.undo()
  expect(s.frets()).toBeUndefined()
})

test('a failed request inserts nothing, and Retry continues', async () => {
  const s = await setup({ kept: [0, 1, 2, 3, 4, 5].map(t => k(t)), ai: (_r, call) => (call === 2 ? Promise.reject(new Error('Rate limited')) : undefined) })
  await s.toFrames(); await s.click('read')
  expect(s.panel.textContent).toContain('Rate limited')
  expect(s.frets()).toBeUndefined()
  await s.click('retry')
  expect(s.frets()).toEqual([0, 1, 2, 3, 4, 5])
  expect(s.calls.map(c => c.images.length)).toEqual([2, 2, 2, 2])
})

test('Read again fills the empty bar as its own undo step', async () => {
  let bad = true
  const s = await setup({ ai: async req => ({ frames: req.images.map(i => frameOf(i.data[0]!, i.data[0] === 4 && bad ? 'unread' : 'ok')) }) })
  await s.toFrames(); await s.click('read')
  expect(s.frets()).toEqual([0, '-', 8])
  expect(s.panel.textContent).toContain('could not read 0:04 (bar 2 left empty)')
  await s.click('reread') // still unreadable
  expect(s.frets()).toEqual([0, '-', 8])
  expect(s.panel.textContent).toContain('0:04 still could not be read')
  bad = false
  await s.click('reread')
  expect(s.frets()).toEqual([0, 4, 8])
  expect(s.btn('reread')).toBeNull()
  s.app.store.undo()
  expect(s.frets()).toEqual([0, '-', 8])
})

test('Read again refuses once the user has written in the bar, or removed it', async () => {
  let bad = true
  const s = await setup({ ai: async req => ({ frames: req.images.map(i => frameOf(i.data[0]!, i.data[0] === 4 && bad ? 'unread' : 'ok')) }) })
  await s.toFrames(); await s.click('read')
  bad = false
  const id = s.app.store.get().sections.find(x => x.name === 'From video')!.measureIds[1]!
  s.app.store.apply([{ type: 'setNote', measureId: id, beat: 0, string: 0, fret: 9 }])
  await s.click('reread')
  expect(s.frets()).toEqual([0, 9, 8])
  expect(s.panel.textContent).toContain('changed since it was read')
})

test('Cancel, Clear or closing the app during a read stops it and inserts nothing', async () => {
  for (const how of ['cancel', 'clear', 'destroy'] as const) {
    const waiting: (() => void)[] = [], go = () => waiting.splice(0).forEach(f => f())
    const s = await setup({ ai: req => new Promise(r => { waiting.push(() => r({ frames: req.images.map(() => frameOf(1)) })) }) })
    await s.toFrames(); await s.click('read')
    if (how === 'destroy') { s.app.destroy(); current = null } else if (how === 'clear') { await s.click('cancel'); await s.click('clear') } else await s.click('cancel')
    go(); await settle()
    expect(s.frets(), how).toBeUndefined()
    expect(s.aborted, how).toEqual([true, true])
    if (how !== 'cancel') expect(s.closed(), how).toBe(1)
  }
})

test('closing the dialog during a scan stops the scan and frees the video', async () => {
  let signal!: AbortSignal
  const s = await setup({ scan: (_src, o) => { signal = o.signal; return new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('Cancelled.')))) } })
  await s.drop('video/mp4'); await s.click('scan')
  expect(s.dlg()!.textContent).toContain('Looking for the tab')
  await s.click('close')
  expect(signal.aborted).toBe(true)
  expect(s.dlg()).toBeNull()
  expect(s.closed()).toBe(1)
})

test('a song whose string count changed during the read gives a message, and Retry costs nothing', async () => {
  const waiting: (() => void)[] = [], go = () => waiting.splice(0).forEach(f => f())
  const s = await setup({ ai: req => new Promise(r => { waiting.push(() => r({ frames: req.images.map(() => ({ ...frameOf(1), tuning: ['E', 'B', 'G', 'D', 'A', 'E'] })) })) }) })
  await s.toFrames(); await s.click('read')
  s.app.store.apply([{ type: 'setTuning', tuning: [64, 59, 55, 50, 45, 40, 35] }])
  go(); await settle()
  expect(s.panel.textContent).toContain('The image has 6 strings; the song has 7.')
  s.app.store.undo()
  await s.click('retry')
  expect(s.frets()).toEqual([1, 1, 1])
  expect(s.calls).toHaveLength(2)
})

test('recording: Stop opens the preview, Discard does not; not offered without support', async () => {
  const s = await setup()
  await s.click('record')
  expect(s.panel.textContent).toContain('Recording')
  await s.click('stop')
  expect(s.rec.stop).toHaveBeenCalled()
  s.rec.give(new Blob(['x'], { type: 'video/webm' })); await settle()
  expect(s.dlg()!.textContent).toContain('Screen recording')
  await s.click('close')
  await s.click('record'); await s.click('discard')
  expect(s.rec.discard).toHaveBeenCalled()
  expect(s.panel.textContent).not.toContain('Recording')
  expect((await setup({ canRecord: false })).btn('record')).toBeNull()
})

test('keys typed in the dialog do not reach the song; Escape closes it', async () => {
  const s = await setup()
  await s.drop('video/mp4')
  const key = (key: string) => s.dlg()!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  key('7')
  expect(s.app.store.get().measures[0]!.voices[0]!.beats[0]!.notes).toEqual([])
  key('Escape'); await settle()
  expect(s.dlg()).toBeNull()
})

test('Read again inside a scroll puts the better join in the song', async () => {
  const B = (fret: number, left: number, right: number, cutLeft = false, cutRight = false) => ({ ...frameOf(fret).bars[0]!, left, right, cutLeft, cutRight })
  const F = (bars: object[], readable = true) => ({ ...frameOf(0), readable, bars })
  // bars 0.5 wide; frames 0.4 apart
  const frames = [F([B(1, 0, 0.5), B(2, 0.5, 1)]), F([B(12, 0, 0.1, true), B(2, 0.1, 0.6), B(13, 0.6, 1, false, true)]), F([B(13, 0, 0.2, true), B(3, 0.2, 0.7), B(14, 0.7, 1, false, true)])]
  let bad = true
  const s = await setup({ kept: [k(0), k(4, { how: 'scroll', shift: 0.4 }), k(8, { how: 'scroll', shift: 0.4 })],
    ai: async req => ({ frames: req.images.map(i => (i.data[0] === 4 && bad ? F([], false) : frames[i.data[0]! / 4])) }) })
  await s.toFrames(); await s.click('read')
  expect(s.frets()).toContain('-')
  bad = false
  await s.click('reread')
  expect(s.frets()).toEqual([1, 2, 3, 14])
  s.app.store.undo()
  expect(s.frets()).toContain('-')
})

test('folding the panel while recording ends the recording', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    const s = await setup()
    await s.click('record')
    s.panel.hidden = true
    vi.advanceTimersByTime(1100)
    expect(s.rec.stop).toHaveBeenCalled()
  } finally { vi.useRealTimers() }
})

test('when no frame could be read, Retry asks the AI again', async () => {
  let bad = true
  const s = await setup({ ai: async req => ({ frames: req.images.map(i => frameOf(i.data[0]!, bad ? 'unread' : 'ok')) }) })
  await s.toFrames(); await s.click('read')
  expect(s.panel.textContent).toContain('could not be read')
  bad = false
  await s.click('retry')
  expect(s.frets()).toEqual([0, 4, 8])
})

test('long pictures say which part of the video they hold', async () => {
  const wide = (t: number, until: number, o = {}) => k(t, { strip: { width: 3, slices: [], until }, ...o })
  const s = await setup({ kept: [wide(0, 17), wide(5, 24, { how: 'scroll', shift: 0.5 }), wide(12, 30, { how: 'scroll', shift: 0.5 })] })
  await s.toFrames()
  expect(s.dlg()!.textContent).toContain('joined into 3 long pictures. Together they hold the tab from 0:00 to 0:30.')
  expect(s.dlg()!.textContent).toContain('3 long pictures, 3 requests')
})

const spot = { x: 0.4, y: 0.2, w: 0.2, h: 0.1 }
const fire = (el: Element, type: string, x: number, y: number) => el.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }), { pointerId: 1 }))
/** jsdom has no layout: the stage is 1000 x 500 */
const stageOf = () => { const st = document.querySelector<HTMLElement>('.tfv-stage')!; st.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500, x: 0, y: 0, toJSON: () => '' }); return st }

test('a video opens focused on the tab, and only that part is scanned', async () => {
  const scans: Parameters<VideoDeps['scan']>[1][] = []
  const s = await setup({ locate: async () => spot, scan: async (_v, o) => { scans.push(o); return [k(0)] } })
  await s.drop('video/mp4')
  expect(s.dlg()!.querySelector('.tfv-stage')!.classList.contains('focused')).toBe(true)
  expect(s.btn('whole')).not.toBeNull(); expect(s.btn('focus')).toBeNull()
  await s.click('scan')
  expect(scans[0]!.region).toEqual(spot)
  expect(scans[0]!.exact).toBe(true)
})

test('when the tab is not found the whole picture stays and a box is asked for', async () => {
  const scans: Parameters<VideoDeps['scan']>[1][] = []
  const s = await setup({ scan: async (_v, o) => { scans.push(o); return [k(0)] } })
  await s.drop('video/mp4')
  expect(s.dlg()!.textContent).toContain('Drag a box around it')
  expect(s.btn('focus')).not.toBeNull()
  await s.click('scan')
  expect(scans[0]!.region).toEqual({ x: 0, y: 0, w: 1, h: 1 })
  expect(scans[0]!.exact).toBe(false)
})

test('Whole picture goes back, Focus on tab looks again', async () => {
  let calls = 0
  const s = await setup({ locate: async () => { calls++; return spot } })
  await s.drop('video/mp4')
  await s.click('whole')
  expect(s.dlg()!.querySelector('.tfv-stage')!.classList.contains('focused')).toBe(false)
  await s.click('focus')
  expect(calls).toBe(2)
  expect(s.dlg()!.querySelector('.tfv-stage')!.classList.contains('focused')).toBe(true)
})

test('a drawn box focuses on the tab inside it, or on the box itself', async () => {
  const asked: object[] = []
  let answer: typeof spot | null = null
  const s = await setup({ locate: async (_v, o) => { asked.push(o.region); return asked.length === 1 ? null : answer } })
  await s.drop('video/mp4')
  const st = stageOf()
  fire(st, 'pointerdown', 300, 100); fire(st, 'pointermove', 700, 300); fire(st, 'pointerup', 700, 300); await settle()
  const box = asked[1] as typeof spot
  expect(box.x).toBeCloseTo(0.3); expect(box.w).toBeCloseTo(0.4); expect(box.y).toBeCloseTo(0.2); expect(box.h).toBeCloseTo(0.4)
  expect(s.dlg()!.querySelector('.tfv-stage')!.classList.contains('focused')).toBe(true)
})

test('the frame is corrected with the mouse and the keys, and used as it is', async () => {
  const scans: Parameters<VideoDeps['scan']>[1][] = []
  const s = await setup({ locate: async () => spot, scan: async (_v, o) => { scans.push(o); return [k(0)] } })
  await s.drop('video/mp4')
  const st = stageOf()
  // the view is x 0.384-0.616: the frame's right edge is at (0.6 - 0.384) / 0.232 of the stage
  const edge = 1000 * 0.216 / 0.232
  fire(st, 'pointerdown', edge, 250); fire(st, 'pointermove', edge + 50, 250); fire(st, 'pointerup', edge + 50, 250); await settle()
  document.querySelector('.tfv-mark')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })); await settle()
  await s.click('scan')
  const r = scans[0]!.region
  expect(r.x).toBeCloseTo(0.4); expect(r.w).toBeCloseTo(0.2 + 0.05 * 0.232)
  expect(r.y).toBeGreaterThan(0.2); expect(r.h).toBeCloseTo(0.1)
})

test('closing, or drawing, during the search wins over the search', async () => {
  let give: (r: typeof spot | null) => void = () => {}
  const signals: AbortSignal[] = []
  const s = await setup({ locate: (_v, o) => { signals.push(o.signal); return new Promise(r => { give = r }) } })
  await s.drop('video/mp4')
  expect(s.dlg()!.textContent).toContain('Looking for the tab')
  const first = give, st = stageOf()
  fire(st, 'pointerdown', 100, 100); fire(st, 'pointermove', 500, 300)
  expect(signals[0]!.aborted).toBe(true)
  first(spot); await settle()
  expect(st.classList.contains('focused')).toBe(false)
  fire(st, 'pointerup', 500, 300); await settle()
  await s.click('close')
  expect(signals.at(-1)!.aborted).toBe(true)
  give(spot); await settle()
  expect(s.dlg()).toBeNull()
})

test('a failing search leaves the dialog usable', async () => {
  const s = await setup({ locate: async () => { throw new Error('The video stopped responding at 0:05.') } })
  await s.drop('video/mp4')
  expect(s.dlg()!.textContent).toContain('The video stopped responding at 0:05.')
  expect(s.dlg()!.textContent).toContain('Drag a box around it')
  await s.click('scan')
  expect(s.btn('read')).not.toBeNull()
})

test('after Whole picture and Focus on tab the keys stay in the dialog', async () => {
  const s = await setup({ locate: async () => spot })
  await s.drop('video/mp4')
  for (const a of ['whole', 'focus']) {
    s.btn(a)!.focus(); await s.click(a)
    expect(s.dlg()!.contains(document.activeElement), a).toBe(true)
  }
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await settle()
  expect(s.dlg()).toBeNull()
})

test('holding an arrow key asks for few pictures, the last one for the final frame', async () => {
  const views: { y: number }[] = []
  const s = await setup({ locate: async () => spot, open: async () => ({ duration: 60, width: 640, height: 360, close: () => {}, gray: async () => { throw new Error('unused') }, png: async () => { throw new Error('unused') },
    thumbnail: async (_t, r) => { views.push(r); await new Promise(d => setTimeout(d, 5)); return 'data:,' } }) })
  await s.drop('video/mp4'); await new Promise(r => setTimeout(r, 40))
  const before = views.length
  for (let i = 0; i < 30; i++) document.querySelector('.tfv-mark')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }))
  await new Promise(r => setTimeout(r, 60))
  expect(views.length - before).toBeLessThanOrEqual(3)
  expect(views.at(-1)!.y).toBeGreaterThan(views[before - 1]!.y + 0.05)
})

test('changing the range during the search looks in the new range', async () => {
  const asked: number[] = [], signals: AbortSignal[] = []
  const s = await setup({ locate: (_v, o) => { asked.push(o.from); signals.push(o.signal); return asked.length === 1 ? new Promise(() => {}) : Promise.resolve(spot) } })
  await s.drop('video/mp4')
  const from = document.querySelector<HTMLInputElement>('[data-range="from"]')!
  from.value = '20'; from.dispatchEvent(new Event('input')); from.dispatchEvent(new Event('change')); await settle()
  expect(signals[0]!.aborted).toBe(true)
  expect(asked).toEqual([0, 20])
})
