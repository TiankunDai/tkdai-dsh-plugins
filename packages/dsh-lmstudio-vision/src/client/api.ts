/**
 * Browser-side API client for the /api/lmstudio-vision route family. The only
 * data access path the settings panel uses — plain fetch, same origin.
 */

/** Error carrying the route's JSON error message. */
export class VisionApiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VisionApiError'
  }
}

/** Parse a JSON response or throw a VisionApiError. */
async function readJson<T>(response: Response): Promise<T> {
  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new VisionApiError(`HTTP ${response.status}: invalid JSON response`)
  }
  if (!response.ok) {
    const message = typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string'
      ? (body as { error: string }).error
      : `HTTP ${response.status}`
    throw new VisionApiError(message)
  }
  return body as T
}

/** Plugin config payload. */
export interface VisionConfigPayload {
  baseUrl: string
  model: string
  prompt: string
  temperature: number
  maxTokens: number
}

/** Recognition outcome payload. */
export interface RecognizePayload {
  text: string
  model: string
  imagePath?: string
  width?: number
  height?: number
}

/** One loaded model entry. */
export interface ModelPayload {
  id: string
  label: string
}

type Envelope<T> = T & { ok?: boolean; error?: string }

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const payload = await readJson<Envelope<T>>(response)
  if (payload.ok === false) throw new VisionApiError(payload.error ?? '请求失败')
  return payload
}

/** The panel's only data entry point. */
export class VisionApi {
  async getConfig(): Promise<VisionConfigPayload> {
    const body = await post<{ config: VisionConfigPayload }>('/api/lmstudio-vision/config', {})
    return body.config
  }

  async setConfig(config: VisionConfigPayload): Promise<VisionConfigPayload> {
    const body = await post<{ config: VisionConfigPayload }>('/api/lmstudio-vision/config/set', { config })
    return body.config
  }

  async listModels(baseUrl: string): Promise<ModelPayload[]> {
    const body = await post<{ models: ModelPayload[] }>('/api/lmstudio-vision/models', { baseUrl })
    return body.models
  }

  async recognizeLocal(imagePath: string, options: Omit<VisionConfigPayload, 'model'> & { model: string }): Promise<RecognizePayload> {
    return post<RecognizePayload>('/api/lmstudio-vision/recognize', { imagePath, ...options })
  }

  async recognizeClipboard(options: Omit<VisionConfigPayload, 'model'> & { model: string }): Promise<RecognizePayload> {
    return post<RecognizePayload>('/api/lmstudio-vision/clipboard', options)
  }
}
