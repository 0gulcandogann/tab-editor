// @vitest-environment jsdom
import { applyTheme, initialTheme, THEME_KEY } from '../../src/ui/theme'

test('initialTheme defaults to light; reads stored dark; ignores junk', () => {
  expect(THEME_KEY).toBe('tab-editor.theme')
  expect(initialTheme({ getItem: () => null })).toBe('light')
  expect(initialTheme({ getItem: () => 'dark' })).toBe('dark')
  expect(initialTheme({ getItem: () => 'purple' })).toBe('light')
})

test('applyTheme sets data-theme and stores it', () => {
  const saved: Record<string, string> = {}
  const root = document.createElement('html')
  applyTheme(root, 'dark', { setItem: (k, v) => { saved[k] = v } })
  expect(root.dataset.theme).toBe('dark')
  expect(saved['tab-editor.theme']).toBe('dark')
})
