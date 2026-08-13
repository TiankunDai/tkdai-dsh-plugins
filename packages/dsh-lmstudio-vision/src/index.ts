/**
 * dsh-lmstudio-vision — host half. Mounts the LM Studio engine (OpenAI-
 * compatible listModels / image chat completion over plain fetch), the
 * /api/lmstudio-vision route family, the agent tools (lmstudio_vision,
 * lmstudio_clipboard, lmstudio_models), a persistent JSON config store
 * (~/.dsh/dsh-lmstudio-vision.json), and a system-prompt announcement. The
 * browser half (./client) renders the「LM Studio 视觉识别」settings section.
 * Everything rides official NPM SDK packages — no dsh source changes.
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-tools'
import { ConfigStore } from './config.ts'
import { LmStudioEngine } from './engine.ts'
import { makeRoutes } from './routes.ts'
import { makeClipboardTool, makeModelsTool, makeVisionTool } from './tools.ts'

/** Stable cordis plugin name. */
export const name = 'lmstudio-vision'

/** Services required before the surfaces can mount. */
export const inject = ['webServer', 'tools', 'systemPrompt']

/** Order of the announcement section within the tool-guidance band. */
const SECTION_ORDER = 160

/** Model-facing announcement: plugin presence, capabilities, and limits. */
export const VISION_GUIDANCE = '本机已安装 dsh-lmstudio-vision 插件（本地 LM Studio 视觉识别）：设置页「LM Studio 视觉识别」面板可配置服务地址/模型并一键识别本地或剪贴板图片；配置存 ~/.dsh/dsh-lmstudio-vision.json。能力：lmstudio_vision 识别本地图片、lmstudio_clipboard 识别剪贴板图片（用户截图或复制图片后）、lmstudio_models 列出已加载模型并标注视觉模型；默认连接 http://127.0.0.1:1234，省略 model 时自动优先选择已加载的 gemma 视觉模型（google/gemma-4-31b-qat，精度较高；minicpm 系列精度较差不推荐）。需要 LM Studio 已启动本地服务（Developer 页 → Start Server）并加载视觉模型。用户提到「LM Studio / 本地视觉识别 / 识别剪贴板图片 / 识别本地图片」时即指本插件，请据此协作。'

/**
 * Mount the engine, routes, tools, and announcement.
 * @param ctx - host plugin context carrying webServer/tools/systemPrompt.
 */
export function apply(ctx: Context): void {
  const store = new ConfigStore()
  const engine = new LmStudioEngine(() => store.load())

  const routes = makeRoutes({ store, engine })
  const tools = [
    makeVisionTool(engine, () => store.load()),
    makeClipboardTool(engine, () => store.load()),
    makeModelsTool(engine, () => store.load()),
  ]

  ctx.effect(() => {
    const disposers = [
      ...routes.map(route => ctx.webServer.register(route)),
      ...tools.map(tool => ctx.tools.register(tool)),
    ]
    return () => { for (const dispose of disposers) dispose() }
  }, 'lmstudio-vision: surfaces')

  ctx.systemPrompt.section({
    name: 'plugin:lmstudio-vision',
    order: SECTION_ORDER,
    text: VISION_GUIDANCE,
  })
}
