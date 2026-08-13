/**
 * The LM Studio OpenAI-compatible client: model listing and image chat
 * completion. Pure fetch against the configured base URL; no cordis deps.
 * Vision-model preference: gemma-3/4 first (user-validated accuracy), then
 * other known vision models, then anything non-embedding.
 */

import type { LmStudioConfig } from './config.ts'

/** Preferred vision families (gemma-3/4 — e.g. google/gemma-4-31b-qat). */
const PREFERRED_VISION = /(gemma[-_ ]?[34])/i
/** Known vision model name hints. */
const STRONG_VISION = /(minicpm|llava|internvl|cogvlm|moondream|pixtral|phi-3\.5-vision|florence|glm-?4v|qwen[0-9.\-]*vl|vision|vl)/i
/** Maybe-vision families (text variants exist). */
const MAYBE_VISION = /(gemma|gpt-4o|claude|llama|qwen)/i
/** Definitely not vision-capable. */
const NON_VISION = /(embedding|embed|rerank|tts|whisper|audio|speech)/i

/** One advertised model with its vision classification label. */
export interface ModelEntry {
  id: string
  label: string
}

/** One recognition call's resolved parameters + image payload. */
export interface RecognizeInput {
  baseUrl: string
  model: string
  prompt: string
  temperature: number
  maxTokens: number
  imageData: Uint8Array
  mime: string
}

/** Recognition outcome. */
export interface RecognizeResult {
  text: string
  model: string
}

/** A clipboard bitmap extracted to PNG bytes. */
export interface ClipboardImage {
  data: Uint8Array
  mime: string
  width: number
  height: number
}

/** Append the /v1 suffix unless the base URL already ends in /v1. */
function apiBase(baseUrl: string, suffix: string): string {
  const base = String(baseUrl).replace(/\/+$/, '')
  if (/\/v1$/i.test(base)) return base + suffix
  return base + '/v1' + suffix
}

/** Pick the best vision model among the loaded ids, or undefined. */
export function pickVisionModel(models: string[]): string | undefined {
  if (models.length === 0) return undefined
  return models.find(m => PREFERRED_VISION.test(m))
    ?? models.find(m => STRONG_VISION.test(m))
    ?? models.find(m => MAYBE_VISION.test(m) && !NON_VISION.test(m))
    ?? models.find(m => !NON_VISION.test(m))
    ?? models[0]
}

/** Vision classification label for one model id (empty string = unclassified). */
export function modelLabel(id: string): string {
  if (PREFERRED_VISION.test(id)) return '[首选视觉模型]'
  if (STRONG_VISION.test(id)) return '[推荐视觉模型]'
  if (MAYBE_VISION.test(id) && !NON_VISION.test(id)) return '[可能是视觉模型]'
  if (NON_VISION.test(id)) return '[非视觉模型]'
  return ''
}

/** Binary → base64 without Buffer-to-string spread blowups (chunked). */
function bytesToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

/** Extract assistant text from one OpenAI-style response (string or parts array). */
function messageText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.map((part) => {
      if (typeof part === 'object' && part !== null && (part as { type?: unknown }).type === 'text') {
        const value = (part as { text?: unknown }).text
        return typeof value === 'string' ? value : ''
      }
      return typeof part === 'string' ? part : ''
    }).join('')
  }
  return ''
}

/** One request's resolve + recognize flow. */
export class LmStudioEngine {
  private readonly getConfig: () => LmStudioConfig

  constructor(getConfig: () => LmStudioConfig) {
    this.getConfig = getConfig
  }

  /** Advertised models with vision labels (friendly offline error). */
  async listModels(baseUrl?: string): Promise<ModelEntry[]> {
    const base = baseUrl ?? this.getConfig().baseUrl
    let response: Response
    try {
      response = await fetch(apiBase(base, '/models'), { signal: AbortSignal.timeout(15000) })
    } catch (error) {
      throw new Error('无法连接本地 LM Studio 服务器，请确认已启动本地服务 (Developer 页 → Start Server，默认端口 1234)：'
        + (error instanceof Error ? error.message : String(error)))
    }
    if (!response.ok) throw new Error(`获取模型列表失败: HTTP ${response.status}`)
    const body = await response.json() as { data?: { id?: unknown }[] }
    const ids = (body.data ?? [])
      .map(entry => typeof entry.id === 'string' ? entry.id : '')
      .filter(Boolean)
    return ids.map(id => ({ id, label: modelLabel(id) }))
  }

  /** Resolve the model for one call: explicit arg > configured > auto-pick. */
  async resolveModel(explicit?: string): Promise<string> {
    if (explicit !== undefined && explicit.trim() !== '') return explicit.trim()
    const configured = this.getConfig().model.trim()
    if (configured !== '') return configured
    const models = await this.listModels()
    if (models.length === 0) throw new Error('LM Studio 服务器未返回任何已加载模型')
    const model = pickVisionModel(models.map(m => m.id))
    if (model === undefined) throw new Error('LM Studio 未加载任何模型')
    return model
  }

  /** Run one image chat completion. */
  async recognize(input: RecognizeInput): Promise<RecognizeResult> {
    const model = await this.resolveModel(input.model)
    const body = {
      model,
      temperature: input.temperature,
      max_tokens: input.maxTokens,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: `data:${input.mime};base64,${bytesToBase64(input.imageData)}` } },
            { type: 'text', text: input.prompt },
          ],
        },
      ],
    }
    let response: Response
    try {
      response = await fetch(apiBase(input.baseUrl, '/chat/completions'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(180000),
      })
    } catch (error) {
      throw new Error('LM Studio 请求失败: ' + (error instanceof Error ? error.message : String(error)))
    }
    if (!response.ok) {
      let detail = ''
      try { detail = await response.text() } catch { /* body read is best-effort */ }
      throw new Error(`LM Studio 返回 HTTP ${response.status}${detail !== '' ? ': ' + detail.slice(0, 400) : ''}`)
    }
    const payload = await response.json() as { choices?: { message?: { content?: unknown } }[]; model?: unknown }
    const content = payload.choices?.[0]?.message?.content
    const text = messageText(content)
    if (text.trim() === '') {
      throw new Error('LM Studio 响应中没有文本内容（模型可能未加载或不是视觉模型）')
    }
    return { text, model: typeof payload.model === 'string' ? payload.model : model }
  }
}
