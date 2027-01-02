import type { EditorCommand } from "../../studio/src/commands";
import { evaluateCommandRisk } from "./commands";

export type PermissionTier = "L0" | "L1" | "L2";

export interface PermissionDecision {
  tier: PermissionTier;
  requiresApproval: boolean;
  reasons: string[];
  commandRisks: Array<{ index: number; type: string; tier: PermissionTier; reasons: string[] }>;
}

export interface PolicyContext {
  matter: string;
  declaredTier: PermissionTier;
  sessionScopes?: string[];
  sessionApprovedActions?: string[];
  projectUid?: string;
}

const SESSION_SCOPE_TTL_MS = 60 * 60 * 1000;

export interface SessionGrant {
  action: string;
  projectUid?: string;
  matter?: string;
  scope: "action" | "project" | "matter";
  createdAtMs: number;
  /** Optional binding to the normalized argument hash; when present only identical requests reuse it. */
  argsHash?: string;
}

export function commandTier(command: EditorCommand): PermissionTier {
  return evaluateCommandRisk(command);
}

export function evaluateCommandsPolicy(commands: EditorCommand[], context: PolicyContext, matterTier: PermissionTier): PermissionDecision {
  const commandRisks = commands.map((command, index) => ({
    index,
    type: command.type,
    tier: commandTier(command),
    reasons: tierReasons(command),
  }));
  const maxCommandTier = commandRisks.reduce<PermissionTier>((max, item) => higherTier(max, item.tier), "L0");
  const tier = higherTier(context.declaredTier, maxCommandTier);
  const reasons: string[] = [];
  if (tier === "L2") reasons.push("L2 high-risk command or operational scope");
  else if (tier === "L1") reasons.push("L1 mutating operation");
  else reasons.push("L0 read-only operation");
  if (matterTier === "L2" && tier !== "L2") {
    return { tier: "L2", requiresApproval: true, reasons: ["matter declared L2"], commandRisks };
  }
  if (tier === "L1" && maxCommandTier === "L2") {
    return { tier: "L2", requiresApproval: true, reasons: ["command risk escalated to L2"], commandRisks };
  }
  return { tier, requiresApproval: tier !== "L0", reasons, commandRisks };
}

export function higherTier(a: PermissionTier, b: PermissionTier): PermissionTier {
  const rank: Record<PermissionTier, number> = { L0: 0, L1: 1, L2: 2 };
  return rank[a] >= rank[b] ? a : b;
}

export function tierReasons(command: EditorCommand): string[] {
  if (command.type === "batch") {
    const risks = command.commands.map((item) => `${item.type}:${commandTier(item)}`);
    return [`batch max risk`, ...risks.slice(0, 8)];
  }
  if (command.type === "updateScene") {
    const keys = Object.keys(command.patch);
    return keys.length ? [`patch fields: ${keys.join(",")}`] : [];
  }
  if (command.type === "updateElement" || command.type === "updateAction" || command.type === "updateSvgTrack" || command.type === "updateSvgNode") {
    return [`patch fields: ${Object.keys(command.patch ?? {}).join(",")}`];
  }
  if (command.type.startsWith("delete") || command.type === "replaceSvgSource" || command.type === "removeBinding" || command.type === "retimeSegment") {
    return ["destructive or structural rewrite"];
  }
  return [];
}

export function policyForMatter(matter: string, declaredTier: PermissionTier, extra: { mutating?: boolean } = {}): PermissionDecision {
  const mutating = extra.mutating ?? declaredTier !== "L0";
  return {
    tier: declaredTier,
    requiresApproval: declaredTier !== "L0" || mutating,
    reasons: [declaredTier === "L0" ? "read-only matter" : declaredTier === "L1" ? "write/render matter" : "high-risk matter"],
    commandRisks: [],
  };
}

export function isSessionGrantValid(grant: SessionGrant, nowMs: number, maximumMs = SESSION_SCOPE_TTL_MS): boolean {
  return nowMs - grant.createdAtMs <= maximumMs;
}

export function mayUseSessionGrant(
  matter: string,
  tier: PermissionTier,
  action: string,
  projectUid: string | undefined,
  grants: SessionGrant[],
  nowMs: number,
  argsHash?: string,
): boolean {
  if (tier === "L2") return false;
  if (tier === "L0") return true;
  return grants.some((grant) => {
    if (!isSessionGrantValid(grant, nowMs)) return false;
    if (grant.scope === "action" && grant.action !== action) return false;
    if (grant.scope === "matter" && grant.matter !== matter) return false;
    if (grant.projectUid !== undefined && grant.projectUid !== projectUid) return false;
    if (grant.argsHash !== undefined && argsHash !== undefined && grant.argsHash !== argsHash) return false;
    return true;
  });
}

export function approvalBindings(input: {
  sessionId?: string;
  matter: string;
  action: string;
  projectUid?: string;
  revision?: number;
  resources: string[];
  argsHash: string;
  planId?: string;
  tier: PermissionTier;
  expiresAtMs: number;
}): Record<string, unknown> {
  return {
    sessionId: input.sessionId,
    matter: input.matter,
    action: input.action,
    project: input.projectUid ? `pm://techshort/projects/${input.projectUid}` : null,
    revision: input.revision ?? null,
    resources: input.resources,
    argsHash: input.argsHash,
    planId: input.planId ?? null,
    tier: input.tier,
    expiresAtMs: input.expiresAtMs,
  };
}

export function approvalStillValid(
  approved: Record<string, unknown>,
  current: Record<string, unknown>,
): { ok: true } | { ok: false; reason: string } {
  for (const key of ["sessionId", "matter", "action", "project", "revision", "argsHash", "planId", "tier"]) {
    if (key === "revision" || key === "project" || key === "planId") {
      if ((approved[key] ?? null) !== (current[key] ?? null)) return { ok: false, reason: `approval binding changed: ${key}` };
      continue;
    }
    if (approved[key] !== current[key]) return { ok: false, reason: `approval binding changed: ${key}` };
  }
  const approvedResources = Array.isArray(approved.resources) ? approved.resources : [];
  const currentResources = Array.isArray(current.resources) ? current.resources : [];
  if (JSON.stringify(approvedResources) !== JSON.stringify(currentResources)) return { ok: false, reason: "approval resources changed" };
  return { ok: true };
}
