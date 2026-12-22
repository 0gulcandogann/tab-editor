// @vitest-environment jsdom
import { loadAiSettings, type Invoke, type RawStatus } from '../../src/io/ai'
import { openAiSettings } from '../../src/ui/aiSettings'

const flush = () => new Promise(r => setTimeout(r, 0))
function setup(raw: Partial<RawStatus> = {}, run: () => Promise<unknown> = async () => ({ ok: true })) {
  document.body.innerHTML = ''
  localStorage.clear()
  const calls: { cmd: string; args?: Record<string, unknown> }[] = []
  let current: RawStatus = { claudeCli: '3.1.0', codexCli: null, codexSignedIn: null, claudeKeySet: false, openaiKeySet: false, ...raw }
  const invoke = (async (cmd: string, args?: Record<string, unknown>) => {
    calls.push({ cmd, args })
    if (cmd === 'ai_status') return current
    if (cmd === 'ai_set_key') { current = { ...current, claudeKeySet: true }; return undefined }
    if (cmd === 'ai_clear_key') { current = { ...current, claudeKeySet: false }; return undefined }
    if (cmd === 'ai_run') return run()
    return undefined
  }) as unknown as Invoke
  openAiSettings(document.body, { invoke, storage: localStorage })
  const dlg = () => document.querySelector<HTMLElement>('.ai-settings')!
  return { calls, dlg }
}
const pick = (dlg: HTMLElement, name: string, value: string) => {
  const input = dlg.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)!
  input.checked = true
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

test('the dialog shows whether the subscription tool is found', async () => {
  const { dlg } = setup()
  await flush()
  expect(dlg().querySelector('[data-role="cli-status"]')!.textContent).toBe('Claude Code 3.1.0 found.')
  expect(dlg().textContent).toContain('Images are sent to the provider you choose.')
})

test('switching provider and mode is stored; the hint for a missing CLI is shown', async () => {
  const { dlg } = setup()
  await flush()
  pick(dlg(), 'provider', 'openai'); await flush()
  expect(loadAiSettings(localStorage).provider).toBe('openai')
  expect(dlg().querySelector('[data-role="cli-status"]')!.textContent).toMatch(/^Codex CLI is not installed/)
  pick(dlg(), 'mode', 'api'); await flush()
  expect(loadAiSettings(localStorage)).toMatchObject({ provider: 'openai', mode: 'api' })
  expect(dlg().querySelector<HTMLElement>('[data-role="api"]')!.hidden).toBe(false)
})

test('saving a key calls ai_set_key and clears the field; the key is never written to storage', async () => {
  const { dlg, calls } = setup()
  await flush()
  pick(dlg(), 'mode', 'api'); await flush()
  const field = dlg().querySelector<HTMLInputElement>('input[data-role="key"]')!
  field.value = 'sk-ant-secret'
  dlg().querySelector<HTMLButtonElement>('[data-action="save-key"]')!.click(); await flush(); await flush()
  expect(calls.find(c => c.cmd === 'ai_set_key')!.args).toEqual({ provider: 'claude', key: 'sk-ant-secret' })
  expect(field.value).toBe('')
  expect(dlg().querySelector('[data-role="key-status"]')!.textContent).toBe('A key is saved.')
  expect(JSON.stringify({ ...localStorage })).not.toContain('sk-ant-secret')
  dlg().querySelector<HTMLButtonElement>('[data-action="remove-key"]')!.click(); await flush(); await flush()
  expect(calls.some(c => c.cmd === 'ai_clear_key')).toBe(true)
  expect(dlg().querySelector('[data-role="key-status"]')!.textContent).toBe('No key saved.')
})

test('Test connection runs one small request and shows the result', async () => {
  const { dlg, calls } = setup()
  await flush()
  dlg().querySelector<HTMLButtonElement>('[data-action="test"]')!.click(); await flush(); await flush()
  const run = calls.find(c => c.cmd === 'ai_run')!.args!.args as { prompt: string; images: unknown[] }
  expect(run.prompt).toBe('Reply with ok.')
  expect(run.images).toEqual([])
  expect(dlg().querySelector('[data-role="test-result"]')!.textContent).toBe('Connected.')
})

test('a failed test shows the message; Close and Escape close the dialog', async () => {
  const { dlg } = setup({}, async () => { throw 'Claude Code: Not logged in' })
  await flush()
  dlg().querySelector<HTMLButtonElement>('[data-action="test"]')!.click(); await flush(); await flush()
  expect(dlg().querySelector('[data-role="test-result"]')!.textContent).toBe('Claude Code: Not logged in')
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(document.querySelector('.ai-settings')).toBeNull()
})

test('ChatGPT through Codex comes with a warning; Claude and API keys do not', async () => {
  const { dlg } = setup({ codexCli: 'codex-cli 0.179.0', codexSignedIn: true })
  await flush()
  const warning = () => dlg().querySelector<HTMLElement>('[data-role="codex-warning"]')!
  expect(warning().hidden).toBe(true)
  pick(dlg(), 'provider', 'openai'); await flush()
  expect(warning().hidden).toBe(false)
  expect(warning().textContent).toContain('check the frets')
  pick(dlg(), 'mode', 'api'); await flush()
  expect(warning().hidden).toBe(true)
})
