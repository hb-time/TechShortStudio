import { useEffect, useState } from "react";
import { api, mediaUrl } from "../api";
import { pick } from "../i18n";
import { formatBytes } from "../model";
import { shallowEqual, useStudioSelector, useStudioStore } from "../useStudio";
import type { RenderJob, RenderRequest } from "../types";

function uniqueStamp(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
}

export function RenderCenter() {
  const store = useStudioStore();
  const s = useStudioSelector(
    (state) => ({
      lang: state.lang,
      spec: state.spec,
      timeline: state.timeline,
      selection: state.selection,
      jobs: state.jobs,
      errorCount: state.errorCount,
      warningCount: state.warningCount,
      missingAssets: state.missingAssets,
      inFrame: state.inFrame,
      outFrame: state.outFrame,
    }),
    shallowEqual,
  );
  const lang = s.lang;
  const spec = s.spec;
  const timeline = s.timeline;
  const duration = timeline?.durationInFrames ?? 0;

  const [mode, setMode] = useState<"video" | "still">("video");
  const [rangeMode, setRangeMode] = useState<"full" | "range">("full");
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(180);
  const [frame, setFrame] = useState(0);
  const [outputPath, setOutputPath] = useState("out/studio-render.mp4");
  const [crf, setCrf] = useState(19);
  const [concurrency, setConcurrency] = useState(2);
  const [scale, setScale] = useState(1);
  const [loudnorm, setLoudnorm] = useState(true);
  const [confirmWarnings, setConfirmWarnings] = useState(false);
  const [previewSeconds, setPreviewSeconds] = useState(6);
  const [previewWidth, setPreviewWidth] = useState(spec?.output.width ?? 1080);
  const [previewHeight, setPreviewHeight] = useState(spec?.output.height ?? 1920);
  const [previewMute, setPreviewMute] = useState(true);
  const [previewHideCaptions, setPreviewHideCaptions] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  type Preflight = { ok: boolean; status: "READY" | "NEEDS_SETUP" | "BLOCKED"; node: string; browserExecutable: string | null; checks: { id: string; ok: boolean; state: string; detail: string; source: string }[] };
  const [preflight, setPreflight] = useState<Preflight | null>(null);
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const refreshPreflight = () => {
    setPreflightError(null);
    api
      .renderPreflight(spec ?? undefined)
      .then((response) => setPreflight(response.preflight))
      .catch((error) => setPreflightError(error instanceof Error ? error.message : String(error)));
  };
  useEffect(() => {
    refreshPreflight();
    // Environment-level checks plus current spec's missing-asset diagnosis.
  }, [spec?.id]);

  // Reset output name when the project changes.
  useEffect(() => {
    if (!spec) return;
    setOutputPath(`out/studio-${spec.id}-${mode === "still" ? "frame" : "video"}.${mode === "still" ? "png" : "mp4"}`);
    setConfirmWarnings(false);
  }, [spec?.id, mode]);

  useEffect(() => {
    if (!spec) return;
    setPreviewWidth(spec.output.width);
    setPreviewHeight(spec.output.height);
  }, [spec?.id, spec?.output.width, spec?.output.height]);

  useEffect(() => {
    if (!timeline) return;
    setFrom((prev) => Math.min(prev, Math.max(0, timeline.durationInFrames - 1)));
    setTo((prev) => Math.min(Math.max(1, prev), timeline.durationInFrames));
    setFrame(0);
  }, [spec?.id, timeline?.durationInFrames]);

  const quickRange = (seconds: number) => {
    const start = s.inFrame ?? store.state.playhead;
    const end = Math.min(duration, start + Math.round(seconds * (timeline?.fps ?? 30)));
    setRangeMode("range");
    setFrom(start);
    setTo(end);
  };

  const blocking = s.errorCount > 0 || !spec || !timeline || s.missingAssets.length > 0 || preflight?.status === "BLOCKED" || preflight?.status === "NEEDS_SETUP";
  const needsWarningConfirm = s.warningCount > 0 && !confirmWarnings;
  const canSubmit = !blocking && !needsWarningConfirm && outputPath.trim().length > 0 && (mode === "still" ? frame >= 0 && frame < duration : rangeMode === "full" || (from >= 0 && to <= duration && from < to));

  const submit = async () => {
    const request: RenderRequest =
      mode === "still"
        ? { mode: "still", outputPath: outputPath.trim(), frame, scale }
        : {
            mode: "video",
            outputPath: outputPath.trim(),
            from: rangeMode === "range" ? from : 0,
            to: rangeMode === "range" ? to : duration,
            crf,
            concurrency,
            scale,
            loudnorm,
          };
    if (mode === "video" && !outputPath.trim().endsWith(".mp4")) {
      store.toast("warn", pick(lang, "视频输出文件名必须以 .mp4 结尾", "Video output must end with .mp4"));
      return;
    }
    if (mode === "still" && !outputPath.trim().endsWith(".png")) {
      store.toast("warn", pick(lang, "静帧输出文件名必须以 .png 结尾", "Still output must end with .png"));
      return;
    }
    await store.submitRender(request);
  };

  return (
    <div className="render-view">
      <div className="render-form panel-block">
        <h2 className="view-title">{pick(lang, "渲染中心", "Render center")}</h2>
        <p className="muted">
          {pick(lang, "任务在本地 Node 进程中执行（Remotion renderStill / renderMedia），提交时冻结 spec 快照；渲染期间可以继续编辑，不影响已提交任务。", "Jobs run in the local Node process (Remotion renderStill / renderMedia) against an immutable spec snapshot. Editing stays available while jobs run.")}
        </p>
        {blocking ? (
          <div className="error-box">
            {pick(lang, "存在未解决的诊断错误（编译 / schema / 素材缺失 / 设计检查），渲染被阻止。请先在诊断或 JSON 中修复。", "Unresolved diagnostic errors (compile / schema / missing assets / design errors) block rendering. Fix them in Diagnostics or JSON first.")}
            {s.missingAssets.length > 0 ? (
              <div>
                {pick(lang, "缺失素材：", "Missing assets: ")}
                {s.missingAssets.map((m) => `${m.assetId} → public/${m.localPath}`).join("，")}
              </div>
            ) : null}
          </div>
        ) : null}
        {!blocking && s.warningCount > 0 ? (
          <label className="warn-box check-line">
            <input type="checkbox" checked={confirmWarnings} onChange={(e) => setConfirmWarnings(e.target.checked)} />
            <span>
              {pick(lang, `当前有 ${s.warningCount} 条设计审查警告。我确认在警告存在的情况下继续渲染。`, `${s.warningCount} design warnings exist. I confirm rendering anyway.`)}
            </span>
          </label>
        ) : null}
        <div className={`preflight-box ${preflight?.ok === false ? "is-bad" : ""}`} data-testid="render-preflight">
          <div className="row gap wrap">
            <strong>{pick(lang, "环境预检", "Environment preflight")}</strong>
            {preflight ? (
              <span className={preflight.status === "READY" ? "ok-chip" : "bad-chip"}>{preflight.status}</span>
            ) : preflightError ? (
              <span className="bad-chip">{pick(lang, "预检失败", "preflight failed")}</span>
            ) : (
              <span className="muted">{pick(lang, "检测中…", "checking…")}</span>
            )}
            <button type="button" className="btn btn-tiny" onClick={refreshPreflight}>
              {pick(lang, "重新检测", "Re-check")}
            </button>
          </div>
          {preflight ? (
            <ul>
              {preflight.checks.map((check) => (
                <li key={check.id} className={check.ok ? "" : "is-bad"}>
                  <span className="mono">{check.id}</span> · {check.state} · {check.detail}
                </li>
              ))}
            </ul>
          ) : preflightError ? (
            <p className="muted">{preflightError}</p>
          ) : null}
          {preflight?.ok === false ? (
            <p className="muted">
              {pick(lang, "环境缺失会阻止真实渲染；这是运行环境问题，不是项目数据错误。设置 STUDIO_BROWSER_EXECUTABLE/安装 ffmpeg 后重试。", "Missing environment blocks real rendering. This is a runtime issue, not project data; set STUDIO_BROWSER_EXECUTABLE or install ffmpeg, then re-check.")}
            </p>
          ) : null}
        </div>

        <div className="segmented" role="group" aria-label={pick(lang, "渲染模式", "Render mode")}>
          <button type="button" className={mode === "video" ? "is-active" : ""} onClick={() => setMode("video")} disabled={!spec}>
            {pick(lang, "视频 MP4 (H.264 / AAC)", "Video MP4 (H.264 / AAC)")}
          </button>
          <button type="button" className={mode === "still" ? "is-active" : ""} onClick={() => setMode("still")} disabled={!spec}>
            {pick(lang, "单帧 PNG (still)", "Still PNG")}
          </button>
        </div>

        {mode === "video" ? (
          <>
            <div className="segmented small" role="group">
              <button type="button" className={rangeMode === "full" ? "is-active" : ""} onClick={() => setRangeMode("full")}>
                {pick(lang, "全片", "Full clip")} ({duration} {pick(lang, "帧", "frames")}{timeline ? ` · ${(duration / timeline.fps).toFixed(2)}s` : ""})
              </button>
              <button type="button" className={rangeMode === "range" ? "is-active" : ""} onClick={() => setRangeMode("range")}>
                {pick(lang, "选区", "Range")} [{from}, {to})
              </button>
            </div>
            <div className="row gap wrap">
              <button type="button" className="btn btn-small" onClick={() => quickRange(6)} title={pick(lang, "从当前播放头渲染 6 秒", "6s from playhead")}>6s {pick(lang, "片段", "clip")}</button>
              <button type="button" className="btn btn-small" onClick={() => quickRange(10)}>10s {pick(lang, "片段", "clip")}</button>
              <button type="button" className="btn btn-small" onClick={() => { setFrom(0); setTo(duration); setRangeMode("full"); }}>{pick(lang, "重置为全片", "Reset to full")}</button>
              <button type="button" className="btn btn-small" onClick={() => { const p = store.state.playhead; setRangeMode("range"); setFrom(p); setTo(Math.min(duration, p + 1)); }}>{pick(lang, "当前帧", "Playhead frame")}</button>
            </div>
            {rangeMode === "range" ? (
              <div className="field-grid">
                <label className="field">
                  <span className="field-label">{pick(lang, "起始帧 (含)", "From (inclusive)")}</span>
                  <input className="input" type="number" min={0} max={Math.max(0, duration - 1)} value={from} onChange={(e) => setFrom(Math.max(0, Math.min(duration - 1, Number(e.target.value) || 0)))} />
                </label>
                <label className="field">
                  <span className="field-label">{pick(lang, "结束帧 (不含)", "To (exclusive)")}</span>
                  <input className="input" type="number" min={1} max={duration} value={to} onChange={(e) => setTo(Math.max(1, Math.min(duration, Number(e.target.value) || 1)))} />
                </label>
              </div>
            ) : null}
            <div className="field-grid">
              <label className="field">
                <span className="field-label">CRF (18–20 {pick(lang, "推荐", "recommended")})</span>
                <input className="input" type="number" min={0} max={51} value={crf} onChange={(e) => setCrf(Math.max(0, Math.min(51, Number(e.target.value) || 19)))} />
              </label>
              <label className="field">
                <span className="field-label">{pick(lang, "并发", "Concurrency")}</span>
                <select className="input select" value={concurrency} onChange={(e) => setConcurrency(Number(e.target.value))}>
                  {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="field-label">{pick(lang, "输出分辨率倍率", "Resolution scale")}</span>
                <select className="input select" value={scale} onChange={(e) => setScale(Number(e.target.value))}>
                  {[0.5, 1, 1.5, 2].map((n) => <option key={n} value={n}>{n}×</option>)}
                </select>
              </label>
            </div>
            <label className="check-line">
              <input type="checkbox" checked={loudnorm} onChange={(e) => setLoudnorm(e.target.checked)} />
              <span>{pick(lang, "响度归一化到 -15 LUFS / -1.5 dBTP（ebur128 + 限幅，最多 3 轮）", "Normalize loudness to -15 LUFS / -1.5 dBTP (ebur128 + limiter, up to 3 passes)")}</span>
            </label>
          </>
        ) : (
          <div className="field-grid">
            <label className="field">
              <span className="field-label">{pick(lang, "帧号", "Frame")}</span>
              <input className="input" type="number" min={0} max={Math.max(0, duration - 1)} value={frame} onChange={(e) => setFrame(Math.max(0, Math.min(Math.max(0, duration - 1), Number(e.target.value) || 0)))} />
            </label>
            <div className="field">
              <span className="field-label">{pick(lang, "快捷", "Quick")}</span>
              <div className="row gap">
                <button type="button" className="btn btn-small" onClick={() => setFrame(store.state.playhead)}>{pick(lang, "用播放头帧", "Use playhead")}</button>
                <button type="button" className="btn btn-small" onClick={() => setFrame(s.selection.sceneId ? (timeline?.scenes.find((sc) => sc.id === s.selection.sceneId)?.range.start ?? 0) : 0)}>{pick(lang, "场景首帧", "Scene start")}</button>
              </div>
            </div>
          </div>
        )}

        <div className="panel-block" data-testid="preview-export" style={{ border: "1px solid var(--border, #333)", borderRadius: 8, padding: 10, marginTop: 10 }}>
          <div className="row between">
            <strong>{pick(lang, "一键预览导出（独立预览工程，不修改原项目）", "One-click preview export (standalone preview project, original untouched)")}</strong>
          </div>
          <div className="field-grid">
            <label className="field">
              <span className="field-label">{pick(lang, "预览时长 (秒)", "Preview duration (s)")}</span>
              <input className="input" data-testid="preview-seconds" type="number" min={0.5} max={Math.max(0.5, duration / (timeline?.fps ?? 30))} step={0.5} value={previewSeconds} onChange={(e) => setPreviewSeconds(Math.max(0.5, Number(e.target.value) || 1))} />
            </label>
            <label className="field">
              <span className="field-label">{pick(lang, "宽度", "Width")}</span>
              <input className="input" data-testid="preview-width" type="number" min={320} max={3840} step={2} value={previewWidth} onChange={(e) => setPreviewWidth(Math.max(320, Math.min(3840, Math.round(Number(e.target.value) || 1080))))} />
            </label>
            <label className="field">
              <span className="field-label">{pick(lang, "高度", "Height")}</span>
              <input className="input" data-testid="preview-height" type="number" min={320} max={3840} step={2} value={previewHeight} onChange={(e) => setPreviewHeight(Math.max(320, Math.min(3840, Math.round(Number(e.target.value) || 1920))))} />
            </label>
          </div>
          <div className="row gap wrap">
            <label className="check-line">
              <input type="checkbox" data-testid="preview-mute" checked={previewMute} onChange={(e) => setPreviewMute(e.target.checked)} />
              <span>{pick(lang, "静音（移除旁白/音乐/音效）", "Mute (remove voice/music/SFX)")}</span>
            </label>
            <label className="check-line">
              <input type="checkbox" data-testid="preview-hide-captions" checked={previewHideCaptions} onChange={(e) => setPreviewHideCaptions(e.target.checked)} />
              <span>{pick(lang, "去字幕", "Hide captions")}</span>
            </label>
            <button
              type="button"
              className="btn btn-small btn-primary"
              data-testid="preview-export-submit"
              disabled={previewBusy || !spec || !timeline}
              onClick={async () => {
                if (!spec || !timeline) return;
                setPreviewBusy(true);
                try {
                  await store.submitPreview({
                    durationFrames: Math.max(1, Math.min(timeline.durationInFrames, Math.round(previewSeconds * timeline.fps))),
                    width: previewWidth,
                    height: previewHeight,
                    mute: previewMute,
                    hideCaptions: previewHideCaptions,
                  });
                } finally {
                  setPreviewBusy(false);
                }
              }}
            >
              ⚡ {pick(lang, "导出预览", "Export preview")}
            </button>
          </div>
          <span className="hint-text">{pick(lang, "独立工程写入 studio/exports/previews/，输出默认写入 out/previews/；原项目与历史不变。", "Standalone project is written under studio/exports/previews/, output under out/previews/; the original project stays untouched.")}</span>
        </div>

        <div className="field">
          <span className="field-label">{pick(lang, "输出路径（相对项目根，仅允许 out/ 或 studio/exports/）", "Output path (relative, out/ or studio/exports/ only)")}</span>
          <div className="row gap">
            <input className="input mono" value={outputPath} onChange={(e) => setOutputPath(e.target.value)} data-testid="render-output" />
            <button
              type="button"
              className="btn btn-small"
              onClick={() => setOutputPath(`out/studio-${spec?.id ?? "render"}-${uniqueStamp()}.${mode === "still" ? "png" : "mp4"}`)}
              title={pick(lang, "生成不覆盖旧文件的文件名", "Unique filename")}
            >
              {pick(lang, "唯一文件名", "Unique name")}
            </button>
          </div>
        </div>

        <div className="row gap wrap">
          <button type="button" className="btn btn-primary btn-big" disabled={!canSubmit} onClick={() => void submit()} data-testid="submit-render">
            ▶ {mode === "still" ? pick(lang, "渲染单帧", "Render still") : pick(lang, "开始渲染", "Start render")}
          </button>
          <span className="muted">
            {pick(lang, "同名输出会被覆盖；历史记录保留在 studio/renders/。", "Same-name outputs are overwritten; history is kept in studio/renders/.")}
          </span>
        </div>
      </div>

      <div className="render-jobs panel-block">
        <div className="row between">
          <h2 className="view-title">{pick(lang, "任务队列与历史", "Queue & history")}</h2>
          <div className="row gap">
            <button
              type="button"
              className="btn btn-small"
              onClick={() => void store.reclaimRenderCache(true)}
              title={pick(lang, "清理已完成/失败任务记录并回收未引用快照与缩略图缓存", "Clear finished jobs and reclaim unreferenced snapshots & thumbnail cache")}
            >
              {pick(lang, "清理历史与缓存", "Clear history & cache")}
            </button>
            <button type="button" className="btn btn-small" onClick={() => void store.refreshJobs()}>⟳ {pick(lang, "刷新", "Refresh")}</button>
          </div>
        </div>
        {s.jobs.length === 0 ? <div className="empty">{pick(lang, "还没有渲染任务。", "No render jobs yet.")}</div> : null}
        <div className="job-list">
          {s.jobs.map((job) => (
            <JobCard key={job.id} job={job} lang={lang} />
          ))}
        </div>
      </div>
    </div>
  );
}

function statusText(job: RenderJob, lang: "zh" | "en"): string {
  switch (job.status) {
    case "queued":
      return pick(lang, "排队中", "Queued");
    case "running":
      return pick(lang, "渲染中", "Running");
    case "done":
      return pick(lang, "完成", "Done");
    case "failed":
      return pick(lang, "失败", "Failed");
    case "cancelled":
      return pick(lang, "已取消", "Cancelled");
  }
}

function stageText(stage: string, lang: "zh" | "en"): string {
  const map: Record<string, [string, string]> = {
    queued: ["排队", "queued"],
    compiling: ["编译 spec", "compiling spec"],
    bundling: ["打包 Remotion bundle", "bundling Remotion"],
    rendering: ["渲染", "rendering"],
    loudness: ["响度归一化", "loudness"],
    probing: ["ffprobe 校验", "probing"],
    done: ["完成", "done"],
    failed: ["失败", "failed"],
    cancelled: ["取消", "cancelled"],
  };
  const entry = map[stage] ?? [stage, stage];
  return pick(lang, entry[0], entry[1]);
}

function JobCard({ job, lang }: { job: RenderJob; lang: "zh" | "en" }) {
  const store = useStudioStore();
  const active = job.status === "running" || job.status === "queued";
  const m = job.metadata;
  const percent = Math.round((job.status === "done" ? 1 : job.progress) * 100);
  const [report, setReport] = useState<import("../types").VideoVerificationReport | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  return (
    <article className={`job-card status-${job.status}`} data-job-id={job.id} data-job-status={job.status}>
      <header className="job-head">
        <span className={`job-status status-${job.status}`}>{statusText(job, lang)}</span>
        <strong className="mono">{job.id}</strong>
        <span className="muted">{job.specId}</span>
        <span className="type-chip">{job.request.mode === "still" ? `still f${job.request.frame ?? 0}` : `video ${job.request.from ?? 0}–${(job.request.to ?? 0) - 1}`}</span>
        <span className="muted push-right">{new Date(job.createdAt).toLocaleTimeString()}</span>
      </header>
      <div className="job-progress-row">
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <div className={`progress-fill ${job.status === "failed" ? "is-error" : job.status === "cancelled" ? "is-muted" : ""}`} style={{ width: `${percent}%` }} />
        </div>
        <span className="mono">{percent}%</span>
        <span className="muted">{stageText(job.stage, lang)}</span>
      </div>
      {job.error ? <pre className="error-box job-error">{job.error}</pre> : null}
      <div className="job-meta">
        <span className="mono muted">→ {job.request.outputPath}</span>
        {m ? (
          <span className="job-facts">
            {m.kind === "still"
              ? `${m.width ?? "?"}×${m.height ?? "?"} · ${formatBytes(m.bytes)}`
              : `${m.width ?? "?"}×${m.height ?? "?"} · ${m.fps ? m.fps.toFixed(2) : "?"}fps · ${m.nbFrames ?? "?"} 帧 · ${m.durationSec ? m.durationSec.toFixed(2) : "?"}s · ${m.videoCodec ?? "?"}${m.audioCodec ? ` + ${m.audioCodec} (${m.sampleRate ?? "?"} Hz)` : " · 静音"} · ${formatBytes(m.bytes)}`}
            {m.loudness ? ` · ${m.loudness.integrated.toFixed(1)} LUFS / ${m.loudness.truePeak.toFixed(1)} dBTP` : ""}
          </span>
        ) : null}
      </div>
      {job.status === "done" && job.request.mode === "still" && job.outputExists !== false ? (
        <div className="job-preview">
          <img src={mediaUrl(job.request.outputPath)} alt={job.request.outputPath} />
        </div>
      ) : null}
      {job.status === "done" && job.request.mode === "video" && job.outputExists !== false ? (
        <div className="job-preview">
          <video controls preload="metadata" src={mediaUrl(job.request.outputPath)} />
        </div>
      ) : null}
      <div className="row gap wrap">
        {active ? (
          <button type="button" className="btn btn-small btn-danger" onClick={() => void store.cancelJob(job.id)}>
            {pick(lang, "取消", "Cancel")}
          </button>
        ) : null}
        {job.status !== "running" && job.status !== "queued" ? (
          <button type="button" className="btn btn-small" onClick={() => void store.retryJob(job.id)}>
            ↻ {pick(lang, "重试 / 再渲染", "Retry")}
          </button>
        ) : null}
        {job.status === "done" ? (
          <a className="btn btn-small" href={mediaUrl(job.request.outputPath)} target="_blank" rel="noreferrer">
            {pick(lang, "打开输出", "Open output")}
          </a>
        ) : null}
        {job.status === "done" && job.request.mode === "video" ? (
          <button
            type="button"
            className="btn btn-small"
            data-testid="job-verify"
            disabled={reportBusy}
            onClick={async () => {
              setReportBusy(true);
              setReportError(null);
              try {
                const res = await api.verifyJob(job.id);
                setReport(res.report);
              } catch (error) {
                setReportError(error instanceof Error ? error.message : String(error));
              } finally {
                setReportBusy(false);
              }
            }}
          >
            {reportBusy ? pick(lang, "验证中…", "Verifying…") : pick(lang, "生成验证报告", "Verify output")}
          </button>
        ) : null}
        {report ? (
          <details open data-testid="job-verify-report" style={{ width: "100%" }}>
            <summary>
              {report.ok ? "✅" : "❌"} {pick(lang, "成片验证报告", "Verification report")} · {report.checks.filter((c) => c.ok).length}/{report.checks.length} · SHA256 {report.sha256.slice(0, 12)}…
            </summary>
            <ul>
              {report.checks.map((check) => (
                <li key={check.id} className={check.ok ? "" : "is-bad"}><span className="mono">{check.id}</span> · {check.ok ? "PASS" : "FAIL"} · {check.detail}</li>
              ))}
            </ul>
            <pre className="code-block scroll" style={{ maxHeight: 180 }}>{JSON.stringify({ loudness: report.loudness, sync: report.sync, timeline: report.timeline }, null, 2)}</pre>
            <a
              className="btn btn-tiny"
              href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(report, null, 2))}`}
              download={`${job.id}-verify.json`}
            >
              {pick(lang, "下载报告 JSON", "Download report JSON")}
            </a>
          </details>
        ) : null}
        {reportError ? <div className="error-box">{reportError}</div> : null}
        <details className="job-logs">
          <summary>{pick(lang, "日志", "Logs")} ({job.logs.length})</summary>
          <pre className="code-block scroll">{job.logs.join("\n")}</pre>
        </details>
      </div>
    </article>
  );
}
