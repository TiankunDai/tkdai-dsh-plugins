/**
 * The LM Studio OpenAI-compatible client: model listing and image chat
 * completion. Pure fetch against the configured base URL; no cordis deps.
 * Auto model selection: no preset model — the most recently loaded model
 * wins (the first loaded entry in the server's native /api/v0/models list).
 */

import type { LmStudioConfig } from './config.ts'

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

/** Native model-list URL: <server root>/api/v0/models (a trailing /v1 is stripped). */
function nativeModelsUrl(baseUrl: string): string {
  return String(baseUrl).replace(/\/+$/, '').replace(/\/v1$/i, '') + '/api/v0/models'
}

/**
 * Auto-pick: the most recently loaded model. LM Studio lists loaded models
 * newest-first, so that is the first entry of the list.
 */
export function pickVisionModel(models: string[]): string | undefined {
  return models.length === 0 ? undefined : models[0]
}

/**
 * Display label for one model entry. The first entry is the most recently
 * loaded model and therefore the auto-selected one (empty string otherwise).
 */
export function modelLabel(index: number): string {
  return index === 0 ? '[最后加载 · 自动选择]' : ''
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

  /**
   * Currently loaded models, newest-loaded first (friendly offline error).
   * The native /api/v0/models endpoint reports per-model state, so models that
   * are merely JIT-visible on disk are excluded; servers without that endpoint
   * fall back to the OpenAI-compatible /v1/models list.
   */
  async listModels(baseUrl?: string): Promise<ModelEntry[]> {
    const base = baseUrl ?? this.getConfig().baseUrl
    let response: Response
    try {
      response = await fetch(nativeModelsUrl(base), { signal: AbortSignal.timeout(15000) })
    } catch (error) {
      throw new Error('无法连接本地 LM Studio 服务器，请确认已启动本地服务 (Developer 页 → Start Server，默认端口 1234)：'
        + (error instanceof Error ? error.message : String(error)))
    }
    let ids: string[] | undefined
    if (response.ok) {
      const body = await response.json() as { data?: { id?: unknown; state?: unknown }[] }
      if (Array.isArray(body.data)) {
        ids = body.data
          .filter(entry => entry.state === 'loaded' && typeof entry.id === 'string' && entry.id !== '')
          .map(entry => entry.id as string)
      }
    }
    if (ids === undefined) {
      // Older LM Studio (< 0.3.16) has no native list endpoint: fall back to
      // the OpenAI-compatible list (loaded models come newest-first there).
      let openaiResponse: Response
      try {
        openaiResponse = await fetch(apiBase(base, '/models'), { signal: AbortSignal.timeout(15000) })
      } catch (error) {
        throw new Error('无法连接本地 LM Studio 服务器，请确认已启动本地服务 (Developer 页 → Start Server，默认端口 1234)：'
          + (error instanceof Error ? error.message : String(error)))
      }
      if (!openaiResponse.ok) throw new Error(`获取模型列表失败: HTTP ${openaiResponse.status}`)
      const openaiBody = await openaiResponse.json() as { data?: { id?: unknown }[] }
      ids = (openaiBody.data ?? [])
        .map(entry => typeof entry.id === 'string' ? entry.id : '')
        .filter(Boolean)
    }
    return ids.map((id, index) => ({ id, label: modelLabel(index) }))
  }

  /** Resolve the model for one call: explicit arg > configured > auto-pick. */
  async resolveModel(explicit?: string): Promise<string> {
    if (explicit !== undefined && explicit.trim() !== '') return explicit.trim()
    const configured = this.getConfig().model.trim()
    if (configured !== '') return configured
    const models = await this.listModels()
    if (models.length === 0) throw new Error('LM Studio 当前没有已加载的模型（请先在 LM Studio 中加载一个视觉模型）')
    const model = pickVisionModel(models.map(m => m.id))
    if (model === undefined) throw new Error('LM Studio 当前没有已加载的模型')
    return model
  }

  /** One raw chat round-trip (no empty-content policy — see recognize). */
  private async chatOnce(model: string, input: RecognizeInput): Promise<{ content: unknown; reasoning: string; model: string }> {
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
    const payload = await response.json() as {
      choices?: { message?: { content?: unknown; reasoning_content?: unknown } }[]
      model?: unknown
    }
    const message = payload.choices?.[0]?.message
    const reasoning = typeof message?.reasoning_content === 'string' ? message.reasoning_content : ''
    return {
      content: message?.content,
      reasoning,
      model: typeof payload.model === 'string' ? payload.model : model,
    }
  }

  /**
   * Run one image chat completion. Thinking models (e.g. minicpm-v-4.6-thinking)
   * occasionally return an empty `content` with the whole answer in
   * `reasoning_content`, so an empty first answer gets one retry and then falls
   * back to the reasoning text before failing.
   */
  async recognize(input: RecognizeInput): Promise<RecognizeResult> {
    const model = await this.resolveModel(input.model)
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const chat = await this.chatOnce(model, input)
      const text = messageText(chat.content)
      if (text.trim() !== '') return { text, model: chat.model }
      if (attempt === 1 && chat.reasoning.trim() !== '') {
        return { text: chat.reasoning.trim(), model: chat.model }
      }
      await new Promise(resolve => setTimeout(resolve, 2000))
    }
    throw new Error('LM Studio 响应中没有文本内容（模型可能未加载或不是视觉模型；可在设置面板手动指定模型后重试）')
  }
}
