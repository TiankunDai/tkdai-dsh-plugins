/**
 * Agent tools: lmstudio_vision (local image file), lmstudio_clipboard
 * (clipboard bitmap), lmstudio_models (loaded models with vision labels).
 * All three resolve defaults from the live config store.
 */

import { readFileSync, statSync } from 'node:fs'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { readClipboardImage } from './clipboard.ts'
import type { LmStudioConfig } from './config.ts'
import { modelLabel, type LmStudioEngine } from './engine.ts'

/** Hard cap on source images (memory + LM Studio payload sanity). */
const MAX_IMAGE_BYTES = 25 * 1024 * 1024

/** One text content block (the only render shape these tools emit). */
function text(value: string): ContentBlock[] {
  return [{ type: 'text', text: value }]
}

/** Extension → image mime. */
function mimeFor(imagePath: string): string {
  const ext = imagePath.toLowerCase().split('.').pop() ?? ''
  if (ext === 'png') return 'image/png'
  if (ext === 'webp') return 'image/webp'
  if (ext === 'gif') return 'image/gif'
  if (ext === 'bmp') return 'image/bmp'
  if (ext === 'tif' || ext === 'tiff') return 'image/tiff'
  return 'image/jpeg'
}

/** Args shared by the recognition tools. */
interface RecognizeArgs {
  imagePath?: string
  prompt?: string
  model?: string
  baseUrl?: string
  temperature?: number
  maxTokens?: number
}

/** Outcome of one local-file recognition (shared by the tool and the API route). */
export interface FileOutcome {
  text: string
  model: string
  imagePath: string
}

/** Outcome of one clipboard recognition (shared by the tool and the API route). */
export interface ClipOutcome {
  text: string
  model: string
  width: number
  height: number
}

/** Resolve one call's parameters against the live config. */
function resolveParams(args: RecognizeArgs, config: LmStudioConfig): {
  baseUrl: string
  model: string
  prompt: string
  temperature: number
  maxTokens: number
} {
  return {
    baseUrl: typeof args.baseUrl === 'string' && args.baseUrl.trim() !== '' ? args.baseUrl.trim() : config.baseUrl,
    model: typeof args.model === 'string' ? args.model.trim() : config.model,
    prompt: typeof args.prompt === 'string' && args.prompt.trim() !== '' ? args.prompt : config.prompt,
    temperature: typeof args.temperature === 'number' ? args.temperature : config.temperature,
    maxTokens: typeof args.maxTokens === 'number' ? args.maxTokens : config.maxTokens,
  }
}

/** Recognize one local image file (shared by the tool and the API route). */
export async function recognizeLocalImage(
  engine: LmStudioEngine,
  getConfig: () => LmStudioConfig,
  args: RecognizeArgs,
): Promise<FileOutcome> {
  const imagePath = typeof args.imagePath === 'string' ? args.imagePath.trim() : ''
  if (imagePath === '') throw new Error('imagePath 不能为空，请提供本地图片的绝对路径')
  let stats
  try {
    stats = statSync(imagePath)
  } catch {
    throw new Error(`图片文件不存在: ${imagePath}`)
  }
  if (!stats.isFile()) throw new Error(`不是文件: ${imagePath}`)
  if (stats.size > MAX_IMAGE_BYTES) throw new Error(`图片超过 25MB 上限: ${imagePath}`)
  const config = getConfig()
  const params = resolveParams(args, config)
  const result = await engine.recognize({
    ...params,
    imageData: readFileSync(imagePath),
    mime: mimeFor(imagePath),
  })
  return { text: result.text, model: result.model, imagePath }
}

/** Recognize the current clipboard bitmap (shared by the tool and the API route). */
export async function recognizeClipboardImage(
  engine: LmStudioEngine,
  getConfig: () => LmStudioConfig,
  args: RecognizeArgs,
): Promise<ClipOutcome> {
  const image = readClipboardImage()
  const config = getConfig()
  const params = resolveParams(args, config)
  const result = await engine.recognize({
    ...params,
    imageData: image.data,
    mime: image.mime,
  })
  return { text: result.text, model: result.model, width: image.width, height: image.height }
}

