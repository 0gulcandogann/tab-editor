/**
 * The AI settings dialog: which provider, through the user's own subscription CLI or an API key,
 * the key itself (handed straight to the OS credential store) and a connection test.
 */
import {
  CLI_MISSING, CODEX_SIGNED_OUT, DEFAULT_MODEL, desktopAi, loadAiSettings, saveAiSettings, type Invoke, type RawStatus,
} from '../io/ai'

const TEST_SCHEMA = { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false }

export function openAiSettings(root: HTMLElement, deps: { invoke: Invoke; storage: Storage; onClose?(): void }): void {
  root.querySelector('.ai-settings')?.remove()
  const life = new AbortController()
  const signal = life.signal
  const dlg = document.createElement('div')
  dlg.className = 'ai-settings'
  dlg.setAttribute('role', 'dialog')
  dlg.setAttribute('aria-label', 'AI settings')
  dlg.innerHTML = `
    <div class="ai-box">
      <h3>AI settings</h3>
      <fieldset><legend>Provider</legend>
        <label><input type="radio" name="provider" value="claude"> Claude</label>
        <label><input type="radio" name="provider" value="openai"> ChatGPT</label>
      </fieldset>
      <fieldset><legend>Connect with</legend>
        <label><input type="radio" name="mode" value="cli"> My subscription <small>(Claude Code or Codex on this computer)</small></label>
        <label><input type="radio" name="mode" value="api"> An API key</label>
      </fieldset>
      <p class="ai-line" data-role="cli-status"></p>
      <p class="ai-note" data-role="codex-warning" hidden>Codex can take about two minutes for each picture. Some ChatGPT plans offer only small models in Codex, and those often misread tab: check the frets against the video. In our tests Claude read the same pictures faster and without mistakes.</p>
      <div data-role="api" hidden>
        <p class="ai-line" data-role="key-status"></p>
        <div class="ai-row">
          <input type="password" data-role="key" placeholder="Paste an API key" autocomplete="off" spellcheck="false">
          <button class="chip" data-action="save-key">Save</button>
          <button class="chip" data-action="remove-key">Remove</button>
        </div>
        <label class="ai-row">Model <input type="text" data-role="model" spellcheck="false"></label>
      </div>
      <p class="ai-note">Images are sent to the provider you choose.</p>
      <div class="ai-row">
        <button class="chip" data-action="test">Test connection</button>
        <span class="ai-line" data-role="test-result"></span>
        <span class="spacer"></span>
        <button class="btn" data-action="close">Close</button>
      </div>
    </div>`
  root.append(dlg)
  const $ = <T extends Element>(sel: string) => dlg.querySelector(sel) as T
  const keyField = $<HTMLInputElement>('[data-role="key"]')
  const modelField = $<HTMLInputElement>('[data-role="model"]')
  const testResult = $<HTMLElement>('[data-role="test-result"]')
  let raw: RawStatus | null = null

  const show = () => {
    const s = loadAiSettings(deps.storage)
    $<HTMLInputElement>(`input[name="provider"][value="${s.provider}"]`).checked = true
    $<HTMLInputElement>(`input[name="mode"][value="${s.mode}"]`).checked = true
    const api = s.mode === 'api'
    $<HTMLElement>('[data-role="api"]').hidden = !api
    modelField.placeholder = DEFAULT_MODEL[s.provider]
    modelField.value = s.model ?? ''
    const cli = $<HTMLElement>('[data-role="cli-status"]')
    cli.hidden = api
    $<HTMLElement>('[data-role="codex-warning"]').hidden = api || s.provider !== 'openai'
    if (raw) {
      const version = s.provider === 'claude' ? raw.claudeCli : raw.codexCli
      const tool = s.provider === 'claude' ? 'Claude Code' : 'Codex'
      cli.textContent = !version ? CLI_MISSING[s.provider]
        : s.provider === 'openai' && raw.codexSignedIn === false ? CODEX_SIGNED_OUT
          : `${tool} ${version} found.`
      const set = s.provider === 'claude' ? raw.claudeKeySet : raw.openaiKeySet
      $<HTMLElement>('[data-role="key-status"]').textContent = set ? 'A key is saved.' : 'No key saved.'
    }
  }
  const refresh = async () => {
    try { raw = await deps.invoke<RawStatus>('ai_status') } catch { raw = null }
    if (!signal.aborted) show()
  }
  const update = (patch: Partial<ReturnType<typeof loadAiSettings>>) => {
    saveAiSettings(deps.storage, { ...loadAiSettings(deps.storage), ...patch })
    testResult.textContent = ''
    show()
  }
  const close = () => {
    life.abort()
    dlg.remove()
    deps.onClose?.()
  }

  dlg.addEventListener('change', e => {
    const t = e.target as HTMLInputElement
    if (t.name === 'provider') update({ provider: t.value === 'openai' ? 'openai' : 'claude', model: null })
    else if (t.name === 'mode') update({ mode: t.value === 'api' ? 'api' : 'cli' })
    else if (t === modelField) update({ model: modelField.value.trim() || null })
  }, { signal })
  dlg.addEventListener('click', e => {
    const action = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')?.dataset.action
    const provider = loadAiSettings(deps.storage).provider
    if (action === 'close') close()
    else if (action === 'save-key') {
      const key = keyField.value
      keyField.value = ''
      void deps.invoke('ai_set_key', { provider, key }).then(refresh, err => { testResult.textContent = String(err) })
    } else if (action === 'remove-key') {
      void deps.invoke('ai_clear_key', { provider }).then(refresh, err => { testResult.textContent = String(err) })
    } else if (action === 'test') {
      testResult.textContent = 'Testing…'
      desktopAi(deps.invoke, deps.storage, () => {})
        .run({ prompt: 'Reply with ok.', images: [], schema: TEST_SCHEMA })
        .then(() => { testResult.textContent = 'Connected.' }, err => { testResult.textContent = err instanceof Error ? err.message : String(err) })
    }
  }, { signal })
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); close() }
  }, { signal, capture: true })

  show()
  void refresh()
}
