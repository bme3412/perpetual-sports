// Which plays of a game get the big card (components/stage.tsx). A card needs a couple of seconds on screen to be
// read, and a game has about two hundred plays, so most of them pass as a line of caption and a flicker on the
// small court. The ones chosen are the ones a broadcast would cut to: the baskets that swing the lead, the ones
// inside a run, a scorer reaching a round number, anything late in a close game, and the last one.
//
// A pure function of the game and of how much playback time a card is given, so a live game features the same
// plays for everyone. It reads the whole game, which a live card may not seem to: but a play is only ever shown
// once it has landed, and whether an earlier play was passed over says nothing about what comes next.

import type { Game, League } from "./league";
import type { Timeline } from "./pace";
import { REGULATION_SECONDS } from "./sim";

const MILESTONES = [20, 30, 40, 50, 60];

const cache = new WeakMap<Game, Map<number, number[]>>();

/** Indices into result.plays, ascending, no two closer than `gapMs` of playback. */
export function featured(L: League, g: Game, tl: Timeline, gapMs: number): number[] {
  const key = Math.round(gapMs);
  let per = cache.get(g);
  if (!per) cache.set(g, (per = new Map()));
  const hit = per.get(key);
  if (hit) return hit;
  const plays = g.result.plays;
  const moment = new Map(tl.moments.filter((m) => m.kind !== "quarter").map((m) => [m.play, m]));
  const pts = new Map<string, number>();
  let lastScore = -1, firstScore = -1;
  plays.forEach((p, k) => {
    if (p.pts > 0) { lastScore = k; if (firstScore < 0) firstScore = k; }
  });
  const scored: { k: number; w: number }[] = [];
  plays.forEach((p, k) => {
    if (p.pts === 0) return;
    const who = `${p.side}:${p.by}`;
    const before = pts.get(who) ?? 0;
    pts.set(who, before + p.pts);
    const was = p.home - p.away - (p.side === 0 ? p.pts : -p.pts), now = p.home - p.away;
    const late = p.t > REGULATION_SECONDS - 300;
    let w = 1 + before / 40; // the night's big scorers are the ones to keep cutting to
    const m = moment.get(k);
    if (m) w += m.kind === "lead" ? (late ? 7 : 4) : m.kind === "run" ? 5 : 3;
    if (now === 0 || (was !== 0 && Math.sign(was) !== Math.sign(now))) w += 3;
    if (late && Math.abs(was) <= 6) w += 4;
    if (MILESTONES.some((n) => before < n && before + p.pts >= n)) w += 4;
    if (p.kind === "three") w += 1;
    if (p.kind === "ft") w -= 0.6;
    if (k === lastScore) w += 100;
    if (k === firstScore) w += 8;
    scored.push({ k, w });
  });
  scored.sort((a, b) => b.w - a.w || a.k - b.k);
  const kept: number[] = [];
  for (const { k } of scored) {
    if (kept.every((o) => Math.abs(tl.playMs[o] - tl.playMs[k]) >= gapMs)) kept.push(k);
  }
  kept.sort((a, b) => a - b);
  per.set(key, kept);
  return kept;
}

/** The featured play showing once `n` plays have landed: the latest of them, or -1 before the first. */
export function featuredAt(list: number[], n: number): number {
  let lo = 0, hi = list.length; // list[lo - 1] < n <= list[hi]
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < n) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 ? list[lo - 1] : -1;
}