/** The local-image recognition tool. */
export function makeVisionTool(engine: LmStudioEngine, getConfig: () => LmStudioConfig) {
  return defineTool({
    name: 'lmstudio_vision',
    description: '调用本地 LM Studio 服务器的视觉模型对本地图片进行视觉识别、内容描述或 OCR 文字提取。需要 LM Studio 已启动本地服务 (Developer 页 → Local Server, 默认 http://127.0.0.1:1234) 并且已加载一个视觉模型 (推荐 google/gemma-4-31b-qat, 精度较高; minicpm 系列精度较差不推荐)。imagePath 必须是本机文件系统上的绝对路径; 省略 model 时会自动优先选择已加载的 gemma 视觉模型。',
    parameters: {
      imagePath: { type: 'string', required: true, description: '本地图片文件的绝对路径, 如 D:\\images\\photo.jpg' },
      prompt: { type: 'string', description: '识别/描述指令, 默认 "请详细描述这张图片的内容。"; 需要 OCR 时可写 "提取图片中的所有文字"' },
      model: { type: 'string', description: 'LM Studio 模型 ID (推荐 google/gemma-4-31b-qat); 省略时自动从已加载模型中选择视觉模型' },
      baseUrl: { type: 'string', description: 'LM Studio OpenAI 兼容服务地址, 默认 http://127.0.0.1:1234' },
      temperature: { type: 'number', description: '采样温度 0~2, 默认 0.2' },
      maxTokens: { type: 'number', description: '最大生成 token 数, 默认 1024' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string', required: true },
          model: { type: 'string', required: true },
          imagePath: { type: 'string', required: true },
        },
      },
      render: (_args, value: FileOutcome) => text(
        `【LM Studio 视觉识别】\n模型: ${value.model}\n图片: ${value.imagePath}\n\n${value.text}`,
      ),
    },
    async execute(args) {
      return recognizeLocalImage(engine, getConfig, args)
    },
  })
}

/** The clipboard recognition tool. */
export function makeClipboardTool(engine: LmStudioEngine, getConfig: () => LmStudioConfig) {
  return defineTool({
    name: 'lmstudio_clipboard',
    description: '读取 Windows 剪贴板中当前的图片 (用户截图或复制图片后), 直接调用本地 LM Studio 的视觉模型进行识别, 无需提供文件路径。需要 LM Studio 已启动本地服务并加载视觉模型 (推荐 google/gemma-4-31b-qat); 剪贴板中没有图片时会返回错误。',
    parameters: {
      prompt: { type: 'string', description: '识别/描述指令, 默认 "请详细描述这张图片的内容。"; 需要 OCR 时可写 "提取图片中的所有文字"' },
      model: { type: 'string', description: 'LM Studio 模型 ID (推荐 google/gemma-4-31b-qat); 省略时自动从已加载模型中选择视觉模型' },
      baseUrl: { type: 'string', description: 'LM Studio OpenAI 兼容服务地址, 默认 http://127.0.0.1:1234' },
      temperature: { type: 'number', description: '采样温度 0~2, 默认 0.2' },
      maxTokens: { type: 'number', description: '最大生成 token 数, 默认 1024' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string', required: true },
          model: { type: 'string', required: true },
          width: { type: 'integer' },
          height: { type: 'integer' },
        },
      },
      render: (_args, value: ClipOutcome) => text(
        `【LM Studio 剪贴板识别】\n模型: ${value.model}\n来源: 剪贴板图片 (${value.width}x${value.height})\n\n${value.text}`,
      ),
    },
    async execute(args) {
      return recognizeClipboardImage(engine, getConfig, args)
    },
  })
}

/** The loaded-models listing tool. */
export function makeModelsTool(engine: LmStudioEngine, getConfig: () => LmStudioConfig) {
  return defineTool({
    name: 'lmstudio_models',
    description: '列出本地 LM Studio 服务器当前已加载的模型 ID, 并标注哪些是首选/推荐/可能的视觉模型, 供 lmstudio_vision 与 lmstudio_clipboard 选择。',
    parameters: {
      baseUrl: { type: 'string', description: 'LM Studio OpenAI 兼容服务地址, 默认 http://127.0.0.1:1234' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          models: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                label: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render: (_args, value: { models: { id: string; label: string }[] }) => {
        if (value.models.length === 0) return text('本地 LM Studio 未返回任何已加载模型（服务器可能未启动或尚未加载模型）')
        const lines = value.models.map(m => m.id + (m.label !== '' ? ` ${m.label}` : ''))
        return text('本地 LM Studio 已加载模型:\n' + lines.join('\n')
          + '\n\n调用 lmstudio_vision / lmstudio_clipboard 时可用 model 参数指定模型, 省略时自动优先选择 gemma 视觉模型。')
      },
    },
    async execute(args) {
      const config = getConfig()
      const baseUrl = typeof args.baseUrl === 'string' && args.baseUrl.trim() !== '' ? args.baseUrl.trim() : config.baseUrl
      const models = await engine.listModels(baseUrl)
      return { models: models.map(m => ({ id: m.id, label: modelLabel(m.id) })) }
    },
  })
}
