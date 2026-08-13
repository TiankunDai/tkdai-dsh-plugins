/**
 * The「LM Studio 视觉识别」settings panel: server/model/prompt configuration
 * (persisted on the host), loaded-model listing with vision labels, and
 * one-click recognition of a local image path or the clipboard bitmap.
 */

import { useEffect, useState } from 'react'
import { VisionApi, VisionApiError, type ModelPayload, type VisionConfigPayload } from './api.ts'
import css from './panel.module.css'

/** One labelled text/number input row. */
function Field(props: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  numeric?: boolean
  step?: string
  min?: string
  max?: string
  labelWidth?: number
}) {
  return (
    <div className={css.row}>
      <span className={css.label} style={props.labelWidth !== undefined ? { width: props.labelWidth } : undefined}>{props.label}</span>
      <input
        className={props.numeric === true ? `${css.input} ${css.num}` : css.input}
        type={props.numeric === true ? 'number' : 'text'}
        value={props.value}
        step={props.numeric === true ? props.step : undefined}
        min={props.numeric === true ? props.min : undefined}
        max={props.numeric === true ? props.max : undefined}
        placeholder={props.placeholder}
        onChange={event => { props.onChange(event.target.value) }}
      />
    </div>
  )
}

/** The settings section content (owner props like close are unused). */
export function Panel() {
  const api = new VisionApi()
  const [baseUrl, setBaseUrl] = useState('http://127.0.0.1:1234')
  const [model, setModel] = useState('')
  const [prompt, setPrompt] = useState('请详细描述这张图片的内容。')
  const [temperature, setTemperature] = useState('0.2')
  const [maxTokens, setMaxTokens] = useState('1024')
  const [imagePath, setImagePath] = useState('')
  const [models, setModels] = useState<ModelPayload[]>([])
  const [result, setResult] = useState('')
  const [status, setStatus] = useState('')
  const [statusError, setStatusError] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    api.getConfig().then((config) => {
      if (!alive) return
      setBaseUrl(config.baseUrl)
      setModel(config.model)
      setPrompt(config.prompt)
      setTemperature(String(config.temperature))
      setMaxTokens(String(config.maxTokens))
    }).catch((error: unknown) => {
      if (alive) note(error instanceof Error ? error.message : String(error), true)
    })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const note = (text: string, isError: boolean): void => {
    setStatus(text)
    setStatusError(isError)
  }

  const payload = (): VisionConfigPayload => ({
    baseUrl: baseUrl.trim() === '' ? 'http://127.0.0.1:1234' : baseUrl.trim(),
    model: model.trim(),
    prompt,
    temperature: parseFloat(temperature) || 0.2,
    maxTokens: parseInt(maxTokens, 10) || 1024,
  })

  const save = (): void => {
    setBusy(true)
    note('正在保存配置…', false)
    void api.setConfig(payload()).then(() => {
      setBusy(false)
      note('配置已保存（持久化到 ~/.dsh/dsh-lmstudio-vision.json）', false)
    }).catch((error: unknown) => {
      setBusy(false)
      note(error instanceof VisionApiError ? error.message : String(error), true)
    })
  }

  const refreshModels = (): void => {
    setBusy(true)
    note('正在获取模型列表…', false)
    void api.listModels(payload().baseUrl).then((entries) => {
      setBusy(false)
      setModels(entries)
      note(`已加载模型 ${entries.length} 个`, false)
    }).catch((error: unknown) => {
      setBusy(false)
      note(error instanceof VisionApiError ? error.message : String(error), true)
    })
  }

  const run = (kind: 'file' | 'clip'): void => {
    if (kind === 'file' && imagePath.trim() === '') {
      note('请先填写图片路径', true)
      return
    }
    setBusy(true)
    setResult('')
    note(kind === 'file' ? '正在识别本地图片…' : '正在识别剪贴板图片…', false)
    const options = payload()
    const promise = kind === 'file'
      ? api.recognizeLocal(imagePath.trim(), options)
      : api.recognizeClipboard(options)
    promise.then((outcome) => {
      setBusy(false)
      setResult(outcome.text)
      const extra = kind === 'file' ? '' : ` (${outcome.width ?? '?'}x${outcome.height ?? '?'})`
      note(`完成 — 模型: ${outcome.model}${extra}`, false)
    }).catch((error: unknown) => {
      setBusy(false)
      note(error instanceof VisionApiError ? error.message : String(error), true)
    })
  }

  return (
    <div className={css.panel}>
      <h3>LM Studio 视觉识别</h3>
      <p className={css.hint}>
        需要 LM Studio 已启动本地服务 (Developer 页 → Start Server，默认端口 1234) 并加载视觉模型
        （推荐 google/gemma-4-31b-qat）。保存后的配置会持久化，lmstudio_vision / lmstudio_clipboard
        工具也会使用这些默认值。
      </p>
      <Field label="服务地址" value={baseUrl} onChange={setBaseUrl} placeholder="http://127.0.0.1:1234" />
      <Field label="模型 (留空自动)" value={model} onChange={setModel} placeholder="留空时优先选择 gemma 视觉模型" />
      <Field label="默认提示词" value={prompt} onChange={setPrompt} />
      <div className={css.row}>
        <Field label="温度" value={temperature} onChange={setTemperature} numeric step="0.1" min="0" max="2" />
        <span className={css.label} style={{ width: 96 }}>最大 Token</span>
        <input
          className={`${css.input} ${css.num}`}
          type="number"
          value={maxTokens}
          step="16"
          min="16"
          max="8192"
          onChange={event => { setMaxTokens(event.target.value) }}
        />
      </div>
      <div className={css.actions}>
        <button type="button" className={`${css.btn} ${css.btnPrimary}`} disabled={busy} onClick={save}>保存配置</button>
        <button type="button" className={css.btn} disabled={busy} onClick={refreshModels}>刷新模型列表</button>
      </div>
      {models.length > 0
        ? (
          <div className={css.models}>
            {models.map(entry => (
              <div key={entry.id}>{entry.id}{entry.label !== '' ? ` — ${entry.label}` : ''}</div>
            ))}
          </div>
        )
        : null}
      <Field label="图片路径" value={imagePath} onChange={setImagePath} placeholder="D:\images\photo.jpg" />
      <div className={css.actions}>
        <button type="button" className={`${css.btn} ${css.btnPrimary}`} disabled={busy} onClick={() => { run('file') }}>识别本地图片</button>
        <button type="button" className={`${css.btn} ${css.btnPrimary}`} disabled={busy} onClick={() => { run('clip') }}>识别剪贴板图片</button>
      </div>
      <div className={statusError ? `${css.status} ${css.statusError}` : css.status}>{status}</div>
      {result !== '' ? <div className={css.result}>{result}</div> : null}
    </div>
  )
}
