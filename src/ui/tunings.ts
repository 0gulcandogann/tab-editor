/** The user's own tunings, and the lists to choose a tuning from. */
import { pitchName, TUNING_GROUPS, TUNINGS } from '../core/tuning'

export interface OwnTuning { name: string; tuning: number[] }
type Store = Pick<Storage, 'getItem' | 'setItem'>
const KEY = 'tab-editor.tunings'
const MAX_NAME = 40, MOST = 100
/** the entry of the list that opens the window for an own tuning */
export const OWN = '+own'
const taken = (name: string) => Object.hasOwn(TUNINGS, name) || name === OWN

export const sameTuning = (a: number[], b: number[]) => a.length === b.length && a.every((t, i) => t === b[i])
export const isTuning = (t: unknown): t is number[] => Array.isArray(t) && t.length >= 1 && t.length <= 10 && t.every(n => Number.isInteger(n) && n >= 0 && n <= 127)
const FLAT: Record<string, string> = { 'C#': 'Db', 'D#': 'Eb', 'F#': 'Gb', 'G#': 'Ab', 'A#': 'Bb' }
/** The strings from low to high, the way players say a tuning: Eb Standard is Eb Ab Db, but Drop C# is C# G# C#. */
export function spellTuning(tuning: number[]): string {
  const names = [...tuning].reverse().map(pitchName), like = (n: string) => sameTuning(TUNINGS[n]!, tuning)
  return names.map(n => (like('Eb Standard') || like('C Standard') ? FLAT[n] ?? n : n)).join(' ')
}

export function ownTunings(storage: Store): OwnTuning[] {
  try {
    const all: unknown = JSON.parse(storage.getItem(KEY) ?? '[]')
    if (!Array.isArray(all)) return []
    return all.filter((o): o is OwnTuning => !!o && typeof o.name === 'string' && !!o.name.trim() && !taken(o.name) && isTuning(o.tuning)).slice(0, MOST).map(o => ({ name: o.name.slice(0, MAX_NAME), tuning: [...o.tuning] }))
  } catch { return [] }
}
/** Keeps a tuning under a name; one with the same name or the same strings makes way for it. False when it cannot be kept. */
export function keepTuning(storage: Store, name: string, tuning: number[]): boolean {
  const n = name.trim().slice(0, MAX_NAME)
  if (!n || taken(n) || !isTuning(tuning)) return false
  const others = ownTunings(storage).filter(o => o.name !== n && !sameTuning(o.tuning, tuning))
  if (others.length >= MOST) return false
  try { storage.setItem(KEY, JSON.stringify([...others, { name: n, tuning }])); return true } catch { return false }
}
export function forgetTuning(storage: Store, name: string): void {
  try { storage.setItem(KEY, JSON.stringify(ownTunings(storage).filter(o => o.name !== name))) } catch { /* it stays in the list */ }
}
export const tuningByName = (storage: Store, name: string): number[] | undefined =>
  Object.hasOwn(TUNINGS, name) ? TUNINGS[name] : ownTunings(storage).find(o => o.name === name)?.tuning
export const nameOfTuning = (storage: Store, tuning: number[]): string | undefined =>
  ownTunings(storage).find(o => sameTuning(o.tuning, tuning))?.name ?? Object.keys(TUNINGS).find(n => sameTuning(TUNINGS[n]!, tuning))

const OWN_GROUP = 'Your own'
/** All tunings by kind, the user's own last. */
export function tuningOptions(storage: Store): HTMLOptGroupElement[] {
  const group = (label: string, names: string[]) => {
    const g = document.createElement('optgroup')
    g.label = label
    g.append(...names.map(n => {
      const o = document.createElement('option'), t = tuningByName(storage, n)
      o.value = o.textContent = n
      // in the list, under the name of its group, the name can be shorter
      const short = n === 'Bass' ? '4 strings' : n.replace(/^(?:\d strings|Bass), /, '')
      if (short !== n && label !== OWN_GROUP) o.dataset.short = short[0]!.toUpperCase() + short.slice(1)
      if (t) o.dataset.hint = spellTuning(t)
      return o
    }))
    return g
  }
  const own = ownTunings(storage)
  return [...TUNING_GROUPS.map(g => group(g.name, Object.keys(g.tunings))), ...(own.length ? [group(OWN_GROUP, own.map(o => o.name))] : [])]
}
