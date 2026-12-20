"use client";
// The Daily Cup in the browser: loads pool.json, binds it to the universe, and follows the clock. If this
// browser has entered a Lab roster as a wildcard for today, `T` is its private copy of the cup.
import { useCallback, useEffect, useMemo, useState } from "react";
import { loadLeagueDef } from "./data";
import type { LeagueDef } from "./leagueDef";
import { cup, dayAt, gamesPlayed, makeLeague, wildcardCup, withGuest, type League, type Tournament } from "./league";
import { rosterFromShare } from "./resolveSlots";
import { usePersistent, useUniverse } from "./store";

/** Development only: `?now=2027-01-15T12:00Z` (or `?now=+3d`, `+12h`, `+90m`) moves the clock. */
function clockOffset(): number {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") return 0;
  const v = new URLSearchParams(window.location.search).get("now")?.trim(); // "+" arrives decoded as a space
  if (!v) return 0;
  const rel = /^\+?(\d+(?:\.\d+)?)([dhm])$/.exec(v);
  if (rel) return Number(rel[1]) * (rel[2] === "d" ? 86_400_000 : rel[2] === "h" ? 3_600_000 : 60_000);
  const t = Date.parse(v);
  return Number.isNaN(t) ? 0 : t - Date.now();
}

/** A Lab roster entered into a cup: which day, in place of which seed (null = the lowest), and the roster as a share string. */
export interface Wildcard { day: number; seed: number | null; share: string }
const isWildcard = (v: unknown): v is Wildcard | null =>
  v === null || (!!v && typeof v === "object" && Number.isInteger((v as Wildcard).day) && typeof (v as Wildcard).share === "string");
export function useWildcard() {
  return usePersistent<Wildcard | null>("rosterlab.wildcard.v1", null, isWildcard);
}

/** The league clock: the real one, moved by `?now=` in development. */
export const leagueNow = () => Date.now() + clockOffset();

/** The running count of cup games played since the first cup (lib/league.ts gamesPlayed): null until the pool has loaded. */
export function useGamesPlayed(): number | null {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    let t: ReturnType<typeof setInterval> | undefined;
    loadLeagueDef().then((def) => {
      if (!live) return;
      const offset = clockOffset();
      const tick = () => setN(gamesPlayed(def, Date.now() + offset));
      tick();
      t = setInterval(tick, 1000);
    }, () => {});
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);
  return n;
}

export function useLeague() {
  const { U, error } = useUniverse();
  const [def, setDef] = useState<LeagueDef | null>(null);
  const [defError, setDefError] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [entry, setEntry] = useWildcard();

  useEffect(() => {
    let live = true;
    loadLeagueDef().then(
      (d) => live && setDef(d),
      (e) => live && setDefError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  // one tick a second; a live game draws itself in between (components/game.tsx)
  useEffect(() => {
    const offset = clockOffset();
    const tick = () => setNow(Date.now() + offset);
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  /** the shared league: the pool as everyone has it */
  const base: League | null = useMemo(() => (U && def ? makeLeague(def, U) : null), [U, def]);
  /** number of the cup in progress (0-based) */
  const day = base && now != null ? dayAt(base.def, now) : null;

  // this browser's wildcard, if it is entered for today's cup and still resolves to a playable roster
  const mine = useMemo(() => {
    if (!base || day == null || !entry || entry.day !== day) return null;
    const own = rosterFromShare(base.U, entry.share);
    if (!own || own.roster.length < 5) return null;
    const { roster, name } = own;
    const L = withGuest(base, name, roster);
    return { L, T: wildcardCup(L, day, entry.seed), name };
  }, [base, day, entry]);

  const L = mine?.L ?? base;
  const T: Tournament | null = useMemo(() => mine?.T ?? (base && day != null ? cup(base, day) : null), [mine, base, day]);
  const retryLeague = useCallback(() => {
    setDefError(null);
    setAttempt((k) => k + 1);
  }, []);
  /** `leagueError`: pool.json failed (the universe's own error is shown by <Loading>).
   *  `base` is the league without this browser's wildcard; `wildcard` describes the entry, if one is in play today. */
  return {
    L, base, now, day, T, wildcard: mine ? { name: mine.name, seed: mine.T.wildcard!.seed } : null, entry, setEntry,
    error: error ?? defError, leagueError: defError, retryLeague,
  };
}
