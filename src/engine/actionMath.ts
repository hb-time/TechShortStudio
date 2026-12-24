import type { Action } from "../schema";
import type { Rect } from "../schema/common";
import type { CompiledAction } from "../compiler/timeline";
import { ease } from "./easing";
import { easeBezier } from "../compiler/bezier";

export type ActionOf<K extends Action["kind"]> = Extract<Action, { kind: K }>;

export interface ActionEntry<K extends Action["kind"]> {
  entry: CompiledAction;
  action: ActionOf<K>;
}

/** All compiled actions of a kind targeting one element, in timeline order. */
export function actionsOfKind<K extends Action["kind"]>(
  actions: CompiledAction[],
  targetId: string,
  kind: K,
): ActionEntry<K>[] {
  const result: ActionEntry<K>[] = [];
  for (const entry of actions) {
    if (entry.action.kind !== kind) continue;
    if (!("targetId" in entry.action) || entry.action.targetId !== targetId) continue;
    result.push({ entry, action: entry.action as ActionOf<K> });
  }
  return result.sort((a, b) => a.entry.globalStart - b.entry.globalStart);
}

export function actionProgress(entry: CompiledAction, frame: number): number {
  const { globalStart, globalEnd, action } = entry;
  // Zero-duration actions apply exactly at their start frame.
  if (globalEnd <= globalStart) return frame >= globalStart ? 1 : 0;
  if (frame <= globalStart) return 0;
  if (frame >= globalEnd) return 1;
  const progress = (frame - globalStart) / (globalEnd - globalStart);
  return action.easingBezier ? easeBezier(progress, action.easingBezier) : ease(action.easing, progress);
}

export interface ElementMotion {
  rect: Rect;
  presence: number;
  status: string;
  statusChangedAt: number | null;
}

function initialStateOf(element: {
  type: string;
  badge?: string;
  initialState?: string;
}): string {
  if (element.type === "ui" && element.initialState) return element.initialState;
  if (element.type === "node" && element.badge) return element.badge;
  return "idle";
}

/**
 * Position, presence and discrete status of an element at a frame.
 * Folds actions in timeline order, so it is deterministic and testable.
 */
export function elementMotion(
  element: {
    id: string;
    rect: Rect;
    type: string;
    badge?: string;
    initialState?: string;
  },
  actions: CompiledAction[],
  frame: number,
): ElementMotion {
  const own = actions
    .filter(
      (entry) =>
        "targetId" in entry.action && entry.action.targetId === element.id,
    )
    .sort((a, b) => a.globalStart - b.globalStart);

  let rect: Rect = { ...element.rect };
  let presence = 1;
  let status = initialStateOf(element);
  let statusChangedAt: number | null = null;
  let lastPresenceEntry: CompiledAction | null = null;

  for (const entry of own) {
    const action = entry.action;
    if (entry.globalStart > frame) break;
    switch (action.kind) {
      case "move": {
        const from = rect;
        const to = { ...rect, x: action.payload.to.x, y: action.payload.to.y };
        const t = actionProgress(entry, frame);
        rect = {
          ...rect,
          x: from.x + (to.x - from.x) * t,
          y: from.y + (to.y - from.y) * t,
        };
        break;
      }
      case "enter":
      case "exit":
        lastPresenceEntry = entry;
        break;
      case "state":
        status = action.payload.to;
        statusChangedAt = entry.globalStart;
        break;
      default:
        break;
    }
  }

  if (lastPresenceEntry) {
    const kind = lastPresenceEntry.action.kind;
    const t = actionProgress(lastPresenceEntry, frame);
    presence = kind === "enter" ? t : 1 - t;
  }

  return { rect, presence, status, statusChangedAt };
}

export function lastActionBefore<K extends Action["kind"]>(
  actions: CompiledAction[],
  targetId: string,
  kind: K,
  frame: number,
): ActionEntry<K> | null {
  const list = actionsOfKind(actions, targetId, kind).filter(
    (item) => item.entry.globalStart <= frame,
  );
  return list.length > 0 ? (list[list.length - 1] as ActionEntry<K>) : null;
}

/** Text typed into a UI input row at a frame (later type actions replace earlier text). */
export function typedTextAt(
  actions: CompiledAction[],
  targetId: string,
  rowIndex: number,
  frame: number,
): string {
  const typing = actionsOfKind(actions, targetId, "type").filter(
    (item) => item.action.payload.rowIndex === rowIndex,
  );
  let text = "";
  for (const item of typing) {
    if (frame < item.entry.globalStart) break;
    const progress = actionProgress(item.entry, frame);
    if (progress >= 1) {
      text = item.action.payload.text;
    } else {
      const chars = Math.floor(progress * item.action.payload.text.length);
      text = item.action.payload.text.slice(0, chars);
      break;
    }
  }
  return text;
}

/** Scroll offset at a frame, using the latest scroll action and its progress. */
export function scrollOffsetAt(actions: CompiledAction[], targetId: string, frame: number): number {
  const entry = lastActionBefore(actions, targetId, "scroll", frame);
  if (!entry) return 0;
  return entry.action.payload.offset * actionProgress(entry.entry, frame);
}

export function lastClickAt(
  actions: CompiledAction[],
  targetId: string,
  frame: number,
): ActionEntry<"click"> | null {
  return lastActionBefore(actions, targetId, "click", frame);
}

/** Cursor position: animates to the next typed/clicked row. */
export function cursorAt(
  actions: CompiledAction[],
  targetId: string,
  rowY: (rowIndex: number) => number,
  frame: number,
  targetX: number,
  idle: { x: number; y: number },
): { x: number; y: number; progress: number } {
  const interactions = [
    ...actionsOfKind(actions, targetId, "click"),
    ...actionsOfKind(actions, targetId, "type"),
  ].sort((a, b) => a.entry.globalStart - b.entry.globalStart);
  let cursor = idle;
  let progress = 1;
  for (const interaction of interactions) {
    if (frame < interaction.entry.globalStart) break;
    const target = { x: targetX, y: rowY(interaction.action.payload.rowIndex) };
    const p = actionProgress(interaction.entry, frame);
    cursor = {
      x: cursor.x + (target.x - cursor.x) * p,
      y: cursor.y + (target.y - cursor.y) * p,
    };
    progress = p;
    if (p >= 1) cursor = target;
  }
  return { ...cursor, progress };
}

export function statusTone(status: string): "neutral" | "accent" | "success" | "error" | "warning" | "muted" {
  const value = status.toLowerCase();
  if (/(404|error|fail|失败|错误|未匹配)/.test(value)) return "error";
  if (/(200|ok|success|done|成功|完成|命中|已生成|已返回|已更新)/.test(value)) return "success";
  if (/(pending|processing|loading|请求|处理|执行|已发送)/.test(value)) return "accent";
  if (/(warn|slow|超时)/.test(value)) return "warning";
  if (/(muted|idle|空闲)/.test(value)) return "muted";
  return "neutral";
}
