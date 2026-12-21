// How good a team is, measured by playing it.
//
// A roster rating adds up players; the simulation plays them, under rules that suit some styles and eras better
// than others, and with the anchors that hold real teams to their records (lib/anchor.ts). So the order the
// Ladder uses, and the order a cup is seeded in, is taken from results.
//
//   the games   Every team meets OPPONENTS others drawn at random from the pool, four times each: on both courts
//               and under both teams' era rules. Those are neutral terms: no team is placed by rules it alone
//               never played under, and none gets its own for every game. A game counts for both teams in it,
//               so each ends with about 2,400 results.
//   power       The average margin, in points, moved so that it reads against an average real team: the real
//               season teams' numbers are set level, on average, with their real net ratings. "+13" is thirteen
//               points better than an average NBA team, for a real team and an invented one alike.
//   sim.home    What the team's own era's rules are worth to it. Against each opponent of another era it played
//               twice under its own rules and twice under theirs: this is the difference, so the opponents'
//               strength cancels out of it.
//   sim.off     Its offense and its defense, in points per 100 possessions beside the average game under the same
//   sim.def     rules. Points a game would not do: the eras are played at very different paces, and a team from a
//               slow one would read as unable to score. For defense, lower is better.
//   the rest    Its share of games won, its scoring and its opponents', and how it shoots and passes.
//
// Calculated, by simulation, at export time (scripts/export-league.ts); deterministic. A single game's margin
// strays about 14 points from the average, so power is good to about ±0.3: in the middle of the ladder, where 60
// teams sit within a point of each other, that is some fifteen rungs. It is exact about the simulation and only
// as good as the simulation about basketball: across eras there is no record to check it against.
//
// Not kept: how a team does against each era's teams beside what its strength predicts. It was measured and did
// not repeat (two halves of the schedule agreed at r = 0.33), so it was noise at this number of games.

import type { LeagueDef, SimRecord } from "./leagueDef";
import { RULE_SETS } from "./matchup";
import { hashSeed, rng, simulateGame, type BoxLine } from "./sim";
import type { Stint, Universe } from "./types";

const OPPONENTS = 300;
/** Games under each side's rules, against other eras, before `home` is given. */
const MIN_CROSS = 200;

/** Games simulated to measure a pool of `teams`. */
export const powerGames = (teams: number) => teams * OPPONENTS * 4;

export interface PowerReport {
  games: number;
  spread: number;
  /** points added so that power reads against an average real team */
  offset: number;
  /** how far the same measurement, made twice on half the games each, agrees with itself (correlation) */
  reliability: { power: number; home: number };
  top: string[];
}

interface Acc {
  n: number; sum: number; wins: number; pf: number; pa: number; fga: number; tpa: number; fgm: number; ast: number;
  mine: number; mineN: number; theirs: number; theirsN: number;
  /** by the rules a game was played under (RULE_SETS order): points for and against, and possessions */
  eraPf: number[]; eraPa: number[]; eraPoss: number[];
  /** the same sums over two halves of the schedule, to see how well the measurement repeats */
  half: { sum: number; n: number; mine: number; mineN: number; theirs: number; theirsN: number }[];
}

const corr = (a: number[], b: number[]) => {
  const n = a.length;
  if (n < 3) return 0;
  const ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n;
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < n; i++) { x += (a[i] - ma) * (b[i] - mb); y += (a[i] - ma) ** 2; z += (b[i] - mb) ** 2; }
  return y > 0 && z > 0 ? x / Math.sqrt(y * z) : 0;
};

