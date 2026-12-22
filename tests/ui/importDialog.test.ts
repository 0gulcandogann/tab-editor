// @vitest-environment jsdom
import { mountApp, type App } from '../../src/ui/app'
import { checkLink, isLink } from '../../src/io/fetchPage'

const TAB = ['e|-0-2-3-5-|', 'B|---------|', 'G|---------|', 'D|---------|', 'A|---------|', 'E|---------|'].join('\n')
const BASS = ['G|-0-2-|', 'D|-----|', 'A|-----|', 'E|-----|'].join('\n')
let app: App | null = null
function mount(o: Partial<Parameters<typeof mountApp>[1]> = {}) {
  app?.destroy(); document.body.innerHTML = ''; localStorage.clear()
  const root = document.createElement('div')
  document.body.append(root)
  app = mountApp(root, o)
  return { root, app, $: <T extends HTMLElement>(s: string) => root.querySelector<T>(s)! }
}
const key = (k: string, target: EventTarget = document) => { const e = new KeyboardEvent('keydown', { key: k, ctrlKey: k === 'i', bubbles: true, cancelable: true }); target.dispatchEvent(e); return e }
const type = (el: HTMLTextAreaElement, text: string) => { el.value = text; el.dispatchEvent(new Event('input', { bubbles: true })) }
const until = async (is: () => unknown) => { for (let i = 0; i < 200 && !is(); i++) await new Promise(r => setTimeout(r, 10)); expect(is()).toBeTruthy() }
const frets = (a: App) => a.store.get().measures.map(m => m.voices[0]!.beats.map(b => b.notes[0]?.fret ?? '-').join())
afterEach(() => { app?.destroy(); app = null })

