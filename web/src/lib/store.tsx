"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { loadUniverse } from "./data";
import type { Stint, Universe } from "./types";
import type { ObjectiveId } from "./optimizer";
import { generate } from "./optimizer";
import type { RuleSet } from "./rules";
import type { Challenge } from "./challenges";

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
    shelf = JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    shelf = [];
  }
  return shelf!;
}
function writeShelf(next: SavedRoster[]) {
  shelf = next;
  localStorage.setItem(KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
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
const Ctx = createContext<{ U: Universe | null; error: string | null }>({ U: null, error: null });

export function UniverseProvider({ children }: { children: React.ReactNode }) {
  const [U, setU] = useState<Universe | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    loadUniverse().then(setU, (e) => setError(String(e)));
  }, []);
  return <Ctx.Provider value={{ U, error }}>{children}</Ctx.Provider>;
}

export function useUniverse() {
  return useContext(Ctx);
}

export function resolve(U: Universe, ids: string[]): Stint[] {
  return ids.map((id) => U.stintById.get(id)).filter((s): s is Stint => Boolean(s));
}

/** Generate a challenge roster once per (universe, challenge) — used by Arena and Tournament. */
export function useChallengeRoster(U: Universe | null, c: Challenge | undefined) {
  return useMemo(() => {
    if (!U || !c || c.status !== "ready") return null;
    return generate({ rules: c.rules, objective: c.objective, size: c.size }, U).roster;
  }, [U, c]);
}
