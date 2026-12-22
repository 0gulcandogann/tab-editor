/** The pop-up at the bottom that offers a new version. */
import { DOWNLOAD_PAGE, updateSettings, type Update, type Updater } from '../io/updates'

export interface UpdateBar {
  /** looks now, and also says when there is nothing new */
  checkNow(): Promise<void>
  isOn(): boolean
  toggle(): boolean
}
export function mountUpdates(el: HTMLElement, deps: { updater: Updater; storage: Storage; notify(message: string): void; beforeInstall(): Promise<void>; now?(): number }): UpdateBar {
  const settings = updateSettings(deps.storage, deps.now)
  let busy = false

  function offer(update: Update, canInstall: boolean) {
    el.replaceChildren()
    const text = document.createElement('span'), title = `tab.editor ${update.version} is out`
    text.textContent = canInstall ? title : `${title}: ${DOWNLOAD_PAGE}`
    const progress = (part: number | null) => { el.style.setProperty('--done', `${Math.round((part ?? 0) * 100)}%`) }
    progress(0)
    const button = (label: string, run: () => void) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.addEventListener('click', run); return b }
    const later = button(canInstall ? 'Later' : 'OK', () => { settings.later(update.version); el.hidden = true })
    el.append(text)
    if (canInstall) {
      const go = button('Update', async () => {
        if (busy) return
        busy = go.disabled = later.disabled = true
        el.classList.add('busy')
        try {
          await deps.beforeInstall()
          text.textContent = 'Downloading…'
          await update.install(part => { progress(part); text.textContent = part === null ? 'Downloading…' : part < 1 ? `Downloading ${Math.round(part * 100)} %` : 'Installing…' })
        } catch (e) {
          text.textContent = title
          progress(0)
          deps.notify(`The update did not work: ${e instanceof Error ? e.message : String(e)}. You can also get it from ${DOWNLOAD_PAGE}`)
        }
        busy = go.disabled = later.disabled = false
        el.classList.remove('busy')
      })
      go.className = 'go'
      el.append(go)
    }
    el.append(later)
    el.hidden = false
  }
  async function look(): Promise<boolean> {
    settings.asked()
    const update = await deps.updater.check()
    if (!update) return false
    offer(update, await deps.updater.canInstall())
    return true
  }
  // at start: quiet, also about having no connection
  if (settings.isDue()) void (async () => {
    settings.asked()
    try {
      const update = await deps.updater.check()
      if (update && !settings.isQuiet(update.version)) offer(update, await deps.updater.canInstall())
    } catch (e) { console.warn('update check failed', e) }
  })()
  return {
    async checkNow() {
      if (busy) return
      try { if (!await look()) deps.notify('This is the newest version.') } catch (e) { deps.notify(`Could not look for a new version: ${e instanceof Error ? e.message : String(e)}`) }
    },
    isOn: () => settings.isOn(),
    toggle() { settings.turn(!settings.isOn()); return settings.isOn() },
  }
}
