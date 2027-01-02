export type PmBridgeState = "disabled" | "connecting" | "connected" | "reconnecting" | "error";

export interface PmBridgeStatus {
  state: PmBridgeState;
  sessionId?: string | null;
  nodeId?: string | null;
  pack?: unknown;
  actions?: string[];
  message?: string;
  error?: string;
}

let status: PmBridgeStatus = { state: "disabled", message: "PM Bridge 未启动" };
const listeners = new Set<() => void>();

export function getBridgeStatus(): PmBridgeStatus {
  return status;
}

export function subscribeBridgeStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function updateBridgeStatus(patch: Partial<PmBridgeStatus>): void {
  status = { ...status, ...patch };
  for (const listener of listeners) listener();
}
