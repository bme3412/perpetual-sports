"use client";
// The All-Time League in the browser: loads league.json, binds it to the universe, and follows the clock.
import { useCallback, useEffect, useMemo, useState } from "react";
import { loadLeagueDef } from "./data";
import type { LeagueDef } from "./leagueDef";
import { gameDayAt, leagueNow, makeLeague, type League } from "./league";
import { useUniverse } from "./store";

/** Development only: `?now=2027-01-15T12:00Z` (or `?now=+3d`, `+12h`) moves the league clock. */
function clockOffset(): number {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") return 0;
  const v = new URLSearchParams(window.location.search).get("now")?.trim(); // "+" arrives decoded as a space
  if (!v) return 0;
  const rel = /^\+?(\d+(?:\.\d+)?)([dh])$/.exec(v);
  if (rel) return Number(rel[1]) * (rel[2] === "d" ? 86_400_000 : 3_600_000);
  const t = Date.parse(v);
  return Number.isNaN(t) ? 0 : t - Date.now();
}

export function useLeague() {
  const { U, error } = useUniverse();
  const [def, setDef] = useState<LeagueDef | null>(null);
  const [defError, setDefError] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);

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

  useEffect(() => {
    const offset = clockOffset();
    const tick = () => setNow(Date.now() + offset);
    tick();
    const t = setInterval(tick, 20_000);
    return () => clearInterval(t);
  }, []);

  const L: League | null = useMemo(() => (U && def ? makeLeague(def, U) : null), [U, def]);
  const g = L && now != null ? gameDayAt(L.def, now) : null;
  const snapshot = useMemo(() => (L && g != null ? leagueNow(L, g) : null), [L, g]);
  const retryLeague = useCallback(() => {
    setDefError(null);
    setAttempt((n) => n + 1);
  }, []);
  /** `leagueError`: league.json failed (the universe's own error is shown by <Loading>). */
  return { L, g, now, snapshot, error: error ?? defError, leagueError: defError, retryLeague };
}
