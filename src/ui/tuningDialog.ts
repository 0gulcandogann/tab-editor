/** The window for a tuning of one's own: how many strings, and the note of each. */
import { pitchName, TUNINGS } from '../core/tuning'
import { OWN } from './tunings'

export interface TuningDeps {
  tuning: number[]
  /** the user's name for the tuning the song is in, if it is one of theirs */
  name?: string
  /** returns why the song cannot have this tuning, or null when it has it now */
  use(tuning: number[], name: string): string | null
  forget?(): void
}
const LOWEST = 12, HIGHEST = 84, FEWEST = 4, MOST = 8
/** Scientific pitch, so that the octave can be told: E2 is the low string of a guitar. */
const noteText = (midi: number) => `${pitchName(midi)}${Math.floor(midi / 12) - 1}`

export function openTuning(root: HTMLElement, deps: TuningDeps): void {
  root.querySelector('.tuning-dialog')?.remove()
  const back = document.activeElement, tuning = [...deps.tuning], away: number[] = []
  const dlg = document.createElement('div')
  dlg.className = 'ai-settings tuning-dialog'
  dlg.setAttribute('role', 'dialog')
  dlg.setAttribute('aria-modal', 'true')
  dlg.tabIndex = -1 // a click beside the controls keeps the keyboard here
  dlg.setAttribute('aria-label', 'Your own tuning')
  dlg.innerHTML = `
    <div class="ai-box">
      <h3>Your own tuning</h3>
      <div class="ai-row"><span class="tune-label">Strings</span><span class="seg" data-role="count" role="radiogroup" aria-label="Number of strings"></span></div>
      <div class="tune-strings" data-role="strings"></div>
      <div class="ai-row"><label class="tune-label" for="tune-name">Name</label><input type="text" id="tune-name" maxlength="40" spellcheck="false" placeholder="give it a name to keep it"></div>
      <p class="ai-line" data-role="status" role="status"></p>
      <div class="ai-row">
        <button class="chip" data-action="forget" hidden>Remove from the list</button>
        <span class="spacer"></span>
        <button class="chip" data-action="close">Cancel</button>
        <button class="btn" data-action="use">Use this tuning</button>
      </div>
    </div>`
  const $ = <T extends Element>(sel: string) => dlg.querySelector(sel) as T
  const count = $<HTMLElement>('[data-role="count"]'), strings = $<HTMLElement>('[data-role="strings"]'), name = $<HTMLInputElement>('#tune-name'), status = $<HTMLElement>('[data-role="status"]')
  name.value = deps.name ?? ''
  const close = () => { dlg.remove(); if (back instanceof HTMLElement) back.focus() }

  const sizes = [...new Set([...Array.from({ length: MOST - FEWEST + 1 }, (_, i) => FEWEST + i), tuning.length])].sort((a, b) => a - b)
  for (const n of sizes) {
    const label = document.createElement('label'), i = document.createElement('input'), text = document.createElement('span')
    Object.assign(i, { type: 'radio', name: 'tune-count', value: String(n), checked: n === tuning.length })
    text.textContent = String(n)
    i.addEventListener('change', () => {
      while (tuning.length > n) away.push(tuning.pop()!)
      // a string that was taken away comes back; a new one is a fourth below the lowest
      while (tuning.length < n) tuning.push(away.pop() ?? Math.max(LOWEST, tuning[tuning.length - 1]! - 5))
      draw()
    })
    label.append(i, text)
    count.append(label)
  }

  function draw() {
    status.textContent = ''
    strings.replaceChildren(...tuning.map((midi, s) => {
      const row = document.createElement('div'), sel = document.createElement('select'), what = document.createElement('span')
      row.className = 'tune-string'
      what.textContent = `String ${s + 1}`
      for (let n = HIGHEST; n >= LOWEST; n--) { const o = document.createElement('option'); o.value = String(n); o.textContent = noteText(n); sel.append(o) }
      if (midi > HIGHEST || midi < LOWEST) { const o = document.createElement('option'); o.value = String(midi); o.textContent = noteText(midi); sel.prepend(o) }
      sel.value = String(midi)
      sel.setAttribute('aria-label', `String ${s + 1}`)
      const set = (to: number) => { tuning[s] = Math.max(0, Math.min(127, to)); status.textContent = ''; if (![...sel.options].some(o => o.value === String(tuning[s]))) draw(); else sel.value = String(tuning[s]) }
      sel.addEventListener('change', () => set(Number(sel.value)))
      const step = (label: string, by: number, say: string) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'chip'
        b.textContent = label
        b.setAttribute('aria-label', `String ${s + 1} ${say}`)
        b.addEventListener('click', () => set(tuning[s]! + by))
        return b
      }
      row.append(what, step('−', -1, 'a semitone lower'), sel, step('+', 1, 'a semitone higher'))
      return row
    }))
  }
  draw()

  const use = () => {
    const n = name.value.trim()
    if (Object.hasOwn(TUNINGS, n) || n === OWN) { status.textContent = `"${n}" is already the name of another tuning.`; name.focus(); return }
    const problem = deps.use([...tuning], n)
    if (problem) status.textContent = problem
    else close()
  }
  const forget = $<HTMLButtonElement>('[data-action="forget"]')
  forget.hidden = !deps.forget
  forget.addEventListener('click', () => { deps.forget?.(); close() })
  $('[data-action="use"]').addEventListener('click', use)
  $('[data-action="close"]').addEventListener('click', close)
  dlg.addEventListener('mousedown', e => { if (e.target === dlg) close() })
  dlg.addEventListener('paste', e => e.stopPropagation())
  // nothing typed here may reach the song behind the window
  dlg.addEventListener('keydown', e => {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); close(); return }
    if (e.key === 'Enter' && e.target === name) { e.preventDefault(); use(); return }
    if (e.key !== 'Tab') return
    const all = [...dlg.querySelectorAll<HTMLElement>('button, input, select')].filter(b => !b.hidden && !(b instanceof HTMLInputElement && b.type === 'radio' && !b.checked)), to = e.shiftKey ? all[0] : all[all.length - 1]
    if (document.activeElement === to || document.activeElement === dlg) { e.preventDefault(); (e.shiftKey ? all[all.length - 1] : all[0])?.focus() }
  })
  root.append(dlg)
  ;(count.querySelector('input:checked') as HTMLInputElement | null)?.focus()
}
