import css from '../../src/ui/styles.css?raw'
const rule = (sel: string) => css.match(new RegExp(`\\${sel}\\s*\\{([^}]*)\\}`))?.[1] ?? ''

test('under-full measures are visibly flagged', () => {
  expect(rule('.t-under')).toMatch(/stroke:\s*var\(--accent/)
  expect(rule('.t-under')).toMatch(/stroke-dasharray/)
})
