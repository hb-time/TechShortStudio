import type { FocusRange, FocusState } from "./timeline";

export interface FocusEventInput {
  frame: number;
  ids: string[];
  mode: "active" | "context" | "resolved" | "hidden";
  actionId?: string;
}

export interface FocusViolation {
  frame: number;
  ids: string[];
}

export interface FocusCompileResult {
  ranges: FocusRange[];
  violations: FocusViolation[];
}

interface TransitionPoint {
  frame: number;
  state: FocusState;
}

/**
 * Derives the focus state of every element over time from the scene's initial
 * focus and its focus actions.
 *
 * Semantics:
 * - active: the element the viewer should look at (max 2 at once).
 * - context: necessary context, rendered with low distraction.
 * - resolved: already explained, returns to normal but is no longer the focus.
 * - hidden: not rendered at all.
 * When a new active set is declared, previously active elements become resolved.
 */
export function compileFocus(params: {
  start: number;
  end: number;
  focusIds: string[];
  contextIds: string[];
  events: FocusEventInput[];
  elementIds: string[];
}): FocusCompileResult {
  const { start, end } = params;
  const state = new Map<string, FocusState>();
  for (const id of params.elementIds) state.set(id, "hidden");
  for (const id of params.focusIds) state.set(id, "active");
  for (const id of params.contextIds) {
    if (state.get(id) !== "active") state.set(id, "context");
  }

  const transitions = new Map<string, TransitionPoint[]>();
  for (const id of params.elementIds) {
    transitions.set(id, [{ frame: start, state: state.get(id) as FocusState }]);
  }

  const violations: FocusViolation[] = [];
  const events = [...params.events].sort((a, b) => a.frame - b.frame);

  const record = (id: string, next: FocusState, frame: number) => {
    if (state.get(id) === next) return;
    state.set(id, next);
    const list = transitions.get(id) as TransitionPoint[];
    list.push({ frame, state: next });
  };

  const checkActive = (frame: number) => {
    const active = params.elementIds.filter((id) => state.get(id) === "active");
    if (active.length > 2) violations.push({ frame, ids: active });
  };
  checkActive(start);

  for (const event of events) {
    const frame = Math.min(Math.max(event.frame, start), end);
    if (event.mode === "active") {
      const ids = new Set(event.ids);
      for (const id of params.elementIds) {
        if (state.get(id) === "active" && !ids.has(id)) record(id, "resolved", frame);
      }
      for (const id of event.ids) record(id, "active", frame);
    } else if (event.mode === "context") {
      for (const id of event.ids) {
        if (state.get(id) !== "active") record(id, "context", frame);
      }
    } else if (event.mode === "resolved") {
      for (const id of event.ids) record(id, "resolved", frame);
    } else {
      for (const id of event.ids) record(id, "hidden", frame);
    }
    checkActive(frame);
  }

  const ranges: FocusRange[] = [];
  for (const id of params.elementIds) {
    const points = (transitions.get(id) as TransitionPoint[]).sort(
      (a, b) => a.frame - b.frame,
    );
    let current: { state: FocusState; start: number } | null = null;
    for (const point of points) {
      if (point.frame <= start) {
        current = { state: point.state, start };
        continue;
      }
      if (current && point.frame > current.start) {
        if (current.state !== "hidden") {
          ranges.push({
            elementId: id,
            state: current.state,
            range: { start: current.start, end: point.frame },
          });
        }
        current = { state: point.state, start: point.frame };
      } else if (!current) {
        current = { state: point.state, start: point.frame };
      }
    }
    if (current && end > current.start && current.state !== "hidden") {
      ranges.push({
        elementId: id,
        state: current.state,
        range: { start: current.start, end },
      });
    }
  }

  ranges.sort((a, b) =>
    a.elementId === b.elementId
      ? a.range.start - b.range.start
      : a.elementId.localeCompare(b.elementId),
  );
  return { ranges, violations };
}

export function focusStateAt(
  ranges: FocusRange[],
  elementId: string,
  frame: number,
): FocusState {
  for (const entry of ranges) {
    if (entry.elementId !== elementId) continue;
    if (frame >= entry.range.start && frame < entry.range.end) return entry.state;
  }
  return "hidden";
}

export function activeIdsAt(ranges: FocusRange[], frame: number): string[] {
  const ids = new Set<string>();
  for (const entry of ranges) {
    if (entry.state === "active" && frame >= entry.range.start && frame < entry.range.end) {
      ids.add(entry.elementId);
    }
  }
  return [...ids];
}

