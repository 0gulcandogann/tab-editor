// @vitest-environment jsdom
import { mountApp } from '../../src/ui/app'
import type { Edit } from '../../src/core/edits'

let current: { destroy(): void } | null = null
function mount() {
  current?.destroy()
  document.body.innerHTML = ''
  localStorage.clear()
  const root = document.createElement('div')
  document.body.append(root)
  const app = mountApp(root)
  current = app
  return { root, app }
}
afterEach(() => document.body.replaceChildren())

const rows = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.sec[data-placement]')]
const pos = (root: HTMLElement) => root.querySelector('.status .pos')!.textContent
const ev = (el: Element, type: string) => el.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }))

/** Riff 1 (2 bars) → Verse → Riff 1 */
function songApp() {
  const m = mount()
  const s = m.app.store.get()
  const riff = s.sections[0]!.id
  const edits: Edit[] = [
    { type: 'addMeasure', sectionId: riff, at: 1, measureId: 'R2' },
    { type: 'addSection', sectionId: 'V', name: 'Verse', measureId: 'V1', placementId: 'PV', at: 1 },
    { type: 'placeSection', sectionId: riff, placementId: 'PR2', at: 2 },
  ]
  m.app.store.apply(edits)
  return m
}

test('rows list song order with ×N and ⛓ for linked sections', () => {
  const { root, app } = songApp()
  app.store.apply([{ type: 'setRepeat', placementId: 'PV', repeat: 2 }])
  const r = rows(root)
  expect(r.map(x => x.querySelector('.sec-name')!.textContent)).toEqual(['Riff 1', 'Verse', 'Riff 1'])
  expect(r[1]!.textContent).toContain('×2')
  expect(r[0]!.querySelector('.sec-linked')).not.toBeNull()
  expect(r[1]!.querySelector('.sec-linked')).toBeNull()
  expect(r.every(x => x.getAttribute('draggable') === 'true')).toBe(true)
})

test('click jumps the cursor to that placement', () => {
  const { root } = songApp()
  ;(rows(root)[2]!.querySelector('.sec-name') as HTMLElement).click()
  expect(pos(root)).toMatch(/^bar 4 · beat 1/)
  expect(rows(root)[2]!.classList.contains('on')).toBe(true)
})

test('rename via double-click input: Enter applies, Escape cancels, digits do not write frets', () => {
  const { root, app } = songApp()
  ev(rows(root)[1]!.querySelector('.sec-name')!, 'dblclick')
  let input = root.querySelector<HTMLInputElement>('input[data-role="rename"]')!
  expect(input.value).toBe('Verse')
  input.value = 'Chorus 2'
  input.dispatchEvent(new KeyboardEvent('keydown', { key: '2', bubbles: true }))
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  expect(app.store.get().sections.find(s => s.id === 'V')!.name).toBe('Chorus 2')
  expect(app.store.get().measures.every(m => m.voices[0]!.beats.every(b => b.notes.length === 0))).toBe(true)
  ev(rows(root)[1]!.querySelector('.sec-name')!, 'dblclick')
  input = root.querySelector<HTMLInputElement>('input[data-role="rename"]')!
  input.value = 'Nope'
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(app.store.get().sections.find(s => s.id === 'V')!.name).toBe('Chorus 2')
  expect(root.querySelector('input[data-role="rename"]')).toBeNull()
})

test('repeat +/- buttons apply setRepeat within 1..16', () => {
  const { root, app } = songApp()
  const op = (o: string) => (rows(root)[1]!.querySelector(`[data-op="${o}"]`) as HTMLElement).click()
  op('repeat-inc'); op('repeat-inc')
  expect(app.store.get().songOrder[1]!.repeat).toBe(3)
  op('repeat-dec'); op('repeat-dec'); op('repeat-dec')
  expect(app.store.get().songOrder[1]!.repeat).toBe(1)
})

test('unlink button appears only for linked rows and unlinks', () => {
  const { root, app } = songApp()
  expect(rows(root)[1]!.querySelector('[data-op="unlink"]')).toBeNull()
  ;(rows(root)[2]!.querySelector('[data-op="unlink"]') as HTMLElement).click()
  const s = app.store.get()
  expect(s.songOrder[2]!.sectionId).not.toBe(s.songOrder[0]!.sectionId)
  expect(rows(root)[0]!.querySelector('.sec-linked')).toBeNull()
})

test('remove deletes the row; the only row has no remove button', () => {
  const { root, app } = songApp()
  ;(rows(root)[1]!.querySelector('[data-op="remove"]') as HTMLElement).click()
  expect(app.store.get().songOrder.map(p => p.id)).not.toContain('PV')
  const solo = mount()
  expect(rows(solo.root)[0]!.querySelector('[data-op="remove"]')).toBeNull()
})

test('drag a row onto another reorders the song', () => {
  const { root, app } = songApp()
  const first = app.store.get().songOrder[0]!.id
  ev(rows(root)[0]!, 'dragstart')
  ev(rows(root)[2]!, 'dragover')
  ev(rows(root)[2]!, 'drop')
  expect(app.store.get().songOrder.map(p => p.id)).toEqual(['PV', 'PR2', first])
})

test('add menu: New section adds "Section 2" after the cursor and jumps to it; an existing entry places it again', () => {
  const { root, app } = mount()
  ;(root.querySelector('.sec.add') as HTMLElement).click()
  const menu = root.querySelector('.add-menu')!
  expect([...menu.querySelectorAll('[data-op]')].map(x => x.textContent)).toEqual(['New section', 'Riff 1'])
  ;(menu.querySelector('[data-op="add-new"]') as HTMLElement).click()
  let s = app.store.get()
  expect(s.sections.map(x => x.name)).toEqual(['Riff 1', 'Section 2'])
  expect(pos(root)).toMatch(/^bar 2 ·/)
  expect(root.querySelector('.add-menu')).toBeNull()
  ;(root.querySelector('.sec.add') as HTMLElement).click()
  ;(root.querySelector('.add-menu [data-op="place"][data-section="' + s.sections[0]!.id + '"]') as HTMLElement).click()
  s = app.store.get()
  expect(s.songOrder.map(p => p.sectionId)).toEqual([s.sections[0]!.id, s.sections[1]!.id, s.sections[0]!.id])
})

test('the cursor stays on the same music when rows above it are moved or removed', () => {
  const { root } = songApp()
  ;(rows(root)[1]!.querySelector('.sec-name') as HTMLElement).click() // Verse, bar 3
  const onName = () => root.querySelector('.sec.on .sec-name')!.textContent
  expect(onName()).toBe('Verse')
  ev(rows(root)[2]!, 'dragstart'); ev(rows(root)[0]!, 'dragover'); ev(rows(root)[0]!, 'drop')
  expect(onName()).toBe('Verse')
  expect(pos(root)).toMatch(/^bar 5 ·/) // Riff (2) + Riff (2) now come before Verse
  ;(rows(root)[0]!.querySelector('[data-op="remove"]') as HTMLElement).click()
  expect(onName()).toBe('Verse')
  expect(pos(root)).toMatch(/^bar 3 ·/)
})
