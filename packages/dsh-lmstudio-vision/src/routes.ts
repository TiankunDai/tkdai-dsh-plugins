/**
 * The /api/lmstudio-vision route family: config get/set, model listing, and
 * local-image / clipboard recognition. Every route carries a loopback-only
 * trust fence (plus browser same-origin markers) — these endpoints make
 * machine-local model calls and read the clipboard, so LAN-exposed dsh web
 * deployments must not serve them.
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { ConfigStore, type LmStudioConfig } from './config.ts'
import type { LmStudioEngine } from './engine.ts'
import { recognizeClipboardImage, recognizeLocalImage } from './tools.ts'

/** Route family prefix. */
export const VISION_API = '/api/lmstudio-vision'

/** Cap on JSON request bodies (recognition payloads are small). */
const MAX_JSON_BODY_BYTES = 64 * 1024

/** Loopback literal check plus browser same-origin markers (mirrors dsh-ssh's fence). */
function isLoopbackRequest(request: IncomingMessage): boolean {
  const address = request.socket.remoteAddress
  if (address !== '127.0.0.1' && address !== '::1' && address !== '::ffff:127.0.0.1') return false
  const host = request.headers.host
  if (typeof host !== 'string') return false
  let hostUrl: URL
  try {
    hostUrl = new URL(`http://${host}`)
  } catch {
    return false
  }
  if (hostUrl.hostname !== '127.0.0.1' && hostUrl.hostname !== 'localhost' && hostUrl.hostname !== '[::1]') return false
  if (request.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = request.headers.origin
  if (origin === undefined) return true
  try {
    return new URL(origin).host === hostUrl.host
  } catch {
    return false
  }
}

/** One JSON response. */
function writeJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'referrer-policy': 'no-referrer' })
  res.end(payload)
}

/** Read a JSON request body (undefined when too large or unparseable). */
async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = chunk as Buffer
    size += buffer.length
    if (size > MAX_JSON_BODY_BYTES) return undefined
    chunks.push(buffer)
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}

/** Error message from an unknown thrown value. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Route family dependencies. */
export interface VisionRoutesDeps {
  store: ConfigStore
  engine: LmStudioEngine
}

/**
 * Build every /api/lmstudio-vision route (exact paths, POST-only).
 * @param deps - config store and engine.
 * @returns the route list.
 */
export function makeRoutes(deps: VisionRoutesDeps): WebRoute[] {
  const { store, engine } = deps

  /** Guard helper: fence + method check. */
  const guard = (req: IncomingMessage, res: ServerResponse, method: string): boolean => {
    if (!isLoopbackRequest(req)) {
      writeJson(res, 403, { error: 'forbidden: loopback-only' })
      return false
    }
    if (req.method !== method) {
      writeJson(res, 405, { error: `method not allowed: ${req.method ?? ''}` })
      return false
    }
    return true
  }

  /** One JSON handler template: parse body, run fn, map outcome/error. */
  const jsonHandler = (
    req: IncomingMessage,
    res: ServerResponse,
    fn: (body: Record<string, unknown>) => Promise<unknown>,
  ): void => {
    void (async () => {
      const body = await readJsonBody(req)
      if (body === undefined) {
        writeJson(res, 400, { error: 'invalid JSON body' })
        return
      }
      try {
        writeJson(res, 200, await fn(body))
      } catch (error) {
        writeJson(res, 200, { ok: false, error: errorMessage(error) })
      }
    })()
  }

  return [
    {
      kind: 'exact',
      path: `${VISION_API}/config`,
      handler: (req, res) => {
        if (!guard(req, res, 'POST')) return
        writeJson(res, 200, { ok: true, config: store.load() })
      },
    },
    {
      kind: 'exact',
      path: `${VISION_API}/config/set`,
      handler: (req, res) => {
        if (!guard(req, res, 'POST')) return
        jsonHandler(req, res, async (body) => {
          const config = body.config
          if (typeof config !== 'object' || config === null) throw new Error('config must be an object')
          const saved = store.update(config as Record<string, unknown>)
          return { ok: true, config: saved }
        })
      },
    },
    {
      kind: 'exact',
      path: `${VISION_API}/models`,
      handler: (req, res) => {
        if (!guard(req, res, 'POST')) return
        jsonHandler(req, res, async (body) => {
          const baseUrl = typeof body.baseUrl === 'string' && body.baseUrl !== '' ? body.baseUrl : store.load().baseUrl
          const models = await engine.listModels(baseUrl)
          return { ok: true, models }
        })
      },
    },
    {
      kind: 'exact',
      path: `${VISION_API}/recognize`,
      handler: (req, res) => {
        if (!guard(req, res, 'POST')) return
        jsonHandler(req, res, async (body) => {
          const outcome = await recognizeLocalImage(engine, () => store.load(), {
            imagePath: typeof body.imagePath === 'string' ? body.imagePath : undefined,
            prompt: typeof body.prompt === 'string' ? body.prompt : undefined,
            model: typeof body.model === 'string' ? body.model : undefined,
            baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
            temperature: typeof body.temperature === 'number' ? body.temperature : undefined,
            maxTokens: typeof body.maxTokens === 'number' ? body.maxTokens : undefined,
          })
          return { ok: true, ...outcome }
        })
      },
    },
    {
      kind: 'exact',
      path: `${VISION_API}/clipboard`,
      handler: (req, res) => {
        if (!guard(req, res, 'POST')) return
        jsonHandler(req, res, async (body) => {
          const outcome = await recognizeClipboardImage(engine, () => store.load(), {
            prompt: typeof body.prompt === 'string' ? body.prompt : undefined,
            model: typeof body.model === 'string' ? body.model : undefined,
            baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : undefined,
            temperature: typeof body.temperature === 'number' ? body.temperature : undefined,
            maxTokens: typeof body.maxTokens === 'number' ? body.maxTokens : undefined,
          })
          return { ok: true, ...outcome }
        })
      },
    },
  ] satisfies WebRoute[]
}
