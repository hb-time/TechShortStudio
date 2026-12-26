# 重渲染套件 ·《一次 HTTPS 请求是如何完成的？》

本目录让另一位使用者在一台新电脑上打开工程、重建音频并导出同一支 35s 视频。

## 引擎基线

- 仓库：TechShort Engine
- 引擎提交：`f84580b`（`Add V3 continuous camera follow and capability closure`）
- 本任务没有改 `src/`、`studio/src/` 或渲染引擎；只改 VideoSpec 生成器、旁白/资产脚本、E2E 与交付文档。
- 本机在导出时使用了工作树里既有的 colorSpace 写法（`scripts/render.ts` / `studio/server/renderQueue.ts` 中 `colorSpace: "bt709"` 替代旧 `ffmpegOverride`）。它只影响容器颜色标签，不改变动画。若在新电脑严格检出于 `f84580b`，两种写法都会得到 yuv420p / bt709 / tv range；详见 `../provenance.json`。

## 目录

```
render-kit/
  README.md
  scripts/
    make-https-film.ts        # 生成 examples/https-first-request-2026.json
    make-https-voice.ts       # 生成 8 句 SAPI 旁白并回填时长
    style-kit.ts              # SVG 节点/轨道辅助
    sapi-voice.ps1            # Windows SAPI 合成封装
    make-bgm.mjs              # 合成 bgm-calm-120.mp3
    make-assets.mjs           # 合成 click/send/arrive/success
```

## 一、只重渲染（最快）

前提：新电脑已有引擎仓库的 `f84580b`，并把 Pack 里的 `public/assets/` 放回仓库的 `public/assets/`。

```powershell
# 1. 安装依赖
npm ci

# 2. 校验 spec
npx tsx scripts/validate.ts examples/https-first-request-2026.json

# 3. 直接使用 Pack 内 spec（source-spec.json 与 examples 一致）
Copy-Item ..\https-delivery\source-spec.json examples\https-first-request-2026.json -Force

# 4. CLI 渲染
npx tsx scripts/render.ts --spec examples/https-first-request-2026.json --out out/preview.mp4 --crf 19
```

> `source-spec.json` 与 `examples/https-first-request-2026.json` 的 SHA-256 相同；`project.json` 是 Studio 保存/重开后的工程（含两次真实 UI 编辑），用于 Studio 打开，不是 CLI 输入。

## 二、从零重建音频与 spec

```powershell
# 1. 旁白（Windows，Microsoft Huihui zh-CN）
npx tsx scripts/make-https-voice.ts 3

# 2. 音乐 / 音效（若需要重建）
node scripts/make-bgm.mjs
node scripts/make-assets.mjs

# 3. 生成完整 VideoSpec（会写入 examples/https-first-request-2026.json）
npx tsx scripts/make-https-film.ts

# 4. 校验并渲染
npx tsx scripts/validate.ts examples/https-first-request-2026.json
npx tsx scripts/render.ts --spec examples/https-first-request-2026.json --out out/preview.mp4 --crf 19
```

注意：

- `make-https-voice.ts` 会调用 `sapi-voice.ps1`，需要 Windows 且安装 Huihui 语音；其他平台可直接使用 Pack 内 8 个 WAV，不重生成。
- `make-https-film.ts` 默认把资产路径写成 `assets/voice/...`、`assets/audio/...`（相对 `public/`），所以音频必须放在 `public/assets/`。
- 旁白文本/时长/帧对齐见 `../narration/narration-script.md`；任何改动后重新运行 `make-https-voice.ts` 并核听。

## 三、在 Studio 打开

```powershell
npm run studio:build   # 如尚未构建
# 启动 Studio 后打开 project.json
```

`project.json` 已包含：
- `cam-follow-rest` 锚点 `0.45`（原始 `0.47`，真实 UI 编辑）；
- 证书标题填色 `#FCD98A`（原始 `#F5B942`，真实 UI 编辑）；
- 8 个旁白资产引用与 5 个音乐/音效引用。

Studio 的 Render Center 可再次导出整片或单帧；队列检查（1050f、H.264、AAC 48k、bt709、解码）见 `../report.json`。

## 四、音频清单（13 个）

| 类别 | 文件 |
| --- | --- |
| 旁白 | `public/assets/voice/https-first-request-2026-n1…n8.wav` |
| 音乐 | `public/assets/audio/bgm-calm-120.mp3` |
| 音效 | `public/assets/audio/click.mp3`、`send.mp3`、`arrive.mp3`、`success.mp3` |

SHA-256 与许可见 `../provenance.json`。旁白为系统合成音，不随 Pack 分发语音模型；音乐/音效为引擎自研 CC0-1.0。

## 五、验收命令

```powershell
npx tsc --noEmit
npx eslint scripts/make-https-film.ts studio/e2e/httpsFilm.e2e.ts
npx tsx scripts/validate.ts examples/https-first-request-2026.json
# 可选：Studio 操作录像 + 队列渲染
npx tsx studio/e2e/httpsFilm.e2e.ts
```

E2E 会覆盖保存/重开、两次真实 UI 编辑、15 张关键帧与整片渲染；最近一次为 78 checks、0 page errors。
