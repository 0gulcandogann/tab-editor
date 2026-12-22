export type Theme = 'light' | 'dark'
/** What the user picked; `system` follows the computer. */
export type ThemeChoice = Theme | 'system'
export const THEME_KEY = 'tab-editor.theme'

const systemDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches

export function themeChoice(storage: Pick<Storage, 'getItem'>): ThemeChoice {
  const v = storage.getItem(THEME_KEY)
  return v === 'dark' || v === 'system' ? v : 'light'
}

const resolve = (choice: ThemeChoice): Theme => (choice === 'system' ? (systemDark() ? 'dark' : 'light') : choice)

export const initialTheme = (storage: Pick<Storage, 'getItem'>): Theme => resolve(themeChoice(storage))

export function applyTheme(root: HTMLElement, choice: ThemeChoice, storage: Pick<Storage, 'setItem'>): Theme {
  storage.setItem(THEME_KEY, choice)
  const theme = resolve(choice)
  root.dataset.theme = theme
  return theme
}

/** Tells when the computer changes between light and dark while the choice is `system`. */
export function onSystemTheme(storage: Pick<Storage, 'getItem'>, fn: () => void, signal: AbortSignal): void {
  if (typeof matchMedia !== 'function') return
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (themeChoice(storage) === 'system') fn() }, { signal })
}
