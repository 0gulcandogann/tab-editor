import { parseScore } from '../core/format'
import type { Score } from '../core/model'
import type { Autosave } from './autosave'

export const RESTORE_FAILED = 'Your last session could not be restored, so a new song was started. A copy of it was kept.'

/** Reads the last session. A bad one is backed up and reported instead of being overwritten silently. */
export async function restoreSession(autosave: Autosave): Promise<{ initial?: Score; notice?: string }> {
  let text: string | null
  try {
    text = await autosave.load()
  } catch (e) {
    console.warn('tab.editor: could not read the last session', e)
    return { notice: 'Your last session could not be read, so a new song was started.' }
  }
  if (!text) return {}
  try {
    return { initial: parseScore(text) }
  } catch (e) {
    console.warn('tab.editor: could not restore the last session', e)
    await autosave.backup(text).catch(() => {})
    return { notice: RESTORE_FAILED }
  }
}
