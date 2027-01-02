import { useEffect, useState, useSyncExternalStore } from "react";
import { pick } from "../i18n";
import { useStudioStore } from "../useStudio";
import { getApprovalState, resolveUiApproval, subscribeApproval, type ApprovalPresentation } from "./approval";
import { getBridgeStatus, subscribeBridgeStatus } from "./bridgeStatus";
import { getPmService } from "./instance";

function useBridgeStatus() {
  return useSyncExternalStore(subscribeBridgeStatus, getBridgeStatus, getBridgeStatus);
}

function useApprovalState() {
  return useSyncExternalStore(subscribeApproval, getApprovalState, getApprovalState);
}

export function PmBridgeBadge() {
  const store = useStudioStore();
  const status = useBridgeStatus();
  const lang = store.state.lang;
  const [tracking, setTracking] = useState(true);
  const service = getPmService();
  const tone =
    status.state === "connected"
      ? "is-ok"
      : status.state === "connecting" || status.state === "reconnecting"
        ? "is-warn"
        : status.state === "error"
          ? "is-error"
          : "is-off";
  const label =
    status.state === "connected"
      ? pick(lang, "PM 已连接", "PM connected")
      : status.state === "connecting"
        ? pick(lang, "PM 连接中", "PM connecting")
        : status.state === "reconnecting"
          ? pick(lang, "PM 重连中", "PM reconnecting")
          : status.state === "error"
            ? pick(lang, "PM 错误", "PM error")
            : pick(lang, "PM 未连接", "PM offline");
  return (
    <div className="pm-bridge-badge" data-testid="pm-bridge-badge" data-bridge-state={status.state} title={status.error ?? status.message ?? label} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <span className={`pm-bridge-dot ${tone}`} aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: tone === "is-ok" ? "#22c55e" : tone === "is-warn" ? "#f59e0b" : tone === "is-error" ? "#ef4444" : "#64748b" }} />
      <span className="pm-bridge-label" style={{ fontSize: 11, whiteSpace: "nowrap" }}>{label}</span>
      {status.state === "connected" && service ? (
        <>
          <button
            type="button"
            className="btn btn-tiny"
            data-testid="pm-toggle-tracking"
            title={pick(lang, "暂停/恢复 AI 注意力跟随", "Pause/resume AI attention tracking")}
            onClick={() => {
              const next = !tracking;
              setTracking(next);
              if (next) service.resumeAiTracking();
              else service.pauseAiTracking();
            }}
          >
            {tracking ? pick(lang, "AI跟随", "AI follow") : pick(lang, "已暂停", "Paused")}
          </button>
          <button type="button" className="btn btn-tiny" data-testid="pm-clear-attention" title={pick(lang, "清除 AI 标注", "Clear AI annotations")} onClick={() => service.clearAttention()}>
            {pick(lang, "清除标注", "Clear")}
          </button>
        </>
      ) : null}
    </div>
  );
}

function DiffSummary({ changes, lang }: { changes: unknown; lang: "zh" | "en" }) {
  if (!changes || typeof changes !== "object") return null;
  const value = changes as { changes?: Array<{ resource: string; kind: string; fields: string[] }>; counts?: { added: number; removed: number; modified: number }; durationChanges?: Array<{ sceneId: string; beforeFrames: number; afterFrames: number }> };
  const items = Array.isArray(value.changes) ? value.changes.slice(0, 12) : [];
  return (
    <div className="pm-approval-diff" data-testid="pm-approval-diff" style={{ marginTop: 8, border: "1px solid var(--border, #334155)", borderRadius: 6, padding: 8, maxHeight: 190, overflow: "auto" }}>
      <div data-testid="pm-approval-counts" style={{ fontWeight: 600, marginBottom: 4 }}>
        {pick(lang, "变更预览", "Change preview")} · +{value.counts?.added ?? 0} / -{value.counts?.removed ?? 0} / ~{value.counts?.modified ?? 0}
      </div>
      {Array.isArray(value.durationChanges) && value.durationChanges.length > 0 ? (
        <div className="mono" style={{ fontSize: 11, marginBottom: 4 }}>
          {value.durationChanges.map((item) => `${item.sceneId}: ${item.beforeFrames}f → ${item.afterFrames}f`).join(" · ")}
        </div>
      ) : null}
      {items.length === 0 ? <div className="muted" style={{ fontSize: 12 }}>无结构变化明细</div> : null}
      {items.map((item, index) => (
        <div key={`${item.resource}-${index}`} className="mono" style={{ fontSize: 11, lineHeight: 1.5, wordBreak: "break-all" }}>
          <span style={{ fontWeight: 700 }}>{item.kind}</span> {item.resource}
          {item.fields?.length ? ` · ${item.fields.slice(0, 8).join(", ")}` : ""}
        </div>
      ))}
    </div>
  );
}

