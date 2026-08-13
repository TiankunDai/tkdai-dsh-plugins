# dsh-lmstudio-vision — DSH Web GUI 本地 LM Studio 视觉识别插件

连接本地 [LM Studio](https://lmstudio.ai/) 服务器的 OpenAI 兼容接口（默认
`http://127.0.0.1:1234`），调用其视觉模型（首选 `google/gemma-4-31b-qat`，
精度较高；minicpm 系列精度较差不推荐）对本地图片与 Windows 剪贴板图片做视觉
识别、描述与 OCR。

## 能力

- **Agent 工具**（host 半区注册，任何会话可用）
  - `lmstudio_vision` — 识别本地图片文件（绝对路径）
  - `lmstudio_clipboard` — 读取剪贴板中的图片（截图 / 复制后）直接识别
  - `lmstudio_models` — 列出已加载模型并标注首选/推荐视觉模型
- **设置页面板**（browser 半区）：「设置 → LM Studio 视觉识别」
  配置服务地址 / 模型 / 默认提示词 / 温度 / 最大 Token，一键识别本地图片或
  剪贴板图片；配置持久化到 `~/.dsh/dsh-lmstudio-vision.json`
- **模型自动选择**：省略 model 时按 gemma-3/4 → 其他视觉模型 → 其他非嵌入
  模型的顺序自动挑选

## 安装

本仓库是插件 monorepo（tkdai-dsh-plugins），`packages/dsh-lmstudio-vision`
即插件包。构建后安装到 DSH profile：

```
pnpm build
dsh plugin --profile web add link:<本仓库绝对路径>/packages/dsh-lmstudio-vision
```

例如本机：

```
dsh plugin --profile web add link:C:/Users/tkdai/tkdai-dsh-plugins/packages/dsh-lmstudio-vision
```

重启 DSH（`dsh web`）并刷新页面即可。`dsh plugin` 会自动把包名加入
`dsh.profile.bundles`（本包声明了 `dsh.bundle`）。

## 结构

- `src/index.ts` — host 半区入口：engine、routes、tools、system-prompt 公告
- `src/config.ts` — 配置存储（`~/.dsh/dsh-lmstudio-vision.json`，原子写入）
- `src/engine.ts` — LM Studio OpenAI 兼容客户端（listModels / 图片 chat）
- `src/clipboard.ts` — Windows PowerShell 剪贴板图片提取（temp PNG）
- `src/routes.ts` — `/api/lmstudio-vision/*`（仅 loopback + 同源信任围栏）
- `src/client/` — browser 半区（设置页面板）
- `cordis.patch.yml` — bundle patch 插件行（id `lmstudio-vision`）
- `tsconfig.json` / `tsdown.config.ts` — 构建与类型（同 task-board / dsh-ssh）

## 限制

- 需要 LM Studio 已启动本地服务并加载视觉模型；图片超过 25MB 会拒绝
- 剪贴板读取依赖 Windows PowerShell 5.1（`Get-Clipboard -Format Image`）
- 识别消耗本地算力，请求超时 180s；API 路由仅本机回环可访问
