import { pick } from "../i18n";
import { useStudioSelector, useStudioStore } from "../useStudio";

export function Toasts() {
  const store = useStudioStore();
  const toasts = useStudioSelector((state) => state.toasts);
  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}>
          <span className="toast-icon" aria-hidden="true">
            {toast.kind === "ok" ? "✓" : toast.kind === "warn" ? "!" : toast.kind === "error" ? "✕" : "i"}
          </span>
          <span className="toast-msg">{toast.message}</span>
          <button type="button" className="mini-btn" onClick={() => store.dismissToast(toast.id)} aria-label="Dismiss">
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}

export function RecoveryBanner({ onAccept, onDismiss }: { onAccept: () => void; onDismiss: () => void }) {
  const lang = useStudioSelector((state) => state.lang);
  const recovery = useStudioSelector((state) => state.pendingRecovery);
  if (!recovery) return null;
  return (
    <div className="recovery-banner" role="alert">
      <span>
        {pick(lang, `发现未保存的恢复草稿（${new Date(recovery.savedAt).toLocaleString()}，${recovery.path}）。`, `Unsaved crash-recovery draft found (${recovery.path}).`)}
      </span>
      <button type="button" className="btn btn-small btn-primary" onClick={onAccept}>
        {pick(lang, "恢复草稿", "Restore draft")}
      </button>
      <button type="button" className="btn btn-small" onClick={onDismiss}>
        {pick(lang, "忽略（保留磁盘版本）", "Ignore (keep disk)")}
      </button>
    </div>
  );
}
