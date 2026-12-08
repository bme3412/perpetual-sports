"use client";

import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { loadUniverse } from "./data";
import type { Stint, Universe } from "./types";
import type { ObjectiveId } from "./optimizer";
import type { RuleSet } from "./rules";

export interface SavedRoster {
  id: string;
  name: string;
  challengeId: string | null;
  rules: RuleSet;
  objective: ObjectiveId;
  size: number;
  stintIds: string[]; // 0-4 starters (PG..C order), then bench
  savedAt: number;
}

const KEY = "rosterlab.rosters.v1";

// ---- localStorage-backed roster shelf (external store so every page sees the same list)
let shelf: SavedRoster[] | null = null;
const listeners = new Set<() => void>();
const EMPTY: SavedRoster[] = [];
function readShelf(): SavedRoster[] {
  if (shelf) return shelf;
  if (typeof window === "undefined") return EMPTY;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    shelf = Array.isArray(parsed)
      ? (parsed as SavedRoster[]).filter((r) => r && typeof r.id === "string" && Array.isArray(r.stintIds))
      : [];
  } catch {
    shelf = [];
  }
  return shelf!;
}
function writeShelf(next: SavedRoster[]) {
  shelf = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage full or unavailable (private mode): keep the in-memory shelf for this session
  }
  listeners.forEach((l) => l());
}
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    shelf = null; // another tab changed the shelf: re-read on next access
    listeners.forEach((l) => l());
  });
}
export function useShelf() {
  const rosters = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    readShelf,
    () => EMPTY,
  );
  const save = useCallback((r: SavedRoster) => writeShelf([r, ...readShelf().filter((x) => x.id !== r.id)].slice(0, 40)), []);
  const remove = useCallback((id: string) => writeShelf(readShelf().filter((x) => x.id !== id)), []);
  return { rosters, save, remove };
}

// ---- universe
const Ctx = createContext<{ U: Universe | null; error: string | null; retry: () => void }>({
  U: null, error: null, retry: () => {},
});

export function UniverseProvider({ children }: { children: React.ReactNode }) {
  const [U, setU] = useState<Universe | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    loadUniverse().then(
      (u) => live && setU(u),
      (e) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  const retry = useCallback(() => {
    setError(null);
    setAttempt((n) => n + 1);
  }, []);
  return <Ctx.Provider value={{ U, error, retry }}>{children}</Ctx.Provider>;
}

export function useUniverse() {
  return useContext(Ctx);
}

export function resolve(U: Universe, ids: string[]): Stint[] {
  return ids.map((id) => U.stintById.get(id)).filter((s): s is Stint => Boolean(s));
}

// ---- small persisted values (localStorage, shared across components and tabs)
// `fallback` and `valid` must be stable references (module-level): `fallback` is also the server snapshot.
// A stored value that fails `valid` (an old format, a manual edit) reads as `fallback`.
const pcache = new Map<string, unknown>();
const plisteners = new Map<string, Set<() => void>>();
const notify = (key: string) => plisteners.get(key)?.forEach((l) => l());
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (!e.key || !plisteners.has(e.key)) return;
    pcache.delete(e.key);
    notify(e.key);
  });
}
export function usePersistent<T>(key: string, fallback: T, valid: (v: unknown) => v is T): [T, (next: T) => void] {
  const subscribe = useCallback(
    (cb: () => void) => {
      if (!plisteners.has(key)) plisteners.set(key, new Set());
      plisteners.get(key)!.add(cb);
      return () => {
        plisteners.get(key)?.delete(cb);
      };
    },
    [key],
  );
  const get = useCallback(() => {
    if (!pcache.has(key)) {
      let v: unknown = fallback;
      try {
        const raw = localStorage.getItem(key);
        if (raw != null) {
          const parsed: unknown = JSON.parse(raw);
          if (valid(parsed)) v = parsed;
        }
      } catch {
        // unreadable: use the fallback
      }
      pcache.set(key, v);
    }
    return pcache.get(key) as T;
  }, [key, fallback, valid]);
  const value = useSyncExternalStore(subscribe, get, () => fallback);
  const set = useCallback(
    (next: T) => {
      pcache.set(key, next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // storage unavailable: keep the in-memory value for this session
      }
      notify(key);
    },
    [key],
  );
  return [value, set];
}

