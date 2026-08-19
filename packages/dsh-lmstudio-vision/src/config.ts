/**
 * Host config store: one JSON file (~/.dsh/dsh-lmstudio-vision.json) holding
 * the plugin defaults — LM Studio base URL, preferred model, default prompt,
 * temperature and max tokens. Written atomically (tmp + rename). No secrets.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** Default OpenAI-compatible endpoint of a local LM Studio server. */
export const DEFAULT_BASE_URL = 'http://127.0.0.1:1234'

/** Default vision prompt. */
export const DEFAULT_PROMPT = '请详细描述这张图片的内容。'

/** Plugin defaults, resolvable at any time. */
export interface LmStudioConfig {
  /** LM Studio OpenAI-compatible base URL (no trailing slash). */
  baseUrl: string
  /** Explicit model override; empty = auto-pick the most recently loaded model. */
  model: string
  /** Default prompt for recognition calls. */
  prompt: string
  /** Sampling temperature, clamped to 0..2. */
  temperature: number
  /** Max generation tokens, clamped to 16..8192. */
  maxTokens: number
}

/** The built-in defaults (also the store-absent fallback). */
export function defaultConfig(): LmStudioConfig {
  return {
    baseUrl: DEFAULT_BASE_URL,
    model: '',
    prompt: DEFAULT_PROMPT,
    temperature: 0.2,
    maxTokens: 1024,
  }
}

/** Store file location: <home>/.dsh/dsh-lmstudio-vision.json. */
export function storePath(): string {
  return join(homedir(), '.dsh', 'dsh-lmstudio-vision.json')
}

/** Normalize one patch-shaped record into a full valid config. */
export function normalizeConfig(patch: Record<string, unknown>): LmStudioConfig {
  const base = defaultConfig()
  const p = patch as Partial<LmStudioConfig>
  const baseUrl = typeof p.baseUrl === 'string' && p.baseUrl.trim() !== '' ? p.baseUrl.trim().replace(/\/+$/, '') : base.baseUrl
  const model = typeof p.model === 'string' ? p.model.trim() : base.model
  const prompt = typeof p.prompt === 'string' && p.prompt.trim() !== '' ? p.prompt : base.prompt
  let temperature = typeof p.temperature === 'number' && Number.isFinite(p.temperature) ? p.temperature : base.temperature
  temperature = Math.min(2, Math.max(0, temperature))
  let maxTokens = typeof p.maxTokens === 'number' && Number.isFinite(p.maxTokens) ? Math.floor(p.maxTokens) : base.maxTokens
  maxTokens = Math.min(8192, Math.max(16, maxTokens))
  return { baseUrl, model, prompt, temperature, maxTokens }
}

/**
 * The host config store. Pure file I/O — no cordis dependency, unit-testable.
 */
export class ConfigStore {
  /** The JSON file path. */
  readonly path: string

  /**
   * @param path - store file path (defaults to the standard location).
   */
  constructor(path?: string) {
    this.path = path ?? storePath()
  }

  /** Load the config (built-in defaults when the file is absent or broken). */
  load(): LmStudioConfig {
    try {
      if (!existsSync(this.path)) return defaultConfig()
      const raw = JSON.parse(readFileSync(this.path, 'utf8')) as unknown
      const config = typeof raw === 'object' && raw !== null ? (raw as { config?: unknown }).config : undefined
      return normalizeConfig(typeof config === 'object' && config !== null ? config as Record<string, unknown> : {})
    } catch {
      return defaultConfig()
    }
  }

  /** Atomically write the full config. */
  save(config: LmStudioConfig): void {
    mkdirSync(dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, JSON.stringify({ version: 1, config }, null, 2), 'utf8')
    renameSync(tmp, this.path)
  }

  /** Merge a partial patch over the current config, persist, and return it. */
  update(patch: Record<string, unknown>): LmStudioConfig {
    const merged = normalizeConfig({ ...this.load(), ...patch })
    this.save(merged)
    return merged
  }
}
