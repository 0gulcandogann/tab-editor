export type Theme = 'light' | 'dark'
export const THEME_KEY = 'tab-editor.theme'

export function initialTheme(storage: Pick<Storage, 'getItem'>): Theme {
  return storage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'
}

export function applyTheme(root: HTMLElement, theme: Theme, storage: Pick<Storage, 'setItem'>): void {
  root.dataset.theme = theme
  storage.setItem(THEME_KEY, theme)
}
