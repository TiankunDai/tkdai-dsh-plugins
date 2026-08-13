# dsh-plugins

Community plugin collection for **DSH (DeepSeek Harness) Web GUI**. Every plugin is a
standalone installable package following the dsh-web-ui plugin convention
(`dsh.bundle.patch` + `dsh.client` dual half), hot-pluggable without any dsh
source changes.

DSH (DeepSeek Harness) Web GUI 社区插件集合。每个插件都是符合 dsh-web-ui 插件约定的
独立可安装包（`dsh.bundle.patch` + `dsh.client` 双半区），热插拔安装，无需修改
DSH 源码。

## Plugins

| Package | Description |
| --- | --- |
| [`packages/dsh-lmstudio-vision`](packages/dsh-lmstudio-vision) | Local LM Studio vision recognition: `lmstudio_vision` / `lmstudio_clipboard` / `lmstudio_models` agent tools + a「LM Studio 视觉识别」settings panel; prefers google/gemma-4-31b-qat |

## Build

```
pnpm install
pnpm build
```

## Install into a DSH profile

```
dsh plugin --profile web add link:<path-to-this-repo>/packages/dsh-lmstudio-vision
```

Then restart DSH (`dsh web`) and refresh the page. `dsh plugin` appends the package
to `dsh.profile.bundles` automatically (plugin packages declare `dsh.bundle`).

## Repository layout

- `packages/<name>/src/index.ts` — host half (runs in the DSH host process)
- `packages/<name>/src/client/` — browser half (settings panels, DOM surfaces)
- `packages/<name>/cordis.patch.yml` — bundle patch plugin row
- `shared/tsdown.client.ts` — shared build preset (follows the dsh-web-ui `clientBundle` convention)

## License

[BSD-3-Clause](LICENSE)
