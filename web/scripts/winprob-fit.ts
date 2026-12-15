// Checks the forecast (lib/forecast.ts) and the live win probability built on it (lib/winprob.ts) against the
// engine: when they say 70%, does that side win about 70% of the time? Random pairings from the pool are played
// once each; the stated chance is read before tip-off and at five points in the game, and grouped into bands.
// Exit code 1 if any well-filled band is off by more than 6 points.
//   npx tsx scripts/winprob-fit.ts [games=1500]
import { readFileSync } from "node:fs";
import { hydrate } from "../src/lib/data";
import { scheduledOdds } from "../src/lib/forecast";
import type { LeagueDef } from "../src/lib/leagueDef";
import { exhibition, makeLeague } from "../src/lib/league";
import { REGULATION_SECONDS, hashSeed, rng } from "../src/lib/sim";
import { REVERT, winProb } from "../src/lib/winprob";

const U = hydrate(JSON.parse(readFileSync(new URL("../public/data/universe.json", import.meta.url), "utf8")));
const def = JSON.parse(readFileSync(new URL("../public/data/pool.json", import.meta.url), "utf8")) as LeagueDef;
const L = makeLeague(def, U);
const N = Number(process.argv[2] ?? 1500);
const r = rng(hashSeed("winprob-fit"));
const MARKS = [0, 720, 1440, 2160, 2520, 2760]; // tip-off, end of each quarter, 6:00 and 2:00 left
const label = ["tip-off", "after 1", "half", "after 3", "6:00 left", "2:00 left"];
const stated: number[][] = MARKS.map(() => []), won: number[][] = MARKS.map(() => []);
// for refitting REVERT: the Brier score of the in-game marks under each candidate pull
const GRID = [0, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1, 1.3];
const brierAt = GRID.map(() => 0);
let marks = 0;
const sds: number[] = [];
const t0 = performance.now();
for (let i = 0; i < N; i++) {
  const h = L.teams[Math.floor(r() * L.teams.length)];
  let a = h;
  while (a === h) a = L.teams[Math.floor(r() * L.teams.length)];
  const pre = scheduledOdds(L, h.id, a.id);
  sds.push(pre.sd);
  const g = exhibition(L, h.id, a.id, hashSeed("fit", i), { id: `fit-${i}`, tip: 0, end: 1 });
  const homeWon = g.homeScore > g.awayScore ? 1 : 0;
  MARKS.forEach((t, k) => {
    let margin = 0;
    for (const e of g.result.events) {
      if (e.t > t) break;
      margin = e.home - e.away;
    }
    stated[k].push(winProb(margin, REGULATION_SECONDS - t, pre.margin, pre.sd));
    if (k > 0) {
      GRID.forEach((th, j) => (brierAt[j] += (winProb(margin, REGULATION_SECONDS - t, pre.margin, pre.sd, th) - homeWon) ** 2));
      marks++;
    }
    won[k].push(homeWon);
  });
}
const mean = (v: number[]) => v.reduce((t, x) => t + x, 0) / v.length;
console.log(`${N} games, each pairing forecast from 400 simulated games, in ${((performance.now() - t0) / 1000).toFixed(0)}s · forecast spread of a final margin: ${mean(sds).toFixed(1)} points on average\n`);
let worst = 0;
console.log("stated chance for the home team →  share of those games it won (games in band)");
MARKS.forEach((_, k) => {
  const cells: string[] = [];
  for (let b = 0; b < 5; b++) {
    const ix = stated[k].map((p, i) => i).filter((i) => stated[k][i] >= b * 0.2 && (b === 4 ? stated[k][i] <= 1 : stated[k][i] < (b + 1) * 0.2));
    if (!ix.length) { cells.push("      —      "); continue; }
    const s = mean(ix.map((i) => stated[k][i])), w = mean(ix.map((i) => won[k][i]));
    if (ix.length >= 80) worst = Math.max(worst, Math.abs(s - w));
    cells.push(`${(s * 100).toFixed(0).padStart(3)}→${(w * 100).toFixed(0).padStart(3)}% (${String(ix.length).padStart(4)})`);
  }
  const brier = mean(stated[k].map((p, i) => (p - won[k][i]) ** 2));
  console.log(`  ${label[k].padEnd(10)} ${cells.join("  ")}   Brier ${brier.toFixed(3)}`);
});
const best = GRID[brierAt.indexOf(Math.min(...brierAt))];
console.log(`\npull toward level (REVERT): in-game Brier ${GRID.map((th, j) => `${th}: ${(brierAt[j] / marks).toFixed(4)}`).join(" · ")}`);
console.log(`  best ${best}; lib/winprob.ts uses ${REVERT}${best !== REVERT ? " — consider updating it" : ""}`);
const ok = worst <= 0.06;
console.log(`\n${ok ? "ok  " : "MISS"} largest gap between stated and actual in a band of 80+ games: ${(worst * 100).toFixed(1)} points (target ≤ 6)`);
process.exit(ok ? 0 : 1);
