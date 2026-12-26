/** The Settings window: how the app looks, new versions, earlier versions of the song, AI, and what this is. */
import { parseScore } from '../core/format'
import type { Score } from '../core/model'
import { tuningOptions } from './tunings'
import type { History, VersionInfo } from '../io/history'
import { DOWNLOAD_PAGE } from '../io/updates'
import type { AiAccess } from '../plugins/api'
import { standaloneSvg } from '../render/exportSvg'
import { ICONS } from './icons'
import type { ThemeChoice } from './theme'
import type { Updates } from './updateBar'

export type Page = 'general' | 'updates' | 'history' | 'ai' | 'about'
export interface SettingsDeps {
  version: string
  theme(): ThemeChoice
  setTheme(choice: ThemeChoice): void
  newTuning(): string
  setNewTuning(name: string): void
  history: Pick<History, 'list' | 'get'>
  /** puts an earlier version in place of the open song; the open one is kept first */
  restore(score: Score): void
  songName(): string
  updates?: Updates
  ai?: AiAccess
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, o: { class?: string; text?: string } = {}, ...kids: Node[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag)
  if (o.class) e.className = o.class
  if (o.text !== undefined) e.textContent = o.text
  e.append(...kids)
  return e
}
const button = (label: string, run: () => void, cls = 'chip') => { const b = el('button', { class: cls, text: label }); b.type = 'button'; b.addEventListener('click', run); return b }
let ids = 0
/** One setting: what it is at the left, the control at the right. */
function setting(title: string, hint: string, control: HTMLElement): HTMLElement {
  const id = `set-${++ids}`, name = el('div', { class: 'set-name', text: title })
  name.id = id
  control.setAttribute('aria-labelledby', id)
  return el('div', { class: 'set-row' }, el('div', { class: 'set-what' }, name, ...(hint ? [el('p', { text: hint })] : [])), control)
}
function toggle(on: boolean, change: (on: boolean) => void): HTMLInputElement {
  const i = el('input', { class: 'switch' })
  i.type = 'checkbox'
  i.setAttribute('role', 'switch')
  i.checked = on
  i.addEventListener('change', () => change(i.checked))
  return i
}

