// A forecast for one team against another: the engine itself, run many times.
//
// Two questions have different answers. "Who wins this game?" depends on whose court and whose era's rules it is
// played under (lib/league.ts: the higher seed hosts, under its own rules). "Who is the better team?" should not:
// that answer is split evenly over both courts and both rule sets, like a series with no home side.
//
// The numbers are exact about the simulation and only as good as the simulation about basketball: replaying real
// seasons, its standings track the real ones at about r = 0.84 (scripts/backtest-seasons.ts). Across eras there
// is no record to check against, so a cross-era forecast is an estimate resting on the model's era assumptions.

import type { League } from "./league";
import { RULE_SETS } from "./matchup";
import { hashSeed, simulateGame } from "./sim";

const PER_CELL = 400; // games per court-and-rules combination: a win share is good to about ±2.5 points

export interface Odds {
  /** the chance the first-named team wins */
  p: number;
  /** its average margin, and how far single games stray from it */
  margin: number;
  sd: number;
}
export interface Forecast {
  /** the game as scheduled: `home` on its court under its own era's rules */
  scheduled: Odds;
  /** the matchup on neutral terms, for `home`: half on each court, half under each team's rules */
  neutral: Odds;
  /** the neutral matchup under each team's rules alone (one entry when both are of the same era) */
  byRules: { era: string; p: number }[];
  /** the chance `home` takes a best-of-seven on neutral terms */
  series: number;
}

const cells = new Map<string, Odds>();
/** `a` against `b`, with `host` at home under `rulesOf`'s era. Odds are for `a`. Cached: a pairing never changes. */
function cell(L: League, a: string, b: string, host: string, rulesOf: string): Odds {
  const era = L.teamById.get(rulesOf)!.homeEra;
  const key = [L.def.version, L.def.dataVersion, a, b, host, era].join("|");
  const hit = cells.get(key);
  if (hit) return hit;
  const rs = RULE_SETS.find((x) => x.id === era)!;
  const [h, v] = host === a ? [a, b] : [b, a];
  const edges: [number, number] = [L.teamById.get(h)?.edge ?? 0, L.teamById.get(v)?.edge ?? 0];
  let wins = 0, sum = 0, sq = 0;
  for (let i = 0; i < PER_CELL; i++) {
    // a seed of its own: no forecast game is ever the game being forecast
    const g = simulateGame(L.rosters.get(h)!, L.rosters.get(v)!, rs, hashSeed("forecast", key, i), edges);
    const d = (g.scoreA - g.scoreB) * (host === a ? 1 : -1);
    if (d > 0) wins++;
    sum += d;
    sq += d * d;
  }
  const margin = sum / PER_CELL;
  const odds = { p: wins / PER_CELL, margin, sd: Math.sqrt(Math.max(1, sq / PER_CELL - margin * margin)) };
  cells.set(key, odds);
  return odds;
}

const pool = (xs: Odds[]): Odds => {
  const n = xs.length;
  const margin = xs.reduce((t, x) => t + x.margin, 0) / n;
  // spread of single games around the pooled margin: within each cell, plus between the cells
  const v = xs.reduce((t, x) => t + x.sd * x.sd + (x.margin - margin) ** 2, 0) / n;
  return { p: xs.reduce((t, x) => t + x.p, 0) / n, margin, sd: Math.sqrt(v) };
};

/** The chance of winning a best-of-seven at `p` a game. */
export const bestOfSeven = (p: number) => {
  const q = 1 - p;
  return p ** 4 * (1 + 4 * q + 10 * q * q + 20 * q ** 3);
};

/** The game as scheduled only (400 simulated games, about 50 ms the first time). What the live win probability starts from. */
export const scheduledOdds = (L: League, home: string, away: string): Odds => cell(L, home, away, home, home);

/** The full forecast (up to 1,600 simulated games, about 200 ms the first time). */
export function forecast(L: League, home: string, away: string): Forecast {
  const sameRules = L.teamById.get(home)!.homeEra === L.teamById.get(away)!.homeEra;
  const under = (rulesOf: string) => pool([cell(L, home, away, home, rulesOf), cell(L, home, away, away, rulesOf)]);
  const mine = under(home);
  const theirs = sameRules ? mine : under(away);
  const neutral = sameRules ? mine : pool([cell(L, home, away, home, home), cell(L, home, away, away, home), cell(L, home, away, home, away), cell(L, home, away, away, away)]);
  return {
    scheduled: scheduledOdds(L, home, away),
    neutral,
    byRules: sameRules ? [{ era: L.teamById.get(home)!.homeEra, p: mine.p }] : [{ era: L.teamById.get(home)!.homeEra, p: mine.p }, { era: L.teamById.get(away)!.homeEra, p: theirs.p }],
    series: bestOfSeven(neutral.p),
  };
}
