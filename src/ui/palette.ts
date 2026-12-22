export interface PaletteDeps {
  list(): { id: string; title: string; keys?: string }[]
  run(id: string): void
}

export interface Palette { open(): void; close(): void; isOpen(): boolean }

/** The Ctrl+K command palette: type to filter, ↑/↓ to choose, Enter to run, Esc to close. */
export function mountPalette(container: HTMLElement, deps: PaletteDeps, signal?: AbortSignal): Palette {
  const el = document.createElement('div')
  el.className = 'palette'
  el.hidden = true
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-label', 'commands')
  el.innerHTML = '<input type="text" placeholder="Type a command…" aria-label="command" /><ul role="listbox"></ul>'
  container.append(el)
  const input = el.querySelector('input')!
  const ul = el.querySelector('ul')!
  let shown: { id: string; title: string; keys?: string }[] = []
  let at = 0

  function draw() {
    const q = input.value.trim().toLowerCase()
    shown = deps.list().filter(c => c.title.toLowerCase().includes(q))
    at = Math.min(at, Math.max(0, shown.length - 1))
    ul.replaceChildren(...shown.map((c, i) => {
      const li = document.createElement('li')
      li.textContent = c.title
      if (c.keys) { const k = document.createElement('kbd'); k.textContent = c.keys; li.append(k) }
      li.dataset.id = c.id
      li.setAttribute('role', 'option')
      if (i === at) { li.className = 'on'; li.setAttribute('aria-selected', 'true') }
      return li
    }))
    ul.querySelector('.on')?.scrollIntoView?.({ block: 'nearest' })
    if (shown.length === 0) {
      const li = document.createElement('li')
      li.className = 'empty'
      li.textContent = 'No command matches'
      ul.append(li)
    }
  }
  function close() { el.hidden = true }
  function choose(id: string | undefined) {
    if (!id) return
    close()
    deps.run(id)
  }

  input.addEventListener('input', () => { at = 0; draw() }, { signal })
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); at = Math.min(at + 1, shown.length - 1); draw() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(at - 1, 0); draw() }
    else if (e.key === 'Enter') { e.preventDefault(); choose(shown[at]?.id) }
    else if (e.key === 'Escape') { e.preventDefault(); close() }
  }, { signal })
  ul.addEventListener('mousedown', e => {
    e.preventDefault()
    choose((e.target as HTMLElement).closest<HTMLElement>('li[data-id]')?.dataset.id)
  }, { signal })
  document.addEventListener('mousedown', e => {
    if (!el.hidden && !el.contains(e.target as Node)) close()
  }, { signal })

  return {
    open() {
      input.value = ''
      at = 0
      draw()
      el.hidden = false
      input.focus()
    },
    close,
    isOpen: () => !el.hidden,
  }
}
