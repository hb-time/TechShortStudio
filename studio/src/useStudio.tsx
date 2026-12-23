import { createContext, useContext, useRef, useSyncExternalStore, type ReactNode } from "react";
import type { StudioState, StudioStore } from "./store";

const StudioContext = createContext<StudioStore | null>(null);

export function StudioProvider({ store, children }: { store: StudioStore; children: ReactNode }) {
  return <StudioContext.Provider value={store}>{children}</StudioContext.Provider>;
}

export function useStudioStore(): StudioStore {
  const store = useContext(StudioContext);
  if (!store) throw new Error("StudioProvider missing");
  return store;
}

/** Full state subscription (re-renders on any state change). Prefer selectors. */
export function useStudioState(): StudioState {
  const store = useStudioStore();
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

/**
 * Narrow subscription: only re-renders when the selected slice changes
 * (Object.is by default, or a custom equality function).
 */
export function useStudioSelector<T>(
  selector: (state: StudioState) => T,
  isEqual: (a: T, b: T) => boolean = shallowEqual,
): T {
  const store = useStudioStore();
  const cache = useRef<{ value: T } | null>(null);
  const get = (): T => {
    const next = selector(store.getState());
    if (cache.current && isEqual(cache.current.value, next)) return cache.current.value;
    cache.current = { value: next };
    return next;
  };
  return useSyncExternalStore(store.subscribe, get, get);
}

export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
  }
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((key) =>
    Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
  );
}
