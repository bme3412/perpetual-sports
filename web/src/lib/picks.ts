"use client";
// What this browser has watched and picked, and how its picks have gone. All of it is kept in localStorage:
// there is no server, so the record is this browser's alone.
//
// A pick is graded once its game is final and has been watched here (a game seen live counts), so the record
// never gives away a result the viewer has not seen. Grading is settled once, in the masthead, and kept: the
// record goes on counting after the picks themselves have aged out of storage.
import { useEffect } from "react";
import { loadLeagueDef } from "./data";
import { dayAt, findGame, makeLeague, type League } from "./league";
import type { LeagueDef } from "./leagueDef";
import { usePersistent, useUniverse } from "./store";
import type { Universe } from "./types";

const NONE: string[] = [];
const isIds = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
export function useWatched() {
  const [ids, set] = usePersistent("rosterlab.watched.v2", NONE, isIds);
  const mark = (id: string) => {
    if (!ids.includes(id)) set([...ids, id].slice(-400));
  };
  return { ids, watched: (id: string) => ids.includes(id), mark };
}

export type Picks = Record<string, string>; // game id -> the team id picked to win
const NO_PICKS: Picks = {};
const isPicks = (v: unknown): v is Picks => !!v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string");
export function usePicks() {
  const [picks, set] = usePersistent("rosterlab.picks.v2", NO_PICKS, isPicks);
  const pick = (gameId: string, team: string) => set(Object.fromEntries([...Object.entries(picks).filter(([k]) => k !== gameId), [gameId, team]].slice(-400)));
  return { picks, pick };
}

// ---------------------------------------------------------------- the record
export interface Calls {
  /** picks that won and lost */
  w: number;
  l: number;
  /** the run in progress: 3 is three right in a row, -2 two wrong */
  streak: number;
  /** the longest run of right picks */
  best: number;
  /** the games already graded (the most recent), so none is counted twice */
  done: string[];
}
const NO_CALLS: Calls = { w: 0, l: 0, streak: 0, best: 0, done: [] };
const isCalls = (v: unknown): v is Calls => {
  const c = v as Calls;
  return !!c && typeof c === "object" && [c.w, c.l, c.streak, c.best].every(Number.isInteger) && isIds(c.done);
};
const DONE_MAX = 1000;

/** This browser's record of picks: read it anywhere, settle it in one place (useSettleCalls). */
export function useCalls(): Calls {
  return usePersistent("rosterlab.calls.v1", NO_CALLS, isCalls)[0];
}

/** "7–3", and the run when it is worth a word. */
export const callsText = (c: Calls) => `${c.w}–${c.l}${c.streak >= 3 ? ` · ${c.streak} straight` : ""}`;

/** The picks waiting on a grade: watched here, not graded yet. Their games may not be over. */
const waiting = (c: Calls, picks: Picks, watched: string[]) => Object.keys(picks).filter((id) => watched.includes(id) && !c.done.includes(id));

/**
 * Grade every pick whose game is final and watched, oldest game first. Pure: the same inputs give the same record,
 * and a record with nothing new to grade is returned as it is.
 */
export function settleCalls(L: League, c: Calls, picks: Picks, watched: string[], now: number): Calls {
  const today = dayAt(L.def, now);
  const due = waiting(c, picks, watched)
    .map((id) => ({ id, team: picks[id], g: findGame(L, id, today)?.g ?? null }))
    .filter((x) => !x.g || x.g.end <= now)
    .sort((a, b) => (a.g?.end ?? 0) - (b.g?.end ?? 0));
  if (!due.length) return c;
  let { w, l, streak, best } = c;
  for (const { team, g } of due) {
    // a game that no longer exists, or one the picked team was not in (a private bracket with the viewer's own
    // team in it differs from the shared one): set aside, not counted
    if (!g || (team !== g.home && team !== g.away)) continue;
    if (team === g.winner) { w++; streak = streak > 0 ? streak + 1 : 1; best = Math.max(best, streak); }
    else { l++; streak = streak < 0 ? streak - 1 : -1; }
  }
  return { w, l, streak, best, done: [...c.done, ...due.map((x) => x.id)].slice(-DONE_MAX) };
}

let leagueOf: { def: LeagueDef; U: Universe; L: League } | null = null;

/**
 * Keeps the record up to date. `tick` is anything that changes when a game ends (the masthead passes its count
 * of games played) and `now` reads the league clock. The league is only built when there is a pick to grade.
 */
export function useSettleCalls(tick: unknown, now: () => number) {
  const { U } = useUniverse();
  const [calls, setCalls] = usePersistent("rosterlab.calls.v1", NO_CALLS, isCalls);
  const { picks } = usePicks();
  const { ids } = useWatched();
  useEffect(() => {
    if (!U || !waiting(calls, picks, ids).length) return;
    let live = true;
    loadLeagueDef().then((def) => {
      if (!live) return;
      if (leagueOf?.def !== def || leagueOf.U !== U) leagueOf = { def, U, L: makeLeague(def, U) };
      const next = settleCalls(leagueOf.L, calls, picks, ids, now());
      if (next !== calls) setCalls(next);
    }, () => {});
    return () => {
      live = false;
    };
  }, [U, calls, picks, ids, tick, now, setCalls]);
}
