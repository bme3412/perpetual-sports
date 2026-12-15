// The moments of a game that are worth stopping for while it plays: the end of a quarter, a run, a lead
// change after half-time, a player who cannot miss. A pure function of the play log, so a live game stops
// at the same moments for everyone. Nothing here looks ahead: a moment is announced from what has happened
// up to it, never from how the game ends (the turning point belongs to lib/story.ts, after the final).

import { nickname, type Game, type League } from "./league";
import { REGULATION_SECONDS } from "./sim";
import { lastName, periodOf, periodShort, timeLeft } from "./story";

export type MomentKind = "quarter" | "run" | "lead" | "hot";
export const MOMENT_LABEL: Record<MomentKind, string> = { quarter: "The break", run: "A run", lead: "Lead change", hot: "Heating up" };

export interface Moment {
  /** index into result.plays: the play it lands on */
  play: number;
  /** game second */
  t: number;
  kind: MomentKind;
  title: string;
  sub: string;
  /** the team it belongs to: 0 = home, 1 = away */
  side?: 0 | 1;
}

/** Runs are announced when the unanswered points first reach these. */
const RUN_AT = [8, 14, 20];
const HOT_AT = [3, 5, 7];
/** Game seconds kept clear between two moments; less when the game is late, where playback is slow anyway. */
const GAP = 100;
const LATE_GAP = 30;
const MAX = 16;
const PRIORITY: MomentKind[] = ["quarter", "run", "lead", "hot"];
const QUARTER_TITLE = ["End of the first quarter", "Half-time", "End of the third quarter"];

const cache = new WeakMap<Game, Moment[]>();

export function moments(L: League, g: Game): Moment[] {
  const hit = cache.get(g);
  if (hit) return hit;
  const plays = g.result.plays;
  const name = [nickname(L, g.home), nickname(L, g.away)];
  const total = REGULATION_SECONDS + g.result.overtimes * 300;
  const score = (home: number, away: number) =>
    home === away ? `Tied at ${home}` : home > away ? `${name[0]} ${home}, ${name[1]} ${away}` : `${name[1]} ${away}, ${name[0]} ${home}`;
  const when = (t: number) => `${periodShort(periodOf(t - 0.001))} ${timeLeft(t)}`;

  const found: Moment[] = [];
  let runSide = -1, runPts = 0, leader = 0;
  const streak = new Map<string, number>();
  const pts = new Map<string, number>();
  const bounds = [720, 1440, 2160, ...(g.result.overtimes ? [REGULATION_SECONDS] : [])];

  plays.forEach((p, k) => {
    const key = `${p.side}:${p.by}`;
    const after = p.home - p.away;
    pts.set(key, (pts.get(key) ?? 0) + p.pts);

    // a player who keeps making them
    if (p.kind === "two" || p.kind === "three") {
      const n = (streak.get(key) ?? 0) + 1;
      streak.set(key, n);
      if (HOT_AT.includes(n)) {
        const who = lastName(L.U.stintById.get(p.by)?.player.name ?? "");
        found.push({ play: k, t: p.t, kind: "hot", side: p.side, title: `${who} has made ${n} straight`, sub: `${pts.get(key)} points for the ${name[p.side]}` });
      }
    } else if (p.kind === "miss2" || p.kind === "miss3") streak.set(key, 0);

    if (p.pts > 0) {
      // unanswered points
      if (p.side !== runSide) { runSide = p.side; runPts = 0; }
      const was = runPts;
      runPts += p.pts;
      const mark = RUN_AT.find((n) => was < n && runPts >= n);
      if (mark) {
        const m = p.side === 0 ? after : -after;
        found.push({
          play: k, t: p.t, kind: "run", side: p.side, title: `${runPts}–0 ${name[p.side]}`,
          sub: m === 0 ? `Tied at ${p.home}, ${when(p.t)}` : `They ${m > 0 ? "lead" : "trail"} by ${Math.abs(m)}, ${when(p.t)}`,
        });
      }
      // the lead changing hands, once the game has taken shape
      const sgn = Math.sign(after);
      if (sgn !== 0) {
        if (leader !== 0 && sgn !== leader && p.t > 1440) {
          found.push({ play: k, t: p.t, kind: "lead", side: p.side, title: `The ${name[p.side]} take the lead`, sub: `${Math.max(p.home, p.away)}–${Math.min(p.home, p.away)}, ${when(p.t)}` });
        }
        leader = sgn;
      }
    }

    // the last play before a break carries the break
    const nextT = k + 1 < plays.length ? plays[k + 1].t : total;
    bounds.forEach((b, q) => {
      if (p.t <= b && nextT > b) {
        found.push({ play: k, t: b, kind: "quarter", title: q < 3 ? QUARTER_TITLE[q] : "Overtime", sub: score(p.home, p.away) });
      }
    });
  });

  // keep them apart: the weightier kinds claim their place first
  const kept: Moment[] = [];
  const late = (t: number) => t > REGULATION_SECONDS - 300;
  for (const kind of PRIORITY) {
    for (const m of found) {
      if (m.kind !== kind) continue;
      const gap = late(m.t) ? LATE_GAP : GAP;
      if (kept.every((o) => Math.abs(o.t - m.t) >= gap && o.play !== m.play)) kept.push(m);
    }
  }
  // too many: the lightest go first, earliest first
  while (kept.length > MAX) {
    const kind = [...PRIORITY].reverse().find((x) => x !== "quarter" && kept.some((m) => m.kind === x))!;
    kept.splice(kept.findIndex((m) => m.kind === kind), 1);
  }
  kept.sort((a, b) => a.play - b.play || a.t - b.t);
  cache.set(g, kept);
  return kept;
}
