# tkdai-dsh-plugins

tkdai 的个人 DSH 插件仓库。每个插件是一个独立可安装包（`dsh.bundle.patch` +
`dsh.client` 双半区），安装方式与 dsh-web-ui 系列插件一致。

## 插件

| 包 | 说明 |
| --- | --- |
| `packages/dsh-lmstudio-vision` | 本地 LM Studio 视觉识别：`lmstudio_vision` / `lmstudio_clipboard` / `lmstudio_models` 工具 + 设置页「LM Studio 视觉识别」面板，首选 google/gemma-4-31b-qat |

## 构建

```
pnpm install
pnpm build
```

## 安装到 DSH profile

```
dsh plugin --profile web add link:C:/Users/tkdai/tkdai-dsh-plugins/packages/dsh-lmstudio-vision
```

然后重启 DSH 并刷新页面。`dsh plugin` 会自动把包名加入
`dsh.profile.bundles`（插件包声明了 `dsh.bundle`）。

## 结构

- `packages/<name>/src/index.ts` — host 半区入口（运行在 DSH host 进程）
- `packages/<name>/src/client/` — browser 半区（设置页面板等）
- `packages/<name>/cordis.patch.yml` — bundle patch 插件行
- `shared/tsdown.client.ts` — 共享构建预设（沿用 dsh-web-ui 的 clientBundle 约定）
