import './ui/styles.css'
import { mountApp } from './ui/app'
import { parseScore } from './core/format'
import type { Score } from './core/model'
import { idbAutosave } from './io/autosave'

const root = document.getElementById('app')
if (root) {
  const autosave = idbAutosave()
  let initial: Score | undefined
  try {
    const text = await autosave.load()
    if (text) initial = parseScore(text)
  } catch (e) {
    console.warn('tab.editor: could not restore the last session', e)
  }
  mountApp(root, { initial, autosave })
}
