// Calibration report for the possession-v0 simulation over the All-Time League. Exit code 1 if any
// target is missed. The targets are plausibility bands drawn from NBA history, not a validation.
//   npx tsx scripts/sim-calibrate.ts [seasons=20]
import { readFileSync } from "node:fs";
import { hydrate } from "../src/lib/data";
import type { LeagueDef } from "../src/lib/leagueDef";
import { makeLeague, playGame, regularSchedule, REG_DAYS } from "../src/lib/league";

const U = hydrate(JSON.parse(readFileSync(new URL("../public/data/universe.json", import.meta.url), "utf8")));
const def = JSON.parse(readFileSync(new URL("../public/data/league.json", import.meta.url), "utf8")) as LeagueDef;
const L = makeLeague(def, U);
const N = Number(process.argv[2] ?? 20);

const pts: Record<string, number[]> = {};
const margins: number[] = [];
const marginsByEra: Record<string, number[]> = {};
let homeW = 0, games = 0, ot = 0;
const best: number[] = [], worst: number[] = [], sds: number[] = [];
const wins = new Map<string, number[]>();
const t0 = performance.now();
for (let season = 1; season <= N; season++) {
  const w = new Map(L.teams.map((t) => [t.id, 0]));
  for (let d = 0; d < REG_DAYS; d++) {
    for (const g of regularSchedule(L, season)[d]) {
      const p = playGame(L, g);
      (pts[g.era] ??= []).push(p.homeScore, p.awayScore);
      margins.push(p.homeScore - p.awayScore);
      (marginsByEra[g.era] ??= []).push(p.homeScore - p.awayScore);
      if (p.winner === g.home) homeW++;
      if (p.result.overtimes) ot++;
      games++;
      w.set(p.winner, w.get(p.winner)! + 1);
    }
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

console.log(`\n${games} games in ${(ms / 1000).toFixed(1)}s (${((ms / games) * 1000).toFixed(0)} µs/game)`);
console.log("\naverage wins by team:");
console.log([...wins].map(([id, v]) => [id, mean(v)] as const).sort((a, b) => b[1] - a[1]).map(([id, v]) => `${id} ${v.toFixed(1)} (${L.teamById.get(id)!.homeEra})`).join(" · "));
console.log(fails ? `\n${fails} target(s) missed` : "\nall targets met");
process.exit(fails ? 1 : 0);
