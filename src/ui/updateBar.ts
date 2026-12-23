/** New versions of the app: what is known about them, and the pop-up at the bottom that offers one. */
import { DOWNLOAD_PAGE, updateSettings, type Update, type Updater } from '../io/updates'

export type UpdateState =
  | { is: 'unknown' } | { is: 'looking' } | { is: 'newest' } | { is: 'failed'; why: string }
  | { is: 'found'; version: string; canInstall: boolean }
  /** `part` is 0-1, or null while the size is not known */
  | { is: 'installing'; version: string; part: number | null }

export interface Updates {
  state(): UpdateState
  /** when it was last looked for, or null */
  lookedAt(): number | null
  subscribe(fn: () => void): () => void
  look(): Promise<void>
  install(): Promise<void>
  later(): void
  isOn(): boolean
  turn(on: boolean): void
}
interface Deps { updater: Updater; storage: Storage; notify(message: string): void; beforeInstall(): Promise<void>; now?(): number }

export function createUpdates(deps: Deps): Updates & { start(): Promise<void>; stop(): void; popUp(): boolean } {
  const settings = updateSettings(deps.storage, deps.now), fns = new Set<() => void>()
  let state: UpdateState = { is: 'unknown' }, update: Update | null = null, popUp = false, timer: ReturnType<typeof setInterval> | undefined
  const set = (s: UpdateState) => { state = s; for (const fn of [...fns]) fn() }

  /** Looks without saying so: with no connection everything stays as it was. */
  async function lookQuietly() {
    if (state.is === 'looking' || state.is === 'installing') return
    settings.asked()
    try {
      const found = await deps.updater.check(), canInstall = found ? await deps.updater.canInstall() : false
      // meanwhile the user may have asked, or started to install
      if ((state as UpdateState).is === 'looking' || (state as UpdateState).is === 'installing') return
      update = found
      if (found && !settings.isQuiet(found.version)) popUp = true
      set(found ? { is: 'found', version: found.version, canInstall } : { is: 'newest' })
    } catch (e) { console.warn('update check failed', e instanceof Error ? e.message : String(e)) }
  }
  async function look() {
    if (state.is === 'looking' || state.is === 'installing') return
    set({ is: 'looking' })
    settings.asked()
    try {
      update = await deps.updater.check()
      const canInstall = update ? await deps.updater.canInstall() : false
      set(update ? { is: 'found', version: update.version, canInstall } : { is: 'newest' })
    } catch (e) { set({ is: 'failed', why: e instanceof Error ? e.message : String(e) }) }
  }
  return {
    state: () => state,
    lookedAt: () => settings.lastAsked(),
    subscribe(fn) { fns.add(fn); return () => fns.delete(fn) },
    look,
    async install() {
      if (state.is !== 'found' || !update || !state.canInstall) return
      const found = state, { version } = state
      popUp = true
      set({ is: 'installing', version, part: null })
      try {
        await deps.beforeInstall()
        await update.install(part => set({ is: 'installing', version, part }))
      } catch (e) {
        deps.notify(`The update did not work: ${e instanceof Error ? e.message : String(e)}. You can also get it from ${DOWNLOAD_PAGE}`)
      }
      set(found)
    },
    later() { if (state.is === 'found') settings.later(state.version); popUp = false; set(state) },
    isOn: () => settings.isOn(),
    turn: on => settings.turn(on),
    /** whether the pop-up may show: not again for a version the user has put off */
    popUp: () => popUp,
    /** looks at every start, and again now and then while the app stays open */
    async start() {
      timer = setInterval(() => { if (settings.isDue()) void lookQuietly() }, 10 * 60 * 1000)
      if (settings.isOn()) await lookQuietly()
    },
    stop: () => clearInterval(timer),
  }
}

export interface UpdateBar extends Updates {
  /** looks now, and also says when there is nothing new */
  checkNow(): Promise<void>
  /** the app is closed: no more looking */
  stop(): void
}
export function mountUpdates(el: HTMLElement, deps: Deps): UpdateBar {
  const updates = createUpdates(deps)
  let forced = false
  const button = (label: string, run: () => void) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.addEventListener('click', run); return b }
  function draw() {
    const s = updates.state()
    el.hidden = !(s.is === 'installing' || (s.is === 'found' && (updates.popUp() || forced)))
    el.classList.toggle('busy', s.is === 'installing')
    if (el.hidden) return
    const text = document.createElement('span')
    if (s.is === 'installing') {
      text.textContent = s.part === null ? 'Downloading…' : s.part < 1 ? `Downloading ${Math.round(s.part * 100)} %` : 'Installing…'
      el.style.setProperty('--done', `${Math.round((s.part ?? 0) * 100)}%`)
      el.replaceChildren(text)
    } else if (s.is === 'found') {
      const title = `tab.editor ${s.version} is out`
      text.textContent = s.canInstall ? title : `${title}: ${DOWNLOAD_PAGE}`
      const later = button(s.canInstall ? 'Later' : 'OK', () => { forced = false; updates.later() })
      if (!s.canInstall) { el.replaceChildren(text, later); return }
      const go = button('Update', () => { void updates.install() })
      go.className = 'go'
      el.replaceChildren(text, go, later)
    }
  }
  updates.subscribe(draw)
  void updates.start()
  return {
    ...updates,
    async checkNow() {
      if (updates.state().is === 'installing') return
      forced = true
      await updates.look()
      const s = updates.state()
      if (s.is === 'newest') deps.notify('This is the newest version.')
      if (s.is === 'failed') deps.notify(`Could not look for a new version: ${s.why}`)
      draw()
    },
  }
}
