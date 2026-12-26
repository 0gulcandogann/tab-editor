// @vitest-environment jsdom
import { applyEdit, type Edit } from '../../src/core/edits'
import { serializeScore } from '../../src/core/format'
import { createScore, type Score } from '../../src/core/model'
import { createStore } from '../../src/core/store'
import { TUNINGS } from '../../src/core/tuning'
import { createPluginHost } from '../../src/plugins/host'
import { createRiffsPlugin } from '../../src/plugins/riffs'
import { freeName, riffEdits, riffFrom } from '../../src/plugins/riffs/riff'
import { idbRiffs, memoryRiffs, type RiffStore } from '../../src/plugins/riffs/store'

const wait = () => new Promise(r => setTimeout(r, 5))
const run = (s: Score, edits: Edit[]) => edits.reduce(applyEdit, s)
/** two sections: "Riff 1" (4/4) with one note, "Chorus" in 3/4 with two bars */
function song(tuning = TUNINGS['Drop D']!): Score {
  const s = createScore({ tuning }), m = s.measures[0]!.id
  return run(s, [
    { type: 'setNote', measureId: m, beat: 0, string: 5, fret: 3 }, { type: 'setKeySignature', keySignature: -1 },
    { type: 'addSection', sectionId: 'C', name: 'Chorus', measureId: 'c1', placementId: 'pc', at: 1 }, { type: 'setTimeSignature', measureId: 'c1', timeSignature: { num: 3, den: 4 } },
    { type: 'setNote', measureId: 'c1', beat: 0, string: 0, fret: 12 }, { type: 'toggleNoteFlag', measureId: 'c1', beat: 0, string: 0, flag: 'tieFromPrev' },
    { type: 'addMeasure', sectionId: 'C', at: 1, measureId: 'c2' }, { type: 'setNote', measureId: 'c2', beat: 0, string: 1, fret: 5 },
  ])
}

test('a riff has its bars, tuning, key and meter, and its own ids', () => {
  const s = song(), r = riffFrom(s, ['c2'], 'Tail')!
  expect(r).toMatchObject({ tuning: TUNINGS['Drop D'], keySignature: -1, meta: { title: 'Tail' }, measures: [{ timeSignature: { num: 3, den: 4 } }] })
  expect(r.measures[0]!.id).not.toBe('c2')
  // bars of two sections keep both meters, and the tie from outside is gone
  const both = riffFrom(s, [s.measures[0]!.id, 'c1', 'c2'], 'All')!
  expect(both.measures.map(m => m.timeSignature)).toEqual([{ num: 4, den: 4 }, { num: 3, den: 4 }, undefined])
  expect(riffFrom(s, ['c1'], 'x')!.measures[0]!.voices[0]!.beats[0]!.notes[0]).toEqual({ string: 0, fret: 12 })
  expect(riffFrom(s, ['gone'], 'x')).toBeNull()
})
test('in an empty song a riff brings its tuning and key along', () => {
  const r = riffFrom(song(), ['c1', 'c2'], 'Chorus')!
  const empty = createScore(), got = run(empty, riffEdits(empty, r, 'Chorus', null).edits)
  expect(got).toMatchObject({ tuning: TUNINGS['Drop D'], keySignature: -1, sections: [{ name: 'Chorus' }] })
  expect(got.measures).toHaveLength(2)
})
test('in another song it becomes a section after the given one, twice if wanted, and changes nothing else', () => {
  const s = song(TUNINGS['Standard E']), r = riffFrom(song(), ['c1'], 'Chorus')!
  const one = run(s, riffEdits(s, r, 'Chorus', s.songOrder[0]!.id).edits), two = run(one, riffEdits(one, r, 'Chorus', null).edits)
  expect(two.songOrder.map(p => two.sections.find(x => x.id === p.sectionId)!.name)).toEqual(['Riff 1', 'Chorus (2)', 'Chorus', 'Chorus (3)'])
  expect(two.tuning).toEqual(TUNINGS['Standard E'])
  expect(two.keySignature).toBe(s.keySignature)
})
test('a riff that needs more strings than the song has is refused with a reason', () => {
  const seven = run(createScore({ tuning: TUNINGS['7 strings, drop A']! }), []), withLow = run(seven, [{ type: 'setNote', measureId: seven.measures[0]!.id, beat: 0, string: 6, fret: 0 }])
  const r = riffFrom(withLow, [withLow.measures[0]!.id], 'Low')!
  expect(() => riffEdits(song(), r, 'Low', null)).toThrow('"Low" uses 7 strings; this song has 6.')
})
test('names that are taken get a number', () => { expect(freeName('Riff 1', ['Riff 1', 'Riff 1 (2)'])).toBe('Riff 1 (3)') })

