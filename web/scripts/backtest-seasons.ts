// Replays every real season and compares the standings with what happened: the one check of the simulation
// against real basketball. Each season's real teams (the twelve who played most, see seasonRoster) play a
// home-and-away round robin, REPS times, with the raw engine: no team anchors (lib/anchor.ts), because the
// anchors are fitted to the very records this compares against.
//   npx tsx scripts/backtest-seasons.ts [reps=6]
// Reads data/export/team_season.csv (written by pipeline/build.py) for the real records.
import { readFileSync } from "node:fs";
import { hydrate } from "../src/lib/data";
import { MIN_ROSTER, eraForSeason, homeEraOf, seasonRoster } from "../src/lib/leagueDef";
import { RULE_SETS } from "../src/lib/matchup";
import { hashSeed, simulateGame } from "../src/lib/sim";
import type { Stint } from "../src/lib/types";

const U = hydrate(JSON.parse(readFileSync(new URL("../public/data/universe.json", import.meta.url), "utf8")));
const REPS = Number(process.argv[2] ?? 6);
const csv = readFileSync(new URL("../../data/export/team_season.csv", import.meta.url), "utf8").trim().split("\n");
const head = csv[0].split(",");
const at = (n: string) => head.indexOf(n);
const real = new Map<string, { w: number; l: number; net: number | null }>();
for (const line of csv.slice(1)) {
  const c = line.split(",");
  const w = Number(c[at("wins")]), l = Number(c[at("losses")]);
  const net = c[at("o_rtg")] && c[at("d_rtg")] ? Number(c[at("o_rtg")]) - Number(c[at("d_rtg")]) : null;
  if (w + l >= 40) real.set(`${c[at("season")]}:${c[at("franchise_id")]}`, { w, l, net }); // a season still being played is left out
}

const byTeam = new Map<string, Stint[]>();
for (const s of U.stints) (byTeam.get(`${s.season}:${s.fr}`) ?? byTeam.set(`${s.season}:${s.fr}`, []).get(`${s.season}:${s.fr}`)!).push(s);
const bySeason = new Map<number, { key: string; roster: Stint[] }[]>();
for (const [key, stints] of byTeam) {
  const roster = seasonRoster(stints);
  if (roster.length < MIN_ROSTER || !real.has(key)) continue;
  const season = Number(key.split(":")[0]);
  (bySeason.get(season) ?? bySeason.set(season, []).get(season)!).push({ key, roster });
}

const mean = (x: number[]) => x.reduce((t, v) => t + v, 0) / x.length;
const sd = (x: number[]) => { const m = mean(x); return Math.sqrt(mean(x.map((v) => (v - m) ** 2))); };
const corr = (a: number[], b: number[]) => { const ma = mean(a), mb = mean(b); return mean(a.map((v, i) => (v - ma) * (b[i] - mb))) / (sd(a) * sd(b) || 1); };

interface Row { key: string; season: number; realP: number; simP: number; realNet: number | null; simMargin: number }
const rows: Row[] = [];
const t0 = performance.now();
let games = 0;
for (const [season, teams] of [...bySeason].sort((a, b) => a[0] - b[0])) {
  if (teams.length < 6) continue;
  const w = new Map(teams.map((t) => [t.key, 0])), n = new Map(teams.map((t) => [t.key, 0])), m = new Map(teams.map((t) => [t.key, 0]));
  for (const h of teams) for (const a of teams) {
    if (h === a) continue;
    const rs = RULE_SETS.find((x) => x.id === homeEraOf(h.roster))!;
    for (let k = 0; k < REPS; k++) {
      const g = simulateGame(h.roster, a.roster, rs, hashSeed("backtest", h.key, a.key, k));
      const d = g.scoreA - g.scoreB;
      w.set(d > 0 ? h.key : a.key, w.get(d > 0 ? h.key : a.key)! + 1);
      n.set(h.key, n.get(h.key)! + 1); n.set(a.key, n.get(a.key)! + 1);
      m.set(h.key, m.get(h.key)! + d); m.set(a.key, m.get(a.key)! - d);
      games++;
    }
  }
  for (const t of teams) {
    const r = real.get(t.key)!;
    rows.push({ key: t.key, season, realP: r.w / (r.w + r.l), simP: w.get(t.key)! / n.get(t.key)!, realNet: r.net, simMargin: m.get(t.key)! / n.get(t.key)! });
  }
}

/** correlation within seasons (each season centered on its own mean), so a league-wide shift cannot flatter it */
const report = (label: string, xs: Row[]) => {
  const seasons = [...new Set(xs.map((x) => x.season))];
  const rp: number[] = [], sp: number[] = [], rn: number[] = [], sm: number[] = [];
  for (const s of seasons) {
    const g = xs.filter((x) => x.season === s);
    const mr = mean(g.map((x) => x.realP)), ms = mean(g.map((x) => x.simP));
    g.forEach((x) => { rp.push(x.realP - mr); sp.push(x.simP - ms); });
    const gn = g.filter((x) => x.realNet != null);
    const mn = mean(gn.map((x) => x.realNet!)), mm = mean(gn.map((x) => x.simMargin));
    gn.forEach((x) => { rn.push(x.realNet! - mn); sm.push(x.simMargin - mm); });
  }
  const c = corr(sp, rp);
  const err = mean(sp.map((v, i) => Math.abs(v - rp[i]))) * 82;
  console.log(`${label.padEnd(22)} teams ${String(xs.length).padStart(4)}  win% corr ${c.toFixed(2)}  spread sim/real ${(sd(sp) / sd(rp)).toFixed(2)}  mean error ${err.toFixed(1)} wins/82` +
    (rn.length ? `  margin corr ${corr(sm, rn).toFixed(2)}  margin spread sim/real ${(sd(sm) / sd(rn)).toFixed(2)}` : ""));
  return c;
};
console.log(`${games.toLocaleString()} games, ${REPS} per pairing per venue, in ${((performance.now() - t0) / 1000).toFixed(0)}s\n`);
const all = report("all seasons", rows);
for (const era of RULE_SETS.map((r) => r.id)) report(`  ${era}`, rows.filter((x) => eraForSeason(x.season) === era));
const miss = [...rows].sort((a, b) => Math.abs(b.simP - b.realP) - Math.abs(a.simP - a.realP)).slice(0, 8);
console.log("\nfurthest from their real record:");
for (const x of miss) console.log(`  ${x.key.padEnd(10)} real ${(x.realP * 82).toFixed(0)} wins/82, simulated ${(x.simP * 82).toFixed(0)}`);
console.log(`\n${all >= 0.75 ? "ok  " : "WEAK"} simulated standings track real ones at r = ${all.toFixed(2)} (r² = ${(all * all).toFixed(2)}: the share of real differences between teams the engine explains)`);