test('pasted text tab is shown, says that the rhythm is a guess, and opens as a new unsaved song', async () => {
  const { app, $ } = mount()
  expect(key('i').defaultPrevented).toBe(true)
  type($('.import textarea'), `My Song\n\n${TAB}`)
  await until(() => !$<HTMLButtonElement>('[data-action="open"]').disabled)
  expect($('.import [data-role="status"]').textContent).toBe('My Song: 1 bar, 6 strings')
  expect($('.import [data-role="notes"]').textContent).toContain('the rhythm is a guess')
  expect($<HTMLImageElement>('.import-preview img').src).toContain('data:image/svg+xml')
  $('.import [data-action="open"]').click()
  expect($('.import')).toBeNull()
  expect(frets(app)).toEqual(['0,2,3,5'])
  expect($('[data-action="file"]').textContent).toBe('My Song.tabe •')
})
test('added to the song it comes after the part under the cursor, in one undo step', async () => {
  const { app, $ } = mount()
  key('i'); type($('.import textarea'), TAB)
  await until(() => !$<HTMLButtonElement>('[data-action="add"]').disabled)
  $('.import [data-action="add"]').click()
  expect(frets(app)).toEqual(['-', '0,2,3,5'])
  expect($('.status .pos').textContent).toContain('bar 2')
  app.store.undo()
  expect(frets(app)).toEqual(['-'])
})
test('another number of strings can only be a new song', async () => {
  const { $ } = mount()
  key('i'); type($('.import textarea'), BASS)
  await until(() => !$<HTMLButtonElement>('[data-action="open"]').disabled)
  expect($<HTMLButtonElement>('[data-action="add"]').disabled).toBe(true)
  expect($('.import [data-role="notes"]').textContent).toContain('only be opened as a new song')
})
test('unsaved work is asked about, and No keeps the song and the window', async () => {
  const { app, $ } = mount({ confirm: () => false })
  document.dispatchEvent(new KeyboardEvent('keydown', { key: '7', bubbles: true }))
  key('i'); type($('.import textarea'), TAB)
  await until(() => !$<HTMLButtonElement>('[data-action="open"]').disabled)
  $('.import [data-action="open"]').click()
  expect($('.import')).not.toBeNull()
  expect(frets(app)[0]).toContain('7')
})
test('typing in the window does not write into the song; Escape closes it', () => {
  const { app, $ } = mount()
  key('i')
  key('5', $('.import textarea'))
  expect(frets(app)).toEqual(['-'])
  key('Escape', $('.import textarea'))
  expect($('.import')).toBeNull()
})
test('a link is only asked for on Enter or a click, and the page is read', async () => {
  const asked: string[] = []
  const { $ } = mount({ fetchPage: async l => { asked.push(l); return new TextEncoder().encode(`<!DOCTYPE html><html><head><title>Riffs</title></head><body><h1>The Riff</h1><script>var x = "e|--1--|"</script><pre>${TAB}</pre></body></html>`) } })
  key('i'); type($('.import textarea'), 'https://example.com/riff')
  await new Promise(r => setTimeout(r, 300))
  expect(asked).toEqual([])
  key('Enter', $('.import textarea'))
  await until(() => !$<HTMLButtonElement>('[data-action="open"]').disabled)
  expect(asked).toEqual(['https://example.com/riff'])
  expect($('.import [data-role="status"]').textContent).toBe('The Riff: 1 bar, 6 strings')
})
test('sites that do not allow it are not asked; in a browser links say what to do', async () => {
  let asked = 0
  const { $ } = mount({ fetchPage: async () => { asked++; return new Uint8Array() } })
  key('i'); type($('.import textarea'), 'https://tabs.ultimate-guitar.com/tab/1')
  $('.import [data-action="get"]').click()
  await until(() => /does not allow apps/.test($('.import [data-role="status"]').textContent!))
  expect(asked).toBe(0)
  const web = mount()
  key('i'); type(web.$('.import textarea'), 'https://example.com/a')
  web.$('.import [data-action="get"]').click()
  expect(web.$('.import [data-role="status"]').textContent).toContain('only be opened in the desktop app')
})
test('a late answer to an earlier link is dropped', async () => {
  let answer: (b: Uint8Array) => void = () => {}
  const { $ } = mount({ fetchPage: () => new Promise(r => { answer = r }) })
  key('i'); type($('.import textarea'), 'https://example.com/a')
  $('.import [data-action="get"]').click()
  type($('.import textarea'), 'something else')
  answer(new TextEncoder().encode(TAB))
  await new Promise(r => setTimeout(r, 400))
  expect($<HTMLButtonElement>('[data-action="open"]').disabled).toBe(true)
  expect($('.import [data-role="status"]').textContent).toContain('No tab was found')
})
test('a dropped file opens the window; one of another kind only a message, and the page stays', async () => {
  const { $ } = mount()
  const drop = (f: File) => { const e = new Event('drop', { bubbles: true, cancelable: true }); Object.assign(e, { dataTransfer: { files: [f], types: ['Files'] } }); document.dispatchEvent(e); return e }
  expect(drop(new File(['x'], 'photo.heic')).defaultPrevented).toBe(true)
  expect($('.import')).toBeNull(); expect($('.toast').textContent).toContain('photo.heic cannot be opened')
  drop(Object.assign(new File([TAB], 'riff.txt'), { arrayBuffer: async () => new TextEncoder().encode(TAB).buffer }))
  await until(() => $('.import') && !$<HTMLButtonElement>('[data-action="open"]').disabled)
})
test('links are told from text, and made safe', () => {
  expect(isLink(' https://a.b/c ')).toBe(true); expect(isLink('see https://a.b/c')).toBe(false)
  expect(checkLink('http://a.b/c')).toBe('https://a.b/c')
  for (const bad of ['https://u:p@a.b/', 'https://www.songsterr.com/x']) expect(() => checkLink(bad)).toThrow()
})
test('keys and pastes in the window never reach the song, also from its buttons', () => {
  const { app, $ } = mount()
  key('i')
  const b = $('.import [data-action="file"]')
  key('7', b); key('Backspace', b)
  expect(key('Enter', b).defaultPrevented).toBe(false)
  expect(frets(app)).toEqual(['-'])
  key('Escape', b)
  expect($('.import')).toBeNull()
})
test('a part in another tuning is added with a word about it', async () => {
  const { $ } = mount()
  key('i'); type($('.import textarea'), `Tuning: Drop D\nCapo: 2\n${TAB}`)
  await until(() => !$<HTMLButtonElement>('[data-action="add"]').disabled)
  expect($('.import [data-role="notes"]').textContent).toMatch(/another tuning.*frets are kept/)
})
