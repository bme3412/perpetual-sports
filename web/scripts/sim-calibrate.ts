// Calibration report for the possession-v0 simulation over the All-Time Tournament's 30 rosters. Exit code 1 if any
// target is missed. The targets are plausibility bands drawn from NBA history, not a validation.
// Each "season" is a balanced 82-game schedule (the tournament itself is too few games to calibrate on).
//   npx tsx scripts/sim-calibrate.ts [seasons=20]
import { readFileSync } from "node:fs";
import { hydrate } from "../src/lib/data";
import type { LeagueDef } from "../src/lib/leagueDef";
import { makeLeague } from "../src/lib/league";
import { RULE_SETS } from "../src/lib/matchup";
import { hashSeed, rng, simulateGame } from "../src/lib/sim";

const U = hydrate(JSON.parse(readFileSync(new URL("../public/data/universe.json", import.meta.url), "utf8")));
const def = JSON.parse(readFileSync(new URL("../public/data/pool.json", import.meta.url), "utf8")) as LeagueDef;
const L = makeLeague(def, U);
// calibrate on the 30 all-time franchise rosters, as before the pool existed
const TEAMS = L.teams.filter((t) => t.kind === "franchise");
const N = Number(process.argv[2] ?? 20);

const pts: Record<string, number[]> = {};
const margins: number[] = [];
const marginsByEra: Record<string, number[]> = {};
let homeW = 0, games = 0, ot = 0;
const best: number[] = [], worst: number[] = [], sds: number[] = [];
const wins = new Map<string, number[]>();
const t0 = performance.now();
const ids = TEAMS.map((t) => t.id).sort();
/** 82 games a team, 41 at home: everyone home and away (58), plus 24 more against 24 opponents, 12 at home. */
function schedule(season: number): [string, string][] {
  const out: [string, string][] = [];
  for (const h of ids) for (const a of ids) if (h !== a) out.push([h, a]);
  const r = rng(hashSeed("calibrate", season));
  const order = [...ids].sort(() => r() - 0.5);
  for (let i = 0; i < 30; i++) for (let k = 1; k <= 12; k++) out.push([order[i], order[(i + k) % 30]]);
  return out;
}
for (let season = 1; season <= N; season++) {
  const w = new Map(TEAMS.map((t) => [t.id, 0]));
  for (const [home, away] of schedule(season)) {
    const era = L.teamById.get(home)!.homeEra;
    const res = simulateGame(L.rosters.get(home)!, L.rosters.get(away)!, RULE_SETS.find((x) => x.id === era)!, hashSeed("calibrate", season, home, away, games));
    const p = { homeScore: res.scoreA, awayScore: res.scoreB, winner: res.scoreA > res.scoreB ? home : away, result: res };
    const g = { era, home };
    (pts[g.era] ??= []).push(p.homeScore, p.awayScore);
    margins.push(p.homeScore - p.awayScore);
    (marginsByEra[g.era] ??= []).push(p.homeScore - p.awayScore);
    if (p.winner === g.home) homeW++;
    if (p.result.overtimes) ot++;
    games++;
    w.set(p.winner, w.get(p.winner)! + 1);
  }
  const ws = [...w.values()];
  best.push(Math.max(...ws));
  worst.push(Math.min(...ws));
  const m = ws.reduce((t, v) => t + v, 0) / ws.length;
  sds.push(Math.sqrt(ws.reduce((t, v) => t + (v - m) ** 2, 0) / ws.length));
  for (const [id, v] of w) (wins.get(id) ?? wins.set(id, []).get(id)!).push(v);
}
const ms = performance.now() - t0;
const mean = (xs: number[]) => xs.reduce((t, v) => t + v, 0) / xs.length;
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((v) => (v - m) ** 2))); };

let fails = 0;
const check = (label: string, v: number, lo: number, hi: number, digits = 1) => {
  const ok = v >= lo && v <= hi;
  if (!ok) fails++;
  console.log(`${ok ? "ok  " : "MISS"} ${label.padEnd(34)} ${v.toFixed(digits).padStart(7)}   target ${lo}–${hi}`);
};
const BANDS: Record<string, [number, number]> = { pre3: [112, 126], handcheck: [103, 114], iso: [92, 102], freedom: [106, 118] };
for (const [era, [lo, hi]] of Object.entries(BANDS)) if (pts[era]) check(`points per team (${era})`, mean(pts[era]), lo, hi);
for (const [era, m] of Object.entries(marginsByEra)) console.log(`     margin sd (${era})`.padEnd(39) + sd(m).toFixed(1).padStart(7));
check("home win %", (100 * homeW) / games, 54, 62);
check("margin sd (home - away)", sd(margins), 11, 15.5);
check("overtime %", (100 * ot) / games, 2.5, 9); // NBA ~6%: end-game fouling and strategy are not modelled
check("best record (avg wins)", mean(best), 56, 70);
check("worst record (avg wins)", mean(worst), 12, 30);
check("sd of team wins", mean(sds), 9, 16);

// Individual scoring, on the real season teams (rosters that really shared a ball): each at home against 20 others.
// A starter's simulated points per 36 minutes must track his real rate. A slope above 1 means stars take too many shots.
{
  const seasonTeams = L.teams.filter((t) => t.kind === "season");
  const r = rng(hashSeed("calibrate", "individual"));
  const real: number[] = [], sim: number[] = [];
  for (const t of seasonTeams) {
    const acc = new Map<string, [number, number]>();
    const rs = RULE_SETS.find((x) => x.id === t.homeEra)!;
    for (let g = 0; g < 20; g++) {
      const opp = seasonTeams[Math.floor(r() * seasonTeams.length)];
      if (opp.id === t.id) continue;
      for (const b of simulateGame(L.rosters.get(t.id)!, L.rosters.get(opp.id)!, rs, hashSeed("calibrate", "individual", t.id, g)).boxA) {
        const a = acc.get(b.id) ?? acc.set(b.id, [0, 0]).get(b.id)!;
        a[0] += b.pts;
        a[1] += b.min;
      }
    }
    for (const st of L.rosters.get(t.id)!.slice(0, 5)) {
      const a = acc.get(st.id);
      if (!a || !st.ppg || !st.mpg || st.mpg < 10) continue;
      real.push((st.ppg / st.mpg) * 36);
      sim.push((a[0] / a[1]) * 36);
    }
  }
  const mr = mean(real), ms2 = mean(sim);
  const slope = real.reduce((t, v, i) => t + (v - mr) * (sim[i] - ms2), 0) / real.reduce((t, v) => t + (v - mr) ** 2, 0);
  check("starter scoring: sim vs real slope", slope, 0.85, 1.15, 2);
  check("starter scoring: mean error /36", mean(real.map((v, i) => Math.abs(sim[i] - v))), 0, 3);
  const stars = real.map((v, i) => [v, sim[i]]).filter(([v]) => v >= 27);
  check("27+ scorers: sim ÷ real", mean(stars.map(([, v]) => v)) / mean(stars.map(([v]) => v)), 0.85, 1.12, 2);
}

console.log(`\n${games} games in ${(ms / 1000).toFixed(1)}s (${((ms / games) * 1000).toFixed(0)} µs/game)`);
console.log("\naverage wins by team:");
console.log([...wins].map(([id, v]) => [id, mean(v)] as const).sort((a, b) => b[1] - a[1]).map(([id, v]) => `${id} ${v.toFixed(1)} (${L.teamById.get(id)!.homeEra})`).join(" · "));
console.log(fails ? `\n${fails} target(s) missed` : "\nall targets met");
process.exit(fails ? 1 : 0);