async function open(store: RiffStore, score = song()) {
  const s = createStore(score), said: string[] = []
  let picked: string[] | null = null
  const host = createPluginHost({ store: s, getSelection: () => (picked ? { measureIds: picked } : null), editor: { cursorSection: () => ({ sectionId: 'C', placementId: 'pc' }), reveal: () => {} }, report: (_, e) => { throw e }, notify: m => said.push(m) })
  await host.activate([createRiffsPlugin(store)], () => {})
  const box = document.createElement('div')
  document.body.replaceChildren(box)
  const stop = host.panels()[0]!.mount(box) as () => void
  await wait()
  return { s, box, said, stop, host, pick: (ids: string[] | null) => { picked = ids; host.emit('selectionChanged') }, click: (text: string) => { ([...box.querySelectorAll('button')].find(b => b.textContent === text) as HTMLButtonElement).click(); return wait() } }
}
test('the panel keeps a section or the selected bars, adds them, renames, deletes and brings back', async () => {
  const p = await open(memoryRiffs())
  expect(p.box.textContent).toContain('Riffs you keep stay here')
  await p.click('Keep this section')
  const input = p.box.querySelector<HTMLInputElement>('input.riff-name')!
  input.value = '  <img src=x onerror=alert(1)>  '
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  await wait()
  expect(p.box.querySelector('.riff-name')!.textContent).toBe('<img src=x onerror=alert(1)>')
  expect(p.box.querySelectorAll('.riff img')).toHaveLength(1)
  p.pick(['c1'])
  expect(p.box.querySelector('.riff-keep')!.textContent).toBe('Keep the selected bar')
  const before = p.s.get()
  await p.click('Add')
  expect(p.s.get().songOrder).toHaveLength(3)
  p.s.undo()
  expect(p.s.get()).toEqual(before)
  await p.click('Delete')
  expect(p.box.querySelectorAll('.riff')).toHaveLength(0)
  await p.click('Undo')
  expect(p.box.querySelectorAll('.riff')).toHaveLength(1)
  p.stop()
})
test('Enter or Escape without a change just closes the name box', async () => {
  for (const key of ['Enter', 'Escape']) {
    const p = await open(memoryRiffs())
    await p.click('Keep this section')
    p.box.querySelector('input.riff-name')!.dispatchEvent(new KeyboardEvent('keydown', { key }))
    await wait()
    expect(p.box.querySelector('input.riff-name')).toBeNull()
    expect(p.box.querySelector('.riff-name')!.textContent).toBe('Chorus')
    p.stop()
  }
})
test('bars without notes are not kept', async () => {
  const p = await open(memoryRiffs(), run(createScore(), [{ type: 'addSection', sectionId: 'C', name: 'Chorus', measureId: 'c1', placementId: 'pc', at: 1 }]))
  await p.click('Keep this section')
  expect(p.said).toEqual(['There are no notes in these bars yet.'])
})
test('without storage nothing pretends to be kept', async () => {
  const p = await open(idbRiffs(null as unknown as IDBFactory))
  expect(p.box.textContent).toContain('cannot be kept or shown right now')
  await p.click('Keep this section')
  expect(p.said[0]).toMatch(/^The riff could not be kept/)
})
test('a riff that cannot be read any more can still be deleted', async () => {
  const store = memoryRiffs()
  await store.put({ id: 'x', name: 'Old', at: 1, text: serializeScore(song()).slice(0, 40) })
  const p = await open(store)
  expect(p.box.textContent).toContain('This riff cannot be read.')
  await p.click('Delete')
  expect(await store.list()).toEqual([])
})

/** Browsers tell an input that it lost the focus when it is taken out of the page; jsdom does not. */
function likeABrowser() {
  const real = Element.prototype.replaceChildren
  vi.spyOn(Element.prototype, 'replaceChildren').mockImplementation(function (this: Element, ...kids) {
    const on = document.activeElement
    if (on && on !== this && this.contains(on) && on.tagName === 'INPUT') on.dispatchEvent(new FocusEvent('blur'))
    real.apply(this, kids)
  })
}
const type = (p: { box: HTMLElement }, name: string, key?: string) => { const i = p.box.querySelector<HTMLInputElement>('input.riff-name')!; i.value = name; i.dispatchEvent(new Event('input')); if (key) i.dispatchEvent(new KeyboardEvent('keydown', { key })); return wait() }
const names = (p: { box: HTMLElement }) => [...p.box.querySelectorAll('b.riff-name')].map(b => b.textContent)
describe('in a real browser', () => {
  beforeEach(likeABrowser)
  afterEach(() => { vi.restoreAllMocks() })
  test('a riff can be named right after it was kept', async () => {
    const p = await open(memoryRiffs())
    await p.click('Keep this section')
    await type(p, 'Solo', 'Enter')
    expect(names(p)).toEqual(['Solo'])
    expect(p.box.querySelector('input.riff-name')).toBeNull()
  })
  test('deleting the riff that is being named deletes it', async () => {
    const store = memoryRiffs(), p = await open(store)
    await p.click('Keep this section')
    await type(p, 'Other')
    await p.click('Delete')
    expect(await store.list()).toEqual([])
    expect(p.box.textContent).toContain('"Chorus" deleted.')
  })
  test('naming one and then going on to another keeps the first name', async () => {
    const p = await open(memoryRiffs())
    await p.click('Keep this section'); await type(p, 'One', 'Enter')
    await p.click('Keep this section'); await type(p, 'Two')
    ;[...p.box.querySelectorAll('.riff')].find(r => r.textContent!.includes('One'))!.querySelectorAll<HTMLButtonElement>('.riff-op')[0]!.click()
    await wait()
    expect(p.box.querySelector<HTMLInputElement>('input.riff-name')!.value).toBe('One')
    expect(names(p)).toEqual(['Two'])
  })
})
test('an empty song says what the riff changed, and keeps a name the user gave its section', async () => {
  const riff = riffFrom({ ...song(), capo: 2 }, ['c2'], 'Low')!, store = memoryRiffs()
  await store.put({ id: 'r', name: 'Low', at: 1, text: serializeScore(riff) })
  const blank = createScore(), p = await open(store, run(blank, [{ type: 'renameSection', sectionId: blank.sections[0]!.id, name: 'Intro' }]))
  await p.click('Add')
  expect(p.said.join()).toContain('capo 2')
  expect(p.s.get().sections[0]!.name).toBe('Intro')
  expect(p.s.get().tuning).toEqual(TUNINGS['Drop D'])
})