function ApprovalModal({ request }: { request: ApprovalPresentation }) {
  const store = useStudioStore();
  const lang = store.state.lang;
  const [remember, setRemember] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (Date.now() > request.expiresAtMs) resolveUiApproval(request.id, { allowed: false });
    }, 500);
    return () => window.clearInterval(timer);
  }, [request.id, request.expiresAtMs]);
  const tierColor = request.tier === "L2" ? "#ef4444" : "#38bdf8";
  return (
    <div
      className="pm-approval-backdrop"
      data-testid="pm-approval-modal"
      data-approval-tier={request.tier}
      role="dialog"
      aria-modal="true"
      aria-label={request.title}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 2147483100,
        background: "rgba(2, 6, 23, 0.62)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
    >
      <div
        className="pm-approval-card"
        style={{
          width: "min(620px, 94vw)",
          maxHeight: "88vh",
          overflow: "auto",
          background: "var(--panel, #0f172a)",
          color: "var(--text, #e2e8f0)",
          border: `1px solid ${tierColor}`,
          borderRadius: 12,
          padding: 18,
          boxShadow: "0 24px 80px rgba(0,0,0,.55)",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <span style={{ background: tierColor, color: "#0f172a", borderRadius: 5, padding: "2px 7px", fontWeight: 800, fontSize: 12 }}>{request.tier}</span>
          <strong style={{ fontSize: 16 }} data-testid="pm-approval-title">{request.title}</strong>
          <span className="mono muted" style={{ marginLeft: "auto", fontSize: 11 }}>{request.matter}</span>
        </div>
        <p style={{ margin: "0 0 8px", fontSize: 13, opacity: 0.9 }}>{request.description}</p>
        <div className="mono" style={{ fontSize: 12, lineHeight: 1.55, background: "rgba(15,23,42,.55)", border: "1px solid rgba(148,163,184,.25)", borderRadius: 8, padding: 10 }}>
          <div data-testid="pm-approval-source">{pick(lang, "请求来源", "Request source")}: {request.source}</div>
          <div data-testid="pm-approval-matter">{pick(lang, "Matter", "Matter")}: {request.matter} · {request.action}</div>
          <div data-testid="pm-approval-resources">{pick(lang, "目标资源", "Target resources")}: {request.resources.length ? request.resources.join(", ") : request.project}</div>
          <div data-testid="pm-approval-project">{pick(lang, "工程 / Revision", "Project / Revision")}: {request.project} · r{request.revision}</div>
          <div data-testid="pm-approval-output">{pick(lang, "输出路径", "Output path")}: {request.outputPath}</div>
          <div>{pick(lang, "参数摘要", "Arguments")}: {request.argumentSummary}</div>
          <div data-testid="pm-approval-undoability">{pick(lang, "可撤销性", "Undoable")}: {request.undoability}</div>
        </div>
        <DiffSummary changes={request.changes} lang={lang} />
        <div data-testid="pm-approval-risk" style={{ marginTop: 10, color: request.tier === "L2" ? "#fca5a5" : "var(--muted, #94a3b8)", fontSize: 12 }}>
          {request.risk}
        </div>
        {request.canRememberSession ? (
          <label style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 10, fontSize: 12 }}>
            <input type="checkbox" data-testid="pm-approval-remember" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
            {pick(lang, "本会话记住该 L1 action（相同工程与参数；可随时在状态中查看）", "Remember this L1 action for this session (same project & arguments)")}
          </label>
        ) : null}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
          <button type="button" className="btn" data-testid="pm-approval-deny" onClick={() => resolveUiApproval(request.id, { allowed: false })}>
            {pick(lang, "拒绝", "Deny")}
          </button>
          <button type="button" className="btn btn-primary" data-testid="pm-approval-allow" onClick={() => resolveUiApproval(request.id, { allowed: true, remember: request.canRememberSession && remember })}>
            {pick(lang, "允许执行", "Allow")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PmBridgeLayer() {
  const approval = useApprovalState();
  return approval.pending ? <ApprovalModal key={approval.pending.id} request={approval.pending} /> : null;
}