/** Sets `power` and `sim` on every team of `def`, in place. */
export function measurePower(def: LeagueDef, U: Universe): PowerReport {
  const teams = def.teams;
  const rosters = new Map(teams.map((t) => [t.id, t.roster.map((id) => U.stintById.get(id)).filter((s): s is Stint => !!s)]));
  const rules = new Map(RULE_SETS.map((r) => [r.id, r]));
  const blank = (): Acc => ({
    n: 0, sum: 0, wins: 0, pf: 0, pa: 0, fga: 0, tpa: 0, fgm: 0, ast: 0, mine: 0, mineN: 0, theirs: 0, theirsN: 0,
    eraPf: RULE_SETS.map(() => 0), eraPa: RULE_SETS.map(() => 0), eraPoss: RULE_SETS.map(() => 0),
    half: [0, 1].map(() => ({ sum: 0, n: 0, mine: 0, mineN: 0, theirs: 0, theirsN: 0 })),
  });
  const acc = new Map(teams.map((t) => [t.id, blank()]));
  const tot = (box: BoxLine[], f: (b: BoxLine) => number) => box.reduce((s, b) => s + f(b), 0);

  /** One team's side of one game. `era` is whose rules it was played under; `h` is which half of the schedule. */
  const eraAt = new Map(RULE_SETS.map((r, i) => [r.id, i]));
  const note = (id: string, ownEra: string, oppEra: string, era: string, d: number, pf: number, pa: number, box: BoxLine[], h: number, poss: number) => {
    const a = acc.get(id)!, half = a.half[h];
    const e = eraAt.get(era)!;
    a.eraPf[e] += pf; a.eraPa[e] += pa; a.eraPoss[e] += poss;
    a.n++; a.sum += d; half.n++; half.sum += d;
    if (d > 0) a.wins++;
    a.pf += pf; a.pa += pa;
    a.fga += tot(box, (b) => b.fga); a.tpa += tot(box, (b) => b.tpa); a.fgm += tot(box, (b) => b.fgm); a.ast += tot(box, (b) => b.ast);
    if (ownEra !== oppEra) {
      if (era === ownEra) { a.mine += d; a.mineN++; half.mine += d; half.mineN++; } else { a.theirs += d; a.theirsN++; half.theirs += d; half.theirsN++; }
    }
  };

  for (const t of teams) {
    const r = rng(hashSeed("power", def.dataVersion, t.id));
    for (let k = 0; k < OPPONENTS; k++) {
      let opp = teams[Math.floor(r() * teams.length)];
      while (opp.id === t.id) opp = teams[Math.floor(r() * teams.length)];
      // the four neutral cells: at home or away, under this team's rules or the opponent's
      for (let cell = 0; cell < 4; cell++) {
        const atHome = cell % 2 === 0, era = (cell < 2 ? t : opp).homeEra;
        const [h, a] = atHome ? [t, opp] : [opp, t];
        const res = simulateGame(rosters.get(h.id)!, rosters.get(a.id)!, rules.get(era)!, hashSeed("power", def.dataVersion, t.id, k, cell), [h.edge ?? 0, a.edge ?? 0]);
        const d = res.scoreA - res.scoreB;
        note(h.id, h.homeEra, a.homeEra, era, d, res.scoreA, res.scoreB, res.boxA, k % 2, res.poss);
        note(a.id, a.homeEra, h.homeEra, era, -d, res.scoreB, res.scoreA, res.boxB, k % 2, res.poss);
      }
    }
  }

  const raw = new Map(teams.map((t) => [t.id, acc.get(t.id)!.sum / acc.get(t.id)!.n]));
  const real = teams.filter((t) => t.kind === "season" && t.real);
  const offset = real.length ? real.reduce((s, t) => s + (t.real!.net - raw.get(t.id)!), 0) / real.length : 0;
  // what a possession is worth, on average, under each set of rules: the yardstick for an offense and a defense
  const eraPpp = RULE_SETS.map((_, e) => {
    let pts = 0, poss = 0;
    for (const a of acc.values()) { pts += a.eraPf[e]; poss += a.eraPoss[e]; }
    return poss ? pts / poss : 1;
  });
  const one = (v: number) => Math.round(v * 10) / 10;
  const three = (v: number) => Math.round(v * 1000) / 1000;
  for (const t of teams) {
    const a = acc.get(t.id)!, p = raw.get(t.id)!;
    const sim: SimRecord = {
      w: a.wins, l: a.n - a.wins, win: three(a.wins / a.n), pf: one(a.pf / a.n), pa: one(a.pa / a.n),
      tpr: three(a.fga ? a.tpa / a.fga : 0), ast: three(a.fgm ? a.ast / a.fgm : 0),
      off: one(100 * RULE_SETS.reduce((s, _, e) => s + a.eraPf[e] - eraPpp[e] * a.eraPoss[e], 0) / Math.max(1, a.eraPoss.reduce((s, v) => s + v, 0))),
      def: one(100 * RULE_SETS.reduce((s, _, e) => s + a.eraPa[e] - eraPpp[e] * a.eraPoss[e], 0) / Math.max(1, a.eraPoss.reduce((s, v) => s + v, 0))),
      home: a.mineN >= MIN_CROSS && a.theirsN >= MIN_CROSS ? one(a.mine / a.mineN - a.theirs / a.theirsN) : null,
    };
    t.power = one(p + offset);
    t.sim = sim;
  }

  // split-half agreement: the same quantities from two halves of each team's schedule
  const halves = (f: (h: Acc["half"][number], t: (typeof teams)[number]) => number | null) => {
    const x: number[] = [], y: number[] = [];
    for (const t of teams) {
      const [h0, h1] = acc.get(t.id)!.half;
      const u = f(h0, t), v = f(h1, t);
      if (u != null && v != null) { x.push(u); y.push(v); }
    }
    return corr(x, y);
  };
  const reliability = {
    power: halves((h) => h.sum / h.n),
    home: halves((h) => (h.mineN >= MIN_CROSS / 2 && h.theirsN >= MIN_CROSS / 2 ? h.mine / h.mineN - h.theirs / h.theirsN : null)),
  };
  const mean = teams.reduce((s, t) => s + t.power!, 0) / teams.length;
  const spread = Math.sqrt(teams.reduce((s, t) => s + (t.power! - mean) ** 2, 0) / teams.length);
  const top = [...teams].sort((a, b) => b.power! - a.power!).slice(0, 8).map((t) => `${t.short} ${t.power! > 0 ? "+" : ""}${t.power}`);
  return { games: powerGames(teams.length), spread, offset, reliability, top };
}
