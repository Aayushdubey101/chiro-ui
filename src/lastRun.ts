import { useSyncExternalStore } from "react";
import type { RunSummary, StoredRun } from "./types";

// The most recent real run (from the backend `run` summary), shared by Chat, Computer and Pipeline.
// Kept in sessionStorage so it survives navigation/reload within the tab; never holds secrets.
const KEY = "chiro.last-run.v1";
const listeners = new Set<() => void>();

function read(): StoredRun | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as StoredRun) : null;
  } catch {
    return null;
  }
}

let current: StoredRun | null = read();

export function setLastRun(run: RunSummary, query: string): void {
  current = { run, query, savedAt: Date.now() };
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // storage full/unavailable: keep it in memory only
  }
  listeners.forEach((listener) => listener());
}

export function clearLastRun(): void {
  current = null;
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // ignore
  }
  listeners.forEach((listener) => listener());
}

export function useLastRun(): StoredRun | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}