const day = (t: number) => new Date(t).setHours(0, 0, 0, 0)
/** "Today 14:05", "Yesterday 09:12", "12 March 18:40" */
export function when(at: number, now = Date.now()): string {
  const time = new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), days = Math.round((day(now) - day(at)) / 86_400_000)
  if (days === 0) return `Today ${time}`
  if (days === 1) return `Yesterday ${time}`
  const d = new Date(at), year = d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' as const }
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...year })} ${time}`
}
const WHY = { edit: 'while editing', save: 'saved', before: 'before it was replaced' } as const

export function openSettings(root: HTMLElement, deps: SettingsDeps, first: Page = 'general'): void {
  root.querySelector('.settings')?.remove()
  const back = document.activeElement, cleanups: (() => void)[] = []
  const PAGES: [Page, string, (() => HTMLElement[]) | null][] = [
    ['general', 'General', general], ['updates', 'Updates', deps.updates ? updates : null], ['history', 'History', history],
    ['ai', 'AI', deps.ai ? ai : null], ['about', 'About', about],
  ]
  const shown = PAGES.filter(p => p[2])
  const nav = el('nav', { class: 'set-nav' }), page = el('div', { class: 'set-page' })
  nav.setAttribute('aria-label', 'Settings')
  const close = () => { leave(); dlg.remove(); off?.(); if (back instanceof HTMLElement) back.focus() }
  const x = button('×', close, 'set-close')
  x.setAttribute('aria-label', 'Close settings')
  const box = el('div', { class: 'set-box' }, nav, page, x), dlg = el('div', { class: 'settings' }, box)
  dlg.setAttribute('role', 'dialog')
  dlg.setAttribute('aria-modal', 'true')
  dlg.tabIndex = -1 // a click beside the controls keeps the keyboard here
  dlg.setAttribute('aria-label', 'Settings')

  const leave = () => { for (const fn of cleanups.splice(0)) fn() }
  function go(id: Page) {
    leave()
    const [, title, build] = shown.find(p => p[0] === id) ?? shown[0]!
    for (const b of nav.children) b.setAttribute('aria-current', String((b as HTMLElement).dataset.page === id))
    page.replaceChildren(el('h2', { text: title }), ...build!())
    page.scrollTop = 0
  }
  for (const [id, title] of shown) { const b = button(title, () => go(id), ''); b.dataset.page = id; nav.append(b) }
  const mark = () => nav.querySelector('[data-page="updates"]')?.classList.toggle('news', deps.updates?.state().is === 'found')
  mark()
  const off = deps.updates?.subscribe(mark)

  // ---- pages ----
  function general(): HTMLElement[] {
    const themes: [ThemeChoice, string][] = [['light', 'Light'], ['dark', 'Dark'], ['system', 'Same as system']]
    const group = el('div', { class: 'seg' })
    group.setAttribute('role', 'radiogroup')
    for (const [value, label] of themes) {
      const i = el('input')
      Object.assign(i, { type: 'radio', name: 'theme', value, checked: deps.theme() === value })
      i.addEventListener('change', () => deps.setTheme(value))
      const shown = el('span')
      shown.innerHTML = ICONS[value]
      shown.append(label)
      group.append(el('label', {}, i, shown))
    }
    const tuning = el('select')
    tuning.append(...tuningOptions(localStorage))
    tuning.value = deps.newTuning()
    tuning.addEventListener('change', () => deps.setNewTuning(tuning.value))
    return [
      setting('Theme', 'Exported pictures are always light.', group),
      setting('Tuning of new songs', 'The open song does not change.', tuning),
    ]
  }

  function updates(): HTMLElement[] {
    const u = deps.updates!, status = el('div', { class: 'set-status' }), what = el('p', { class: 'set-big' }), more = el('p'), act = el('div', { class: 'set-act' })
    status.setAttribute('role', 'status')
    status.append(el('div', {}, what, more), act)
    const draw = () => {
      const s = u.state(), at = u.lookedAt(), look = (label: string) => button(label, () => { void u.look() })
      const say = (big: string, small: string, ...b: HTMLElement[]) => { what.textContent = big; more.textContent = small; act.replaceChildren(...b) }
      const looked = at ? `Last looked: ${when(at)}` : 'Not looked yet'
      status.classList.toggle('news', s.is === 'found' || s.is === 'installing')
      if (s.is === 'found') {
        if (s.canInstall) say(`${s.version} is out`, `You have ${deps.version}. The app closes, installs it and opens again with your song.`, button('Update now', () => { void u.install() }, 'btn'))
        else say(`${s.version} is out`, `You have ${deps.version}. Get the new one from ${DOWNLOAD_PAGE}`)
      } else if (s.is === 'installing') say(s.part === null || s.part < 1 ? `Downloading ${s.version}…` : `Installing ${s.version}…`, s.part === null ? '' : `${Math.round(s.part * 100)} %`)
      else if (s.is === 'looking') say('Looking for a new version…', `You have ${deps.version}`)
      else if (s.is === 'failed') say('Could not look for a new version', s.why, look('Try again'))
      else if (s.is === 'newest') say('This is the newest version', `${deps.version} · ${looked}`, look('Look again'))
      else say(`You have ${deps.version}`, looked, look('Look now'))
    }
    draw()
    cleanups.push(u.subscribe(draw))
    // whoever opens this page wants to know
    if (u.state().is === 'unknown') void u.look()
    return [status, setting('Look for new versions', 'When the app starts, and every few hours. It asks GitHub which version is the newest; nothing is downloaded before you say so.', toggle(u.isOn(), on => u.turn(on)))]
  }

  function history(): HTMLElement[] {
    const list = el('ul', { class: 'set-versions' }), side = el('div', { class: 'set-version' }), wrap = el('div', { class: 'set-history' }, list, side)
    const intro = el('p', { class: 'set-intro', text: `Earlier versions of ${deps.songName()}, kept on this computer while you edit and save. Older ones get fewer.` })
    let live = true
    cleanups.push(() => { live = false })
    const note = (text: string) => { wrap.replaceChildren(el('p', { class: 'set-empty', text })) }
    async function show(v: VersionInfo, b: HTMLButtonElement) {
      for (const o of list.querySelectorAll('button')) o.setAttribute('aria-pressed', String(o === b))
      const got = await deps.history.get(v.id).catch(() => null)
      if (!live || b.getAttribute('aria-pressed') !== 'true') return
      let score: Score | null = null
      try { score = got && parseScore(got.text) } catch { /* said below */ }
      if (!score) { side.replaceChildren(el('p', { class: 'set-empty', text: 'This version cannot be read any more.' })); return }
      const song = score, img = el('img')
      img.alt = 'The beginning of this version'
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(standaloneSvg(beginning(song), 760))}`
      side.replaceChildren(el('div', { class: 'set-paper' }, img), el('p', { text: 'The song as it is now is kept too, so you can come back.' }), button('Go back to this version', () => { close(); deps.restore(song) }, 'btn'))
    }
    void deps.history.list().then(all => {
      if (!live) return
      if (!all.length) { note('Nothing yet. Versions appear here as you edit and save.'); return }
      for (const v of all) {
        const b = button('', () => { void show(v, b) }, '')
        b.append(el('b', { text: when(v.at) }), el('span', { text: `${v.bars} ${v.bars === 1 ? 'bar' : 'bars'}, ${WHY[v.reason]}` }))
        list.append(el('li', {}, b))
      }
      const top = list.querySelector('button')!
      void show(all[0]!, top)
    }, () => { if (live) note('The earlier versions cannot be read right now.') })
    return [intro, wrap]
  }

  function ai(): HTMLElement[] {
    const line = el('p', { text: 'Looking…' }), a = deps.ai!
    void a.status().then(s => { line.textContent = s.problem ? `${s.label}. ${s.problem}` : s.label }, () => { line.textContent = 'Not known right now.' })
    const row = el('div', { class: 'set-row' }, el('div', { class: 'set-what' }, el('div', { class: 'set-name', text: 'Connected with' }), line), button('Change…', () => { close(); a.openSettings() }))
    return [el('p', { class: 'set-intro', text: 'Only Tab from image or video uses AI. Everything else works without it.' }), row]
  }

  function about(): HTMLElement[] {
    const row = (name: string, value: string) => el('div', { class: 'set-row' }, el('div', { class: 'set-name', text: name }), el('span', { class: 'set-value', text: value }))
    return [
      el('p', { class: 'set-intro', text: 'A guitar tab editor with standard notation. Free and open source.' }),
      row('Version', deps.version), row('Source and questions', 'github.com/0gulcandogann/tab-editor'), row('License', 'MIT'),
    ]
  }

  // ---- window ----
  dlg.addEventListener('mousedown', e => { if (e.target === dlg) close() })
  // nothing typed or pasted here may reach the song behind the window
  dlg.addEventListener('paste', e => e.stopPropagation())
  dlg.addEventListener('keydown', e => {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); close(); return }
    const at = [...nav.children].indexOf(document.activeElement as Element), step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (at >= 0 && step) { e.preventDefault(); const b = nav.children[(at + step + nav.children.length) % nav.children.length] as HTMLButtonElement; b.focus(); b.click(); return }
    if (e.key !== 'Tab') return
    // the keyboard stays inside
    const all = [...dlg.querySelectorAll<HTMLElement>('button, input, select')].filter(b => !(b as HTMLButtonElement).disabled), to = e.shiftKey ? all[0] : all[all.length - 1]
    if (document.activeElement === to) { e.preventDefault(); (e.shiftKey ? all[all.length - 1] : all[0])?.focus() }
  })
  root.append(dlg)
  go(first)
  ;(nav.querySelector('[aria-current="true"]') as HTMLButtonElement | null)?.focus()
}

/** The first bars of a song, enough for a picture. */
function beginning(score: Score, bars = 6): Score {
  let left = bars
  const songOrder = score.songOrder.filter(p => { const s = score.sections.find(x => x.id === p.sectionId); if (!s || left <= 0) return false; left -= s.measureIds.length; return true }).slice(0, bars)
  const used = new Set(songOrder.map(p => p.sectionId))
  let room = bars
  const sections = score.sections.filter(s => used.has(s.id)).map(s => { const measureIds = s.measureIds.slice(0, Math.max(1, room)); room -= measureIds.length; return { ...s, measureIds } })
  const keep = new Set(sections.flatMap(s => s.measureIds))
  return { ...score, songOrder, sections, measures: score.measures.filter(m => keep.has(m.id)) }
}
