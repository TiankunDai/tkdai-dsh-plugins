/**
 * Windows clipboard image extraction via Windows PowerShell 5.1:
 * Get-Clipboard -Format Image (fallback: System.Windows.Forms) → temp PNG →
 * read the bytes in Node → cleanup. One spawnSync round-trip; stdout carries
 * only an ASCII JSON envelope (path + dimensions) so console codepage
 * differences cannot corrupt it.
 */

import { spawnSync } from 'node:child_process'
import { readFileSync, unlinkSync } from 'node:fs'
import type { ClipboardImage } from './engine.ts'

/** No-image sentinel (ASCII, codepage-safe). */
const NO_IMAGE_MARKER = 'NO_CLIPBOARD_IMAGE'

/** The PowerShell extraction script (Windows PowerShell 5.1 syntax). */
const SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '$img = $null',
  'try { $img = Get-Clipboard -Format Image } catch { }',
  'if ($null -eq $img) { try { Add-Type -AssemblyName System.Windows.Forms; $img = [System.Windows.Forms.Clipboard]::GetImage() } catch { } }',
  `if ($null -eq $img) { Write-Error "${NO_IMAGE_MARKER}"; exit 1 }`,
  '$tmp = Join-Path $env:TEMP ("dsh-lmstudio-clip-" + [guid]::NewGuid().ToString("N") + ".png")',
  '$img.Save($tmp)',
  '[pscustomobject]@{ path = [string]$tmp; width = [int]$img.Width; height = [int]$img.Height } | ConvertTo-Json -Compress',
].join('\n')

/** Read the clipboard bitmap as PNG bytes (throws a friendly error when absent). */
export function readClipboardImage(): ClipboardImage {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Sta', '-Command', SCRIPT], {
    encoding: 'utf8',
    timeout: 60000,
    windowsHide: true,
  })
  const stderr = (result.stderr ?? '').trim()
  if (result.error !== undefined) {
    throw new Error('无法执行 PowerShell 读取剪贴板: ' + result.error.message)
  }
  if (stderr.includes(NO_IMAGE_MARKER)) {
    throw new Error('剪贴板中没有图片（请先截图或复制一张图片到剪贴板）')
  }
  if (result.status !== 0) {
    throw new Error('读取剪贴板图片失败: ' + (stderr !== '' ? stderr.slice(0, 500) : `exit code ${result.status}`))
  }
  let parsed: { path?: unknown; width?: unknown; height?: unknown } = {}
  try {
    parsed = JSON.parse((result.stdout ?? '').trim()) as typeof parsed
  } catch {
    throw new Error('解析剪贴板输出失败: ' + (result.stdout ?? '').slice(0, 300))
  }
  if (typeof parsed.path !== 'string' || parsed.path === '') {
    throw new Error('剪贴板输出缺少临时文件路径')
  }
  try {
    const data = readFileSync(parsed.path)
    const width = typeof parsed.width === 'number' ? parsed.width : 0
    const height = typeof parsed.height === 'number' ? parsed.height : 0
    return { data, mime: 'image/png', width, height }
  } finally {
    try { unlinkSync(parsed.path as string) } catch { /* already removed */ }
  }
}
