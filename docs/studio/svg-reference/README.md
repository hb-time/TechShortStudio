# SVG 独立像素参照

- `reference.svg` — 手写参照，Chromium 原生 SVG 渲染（不经 Studio 求值器）。
- `reference.png` — 参照渲染结果（960×540）。
- `engine.png` — 同一图形写成 VideoSpec 后由项目渲染器输出的同帧图。
- `diff.png` — `blend=difference,negate`（差异处偏暗，一致处接近白色）。
- `metrics.json` — 每个用例的 mean / >8 像素占比 / max，以及中间插值帧结果。
- `reference-spec.json` / `reference-spec-mid.json` — 可复现的 VideoSpec。

复现：

```bash
npm run studio:build     # 仅首次或渲染器改动后需要
$env:STUDIO_CHROMIUM_PATH="<chromium 路径>"
npx tsx scripts/svg-pixel-reference.ts
```

判定：几何/合成错误 = `max > 60 且 >8 像素占比 > 2%`；只有边缘抗锯齿时占比很低（mask 1.5%、
插值帧 0.1%）。未放宽容差，也未删除失败用例。
