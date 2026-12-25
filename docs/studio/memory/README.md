# Studio 内存采样

`memory-report.json` 由 `npm run studio:memory` 生成：

- 工程：`examples/svg-stress-100.json`（60s / 101 SVG 节点 / 300 轨道 / 800+ 关键帧）。
- 操作：30 次真实编辑（删除相机 clip）+ Undo，每 5 次重开项目，穿插深 seek。
- 采样：每 10 次 `HeapProfiler.collectGarbage` 后读 CDP `JSHeapUsedSize`；Studio server 走同进程
  `process.memoryUsage()`；chrome 为 `Get-Process chrome` 工作集合计（非精确 PSS）。
- 结果：heap 9.52 → 11.71 MB（+2.19 MB，阈值 16 MB）；chrome 峰值 359.34 MB；server RSS
  237.15 → 166.51 MB（GC 后下降）。未发现持续无界增长。

局限：chrome RSS 是进程工作集之和；本机测量，不含远端 CI；编辑类型为删除 clip + Undo，未覆盖
所有编辑命令。
