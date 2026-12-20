import { AI_SETTINGS_KEY, desktopAi, loadAiSettings, saveAiSettings, type Invoke, type RawStatus } from '../../src/io/ai'

const status = (s: Partial<RawStatus> = {}): RawStatus =>
  ({ claudeCli: null, codexCli: null, codexSignedIn: null, claudeKeySet: false, openaiKeySet: false, ...s })
function memory() {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) }, data }
}
function fakeInvoke(raw: RawStatus, run: (args: Record<string, unknown>) => Promise<unknown> = async () => ({ ok: true })) {
  const calls: { cmd: string; args?: Record<string, unknown> }[] = []
  const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
    calls.push({ cmd, args })
    if (cmd === 'ai_status') return raw
    if (cmd === 'ai_run') return run(args!)
    return undefined
  }) as unknown as Invoke
  return { invoke, calls }
}

test('settings default to Claude through the subscription and are stored without any key', () => {
  const store = memory()
  expect(loadAiSettings(store)).toEqual({ provider: 'claude', mode: 'cli', model: null })
  saveAiSettings(store, { provider: 'openai', mode: 'api', model: 'gpt-x' })
  expect(loadAiSettings(store)).toEqual({ provider: 'openai', mode: 'api', model: 'gpt-x' })
  store.data.set(AI_SETTINGS_KEY, '{ broken')
  expect(loadAiSettings(store).provider).toBe('claude')
})

test('status reports ready for claude cli when Claude Code is found, with the version in the label', async () => {
  const { invoke } = fakeInvoke(status({ claudeCli: '3.1.0 (Claude Code)' }))
  const s = await desktopAi(invoke, memory(), () => {}).status()
  expect(s).toEqual({ ready: true, label: 'Claude · subscription (Claude Code 3.1.0 (Claude Code))', problem: null })
})

test('status for a missing CLI is not ready and carries the install hint', async () => {
  const { invoke } = fakeInvoke(status())
  const s = await desktopAi(invoke, memory(), () => {}).status()
  expect(s.ready).toBe(false)
  expect(s.problem).toMatch(/^Claude Code is not installed/)
  const store = memory()
  saveAiSettings(store, { provider: 'openai', mode: 'cli', model: null })
  const codex = await desktopAi(fakeInvoke(status({ codexCli: 'codex 1.4', codexSignedIn: false })).invoke, store, () => {}).status()
  expect(codex).toMatchObject({ ready: false, problem: expect.stringMatching(/^Codex CLI is not signed in/) })
})

test('status for api mode is ready only when the key is set', async () => {
  const store = memory()
  saveAiSettings(store, { provider: 'claude', mode: 'api', model: null })
  expect((await desktopAi(fakeInvoke(status()).invoke, store, () => {}).status()).problem).toBe('No API key is set: add one in AI settings.')
  expect(await desktopAi(fakeInvoke(status({ claudeKeySet: true })).invoke, store, () => {}).status())
    .toEqual({ ready: true, label: 'Claude · API key (claude-opus-5-5)', problem: null })
})

test('run sends provider, mode, model, prompt, PNG bytes as base64 and the schema; abort calls ai_cancel with the same id', async () => {
  let release!: (v: unknown) => void
  const { invoke, calls } = fakeInvoke(status(), () => new Promise(r => { release = r }))
  const ai = desktopAi(invoke, memory(), () => {})
  const ctl = new AbortController()
  const p = ai.run({ prompt: 'read', images: [{ mime: 'image/png', data: new Uint8Array([1, 2, 3]) }], schema: { type: 'object' } }, { signal: ctl.signal })
  await Promise.resolve()
  const run = calls.find(c => c.cmd === 'ai_run')!.args!.args as Record<string, unknown>
  expect(run).toMatchObject({ config: { provider: 'claude', mode: 'cli', model: null }, prompt: 'read', images: ['AQID'], schema: { type: 'object' } })
  ctl.abort()
  expect(calls.find(c => c.cmd === 'ai_cancel')!.args).toEqual({ id: run.id })
  release({ ok: true })
  await expect(p).resolves.toEqual({ ok: true })
})

test('a run that fails rejects with the message from the service', async () => {
  const { invoke } = fakeInvoke(status(), async () => { throw 'Claude Code: Not logged in' })
  await expect(desktopAi(invoke, memory(), () => {}).run({ prompt: 'x', images: [], schema: {} })).rejects.toThrow('Claude Code: Not logged in')
})

test('a model set for API keys is not sent to the subscription tools', async () => {
  const store = memory()
  saveAiSettings(store, { provider: 'openai', mode: 'cli', model: 'gpt-api-only' })
  const { invoke, calls } = fakeInvoke(status())
  await desktopAi(invoke, store, () => {}).run({ prompt: 'x', images: [], schema: {} })
  expect((calls.find(c => c.cmd === 'ai_run')!.args!.args as { config: { model: unknown } }).config.model).toBeNull()
})
