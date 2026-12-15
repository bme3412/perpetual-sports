"use client";
// This browser's team on the Ladder (lib/ladder.ts): kept in localStorage, settled against the clock.
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  callGame, callOptions, callsLeft, isLadderState, ladderLeague, ladderOrder, liveGame, newTeam, rankOf, scheduledGame, settle, withRoster,
  type LadderState,
} from "./ladder";
import { dayAt, type League } from "./league";
import { usePersistent } from "./store";

/** The stored team alone: enough for a rank and a record, with no league loaded. May be a few games behind the clock. */
export function useLadderState() {
  return usePersistent<LadderState | null>("rosterlab.ladder.v1", null, isLadderState);
}

// ---------------------------------------------------------------- visits
// When this browser was last here, so Home can report what the team did in between. A visit ends after
// AWAY_MS without a page being opened; `since` is when the visit before this one ended.
const VISIT_KEY = "rosterlab.visit.v1";
const AWAY_MS = 30 * 60_000;
/** Note that the site is being looked at now. Returns the time the current report runs from. */
export function touchVisit(): number {
  const now = Date.now();
  let v: { at: number; since: number } = { at: now, since: now };
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(VISIT_KEY) ?? "null");
    if (raw && typeof raw === "object" && Number.isFinite((raw as typeof v).at) && Number.isFinite((raw as typeof v).since)) {
      const old = raw as typeof v;
      v = now - old.at > AWAY_MS ? { at: now, since: old.at } : { at: now, since: old.since };
    }
    localStorage.setItem(VISIT_KEY, JSON.stringify(v));
  } catch {
    // storage unavailable: every load is a first visit
  }
  return v.since;
}
/** The end of this browser's previous visit (null on the server). Games that finished after it are news. */
export function useSince(): number | null {
  const [since] = useState(() => (typeof window === "undefined" ? null : touchVisit()));
  return since;
}

export function useLadder(base: League | null, now: number | null) {
  const [state, setState] = useLadderState();
  const order = useMemo(() => (base ? ladderOrder(base) : null), [base]);
  // the league only changes with the roster or the name, not with every result
  const share = state ? state.rosters[state.cur] : null;
  const name = state?.name ?? null;
  const GL = useMemo(
    () => (base && state ? ladderLeague(base, state) : null),
    [base, share, name], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // play whatever the clock has finished since the last look
  useEffect(() => {
    if (!GL || !order || !state || now == null) return;
    const next = settle(GL, order, state, now);
    if (next !== state) setState(next);
  }, [GL, order, state, now, setState]);

  const ready = !!(GL && order && state && now != null);
  const settled = ready ? settle(GL!, order!, state!, now!) : null; // what the effect is about to store
  const day = base && now != null ? dayAt(base.def, now) : null;
  const live = ready ? liveGame(GL!, order!, settled!, now!) : null;
  const upcoming = useMemo(
    () => (GL && order && settled ? scheduledGame(GL, order, settled, settled.next).g : null),
    [GL, order, settled?.next, settled?.pos], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Make a roster (a share string) this browser's team; an existing team keeps its rank and record. */
  const setTeam = useCallback(
    (roster: string, teamName: string) => {
      if (!base || !order || now == null) return;
      setState(state ? withRoster(state, roster, teamName) : newTeam(base.def, order.length, roster, teamName, now));
    },
    [base, order, now, state, setState],
  );
  /** Call out the pool team at `idx`: the game is played and counted at once. Returns its log id. */
  const call = useCallback(
    (idx: number): string | null => {
      if (!GL || !order || !settled || now == null || day == null || live) return null;
      const next = callGame(GL, order, settled, idx, Math.floor(Math.random() * 2 ** 31), now, day);
      if (!next) return null;
      setState(next);
      return next.log[next.log.length - 1].id;
    },
    [GL, order, settled, now, day, live, setState],
  );

  return {
    /** the stored team, settled to the clock; null if there is none (or the league has not loaded) */
    team: settled, hasTeam: !!state, GL, order,
    rank: settled ? rankOf(settled) : null, total: order ? order.length + 1 : null,
    live, upcoming,
    callsLeft: settled && day != null ? callsLeft(settled, day) : 0,
    options: order && settled ? callOptions(order, settled) : [],
    setTeam, call, clear: useCallback(() => setState(null), [setState]),
  };
}
