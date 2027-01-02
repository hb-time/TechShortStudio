export interface ApprovalPresentation {
  id: string;
  matter: string;
  action: string;
  tier: "L0" | "L1" | "L2";
  title: string;
  description: string;
  source: string;
  resources: string[];
  argumentSummary: string;
  argsHash: string;
  revision: number;
  project: string;
  outputPath: string;
  undoability: string;
  risk: string;
  canRememberSession: boolean;
  expiresAtMs: number;
  changes?: unknown;
  bindings?: Record<string, unknown>;
}

export interface ApprovalDecision {
  allowed: boolean;
  remember?: boolean;
  reason?: string;
}

interface PendingApproval {
  request: ApprovalPresentation;
  resolve: (decision: ApprovalDecision) => void;
}

interface ApprovalState {
  pending: ApprovalPresentation | null;
}

let state: ApprovalState = { pending: null };
const listeners = new Set<() => void>();
const queue: PendingApproval[] = [];

function emit(): void {
  for (const listener of listeners) listener();
}

function publishNext(): void {
  const next = queue[0]?.request ?? null;
  if (state.pending === next) return;
  state = { pending: next };
  emit();
}

export function subscribeApproval(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getApprovalState(): ApprovalState {
  return state;
}

export function requestUiApproval(request: ApprovalPresentation): Promise<ApprovalDecision> {
  return new Promise<ApprovalDecision>((resolve) => {
    queue.push({ request, resolve });
    publishNext();
  });
}

export function resolveUiApproval(id: string, decision: ApprovalDecision): void {
  const index = queue.findIndex((entry) => entry.request.id === id);
  if (index < 0) return;
  const [entry] = queue.splice(index, 1);
  if (state.pending?.id === id) {
    state = { pending: null };
    emit();
  }
  entry?.resolve(decision);
  publishNext();
}

/**
 * Cancel all pending (and queued) approvals with a denial. Called when the PM
 * Node Web Bridge disconnects/reconnects so a stale modal can never commit an
 * orphaned mutation after the requesting node session is gone.
 */
export function cancelAllApprovals(reason = "bridge_disconnected"): void {
  const pending = queue.splice(0, queue.length);
  const hadPending = state.pending !== null;
  state = { pending: null };
  if (hadPending) emit();
  for (const entry of pending) entry.resolve({ allowed: false, reason });
}
