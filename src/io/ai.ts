/**
 * The web view's side of the desktop AI service (src-tauri/src/ai). It never handles a key or a
 * sign-in: it sends what the user picked in AI settings, and the service does the rest.
 */
import type { AiAccess, AiRequest, AiStatus } from '../plugins/api'

export type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>

export interface AiSettings {
  provider: 'claude' | 'openai'
  /** 'cli': the user's own signed-in Claude Code or Codex; 'api': a key in the OS credential store */
  mode: 'cli' | 'api'
  /** for API keys; null for the default */
  model: string | null
}

/** As `ai_status` reports it: never a key, only whether one is set. */
export interface RawStatus {
  claudeCli: string | null
  codexCli: string | null
  codexSignedIn: boolean | null
  claudeKeySet: boolean
  openaiKeySet: boolean
}

export const AI_SETTINGS_KEY = 'tab-editor.ai'
export const DEFAULT_MODEL = { claude: 'claude-opus-5-5', openai: 'gpt-6.3-astra' } as const
export const CLI_MISSING = {
  claude: 'Claude Code is not installed: install it from claude.com/claude-code, then run `claude` once to sign in.',
  openai: 'Codex CLI is not installed: install it from developers.openai.com/codex, then run `codex` once to sign in.',
} as const
export const CODEX_SIGNED_OUT = 'Codex CLI is not signed in: run `codex` once and sign in with your ChatGPT account.'
export const NO_KEY = 'No API key is set: add one in AI settings.'
const PROVIDER_NAME = { claude: 'Claude', openai: 'ChatGPT' } as const
const TOOL_NAME = { claude: 'Claude Code', openai: 'Codex' } as const

export function loadAiSettings(storage: Pick<Storage, 'getItem'>): AiSettings {
  const fallback: AiSettings = { provider: 'claude', mode: 'cli', model: null }
  try {
    const v = JSON.parse(storage.getItem(AI_SETTINGS_KEY) ?? 'null') as Partial<AiSettings> | null
    if (!v || typeof v !== 'object') return fallback
    return {
      provider: v.provider === 'openai' ? 'openai' : 'claude',
      mode: v.mode === 'api' ? 'api' : 'cli',
      model: typeof v.model === 'string' && v.model.trim() ? v.model.trim() : null,
    }
  } catch {
    return fallback
  }
}

export function saveAiSettings(storage: Pick<Storage, 'setItem'>, s: AiSettings): void {
  storage.setItem(AI_SETTINGS_KEY, JSON.stringify(s))
}

/** What the user picked, and whether it can run now. */
export function describeStatus(s: AiSettings, raw: RawStatus): AiStatus {
  const name = PROVIDER_NAME[s.provider]
  if (s.mode === 'api') {
    const label = `${name} · API key (${s.model ?? DEFAULT_MODEL[s.provider]})`
    const set = s.provider === 'claude' ? raw.claudeKeySet : raw.openaiKeySet
    return { ready: set, label, problem: set ? null : NO_KEY }
  }
  const version = s.provider === 'claude' ? raw.claudeCli : raw.codexCli
  // the tool says "3.1.0 (Claude Code)" itself
  const number = version?.replace(/\s*\(.*\)\s*$/, '')
  const label = `${name} · subscription${version ? ` (${TOOL_NAME[s.provider]} ${number})` : ''}`
  if (!version) return { ready: false, label, problem: CLI_MISSING[s.provider] }
  if (s.provider === 'openai' && raw.codexSignedIn === false) return { ready: false, label, problem: CODEX_SIGNED_OUT }
  return { ready: true, label, problem: null }
}

export function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
/** The model is for API keys only: the subscription tools use their own. */
const sendable = (s: AiSettings): AiSettings => (s.mode === 'api' ? s : { ...s, model: null })

/** `ctx.ai` in the desktop app. */
export function desktopAi(invoke: Invoke, storage: Pick<Storage, 'getItem'>, openSettings: () => void): AiAccess {
  return {
    async status() {
      return describeStatus(loadAiSettings(storage), await invoke<RawStatus>('ai_status'))
    },
    async run(req: AiRequest, opts = {}) {
      if (opts.signal?.aborted) throw new Error('Cancelled.')
      const id = crypto.randomUUID()
      const onAbort = () => { void invoke('ai_cancel', { id }) }
      opts.signal?.addEventListener('abort', onAbort, { once: true })
      try {
        return await invoke<unknown>('ai_run', {
          args: {
            id,
            config: sendable(loadAiSettings(storage)),
            prompt: req.prompt,
            images: req.images.map(i => toBase64(i.data)),
            schema: req.schema,
          },
        })
      } catch (e) {
        throw new Error(message(e))
      } finally {
        opts.signal?.removeEventListener('abort', onAbort)
      }
    },
    openSettings,
  }
}
