// possession-v0: an exhibition basketball simulation over estimated, era-relative attributes.
// UNVALIDATED. It is tuned so scores, home edge and win spreads look like the NBA (scripts/sim-calibrate.ts),
// not backtested against real results. Every result it produces is labelled as such in the UI.
//
// A game is a pure function of (home roster, away roster, rule set, seed): same inputs, same box score.
// The home team's era sets pace, three-point volume and how much each skill matters (RULE_SETS emphasis).

import type { AttrKey, Position, Stint } from "./types";
import type { RuleSetEra, SimulationResult } from "./matchup";

export const SIM_ENGINE_ID = "possession-v0";

// ---------------------------------------------------------------- deterministic randomness
/** 32-bit string hash (FNV-1a), for turning ids into seeds. */
export function hashSeed(...parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  for (const ch of parts.join("|")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rand = ReturnType<typeof rng>;
const normal = (r: Rand) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// ---------------------------------------------------------------- era environment
interface EraEnv {
  pace: number; // possessions per team per 48 minutes
  threeShare: number; // league-average share of shots from three
  two: number; // league-average 2P%
  three: number; // league-average 3P%
  oreb: number; // offensive rebound rate on a miss
  tov: number; // turnover rate per possession
  ast: number; // share of made shots assisted
}
const ERA_ENV: Record<string, EraEnv> = {
  pre3: { pace: 118, threeShare: 0, two: 0.44, three: 0, oreb: 0.31, tov: 0.155, ast: 0.55 },
  handcheck: { pace: 101, threeShare: 0.07, two: 0.475, three: 0.3, oreb: 0.32, tov: 0.145, ast: 0.6 },
  iso: { pace: 92, threeShare: 0.17, two: 0.445, three: 0.33, oreb: 0.3, tov: 0.14, ast: 0.6 },
  freedom: { pace: 99, threeShare: 0.36, two: 0.48, three: 0.335, oreb: 0.25, tov: 0.13, ast: 0.6 },
};

// ---------------------------------------------------------------- tuning (see scripts/sim-calibrate.ts)
export const SIM_TUNING = {
  scoT: 0.034, // 2P% per sd of the shooter's scoring
  shoT: 0.042, // 3P% per sd of the shooter's shooting
  defT: 0.026, // FG% allowed per sd of on-court defense
  rimT: 0.018, // 2P% allowed per sd of on-court rim protection
  rebT: 0.04, // offensive-rebound rate per sd of rebounding difference
  plaT: 0.14, // log turnover rate per sd of playmaking difference
  home: 0.017, // FG% boost at home (about +3 points a game)
  form: 0.006, // per-team, per-game form noise on FG% (sd)
  paceSd: 3,
  usgPow: 1, // shot share against usage rate: 1 = in proportion
  scoShare: 0.22, // shot share per sd of scoring, for seasons before usage was recorded
  rubber: 0.0017, // FG% per point of lead, against the leader (garbage time, comeback urgency)
};

const NULL_ATTR = 60;
const z = (s: Stint, k: AttrKey) => ((s.A[k] ?? NULL_ATTR) - 60) / 9;
const avg = (xs: number[]) => xs.reduce((t, v) => t + v, 0) / xs.length;

// ---------------------------------------------------------------- rotation
// A game is sixteen three-minute stints (and one of five for each overtime). Before each, a coach picks the five:
//
//   minutes     Every man has a share of the 240 to get through, from what he really played (planMinutes): a
//               starter who played 42 a night plays more than one who played 30, and a real sixth man gets a
//               sixth man's minutes. Whoever is furthest behind his share at a position goes in.
//   the game    Inside the last six minutes of a game within twelve points, and in overtime, the starters are on.
//               A rout in the fourth quarter (22 points, or 30 from late in the third) empties both benches.
//   fouls       Two fouls in the first quarter, three by half-time, four in the third or five before the last six
//               minutes sits a man down until the next of those marks; the sixth puts him out.
//
// Each reserve stands in at the positions nearest his own. The fives a game was played with are part of its result
// (GameResult.fives): they are no longer the same for every game a roster plays.
export const STINT_MINUTES = 3;
export const STINTS = 16;
const POS_I: Record<Position, number> = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };
const FOUL_OUT = 6;
/** Fouls that sit a man down until stint `seg` is reached. */
const foulLimit = (seg: number) => (seg < 4 ? 2 : seg < 8 ? 3 : seg < 12 ? 4 : seg < 14 ? 5 : FOUL_OUT);
const CLOSE_MARGIN = 12;

/**
 * The minutes each man of a roster is meant to play, in roster order (starters first): what he really played,
 * fitted to the 240 a team has. Starters keep between 28 and 42; the first five reserves share the rest in
 * proportion to their own real minutes, each a little less than the one before; anyone past the tenth man plays
 * only when a game is out of reach.
 */
export function planMinutes(roster: Stint[]): number[] {
  const starters = roster.slice(0, 5).map((s) => clamp(s.mpg ?? 34, 28, 42));
  const bench = roster.slice(5, 10).map((s, i) => clamp(s.mpg ?? 16, 8, 30) * Math.pow(0.85, i));
  let st = starters.reduce((t, v) => t + v, 0);
  const total = 48 * Math.min(5, roster.length);
  const room = bench.length ? 12 * bench.length : 0; // a bench is owed at least a dozen minutes a man
  if (!bench.length) return roster.map((_, i) => (i < 5 ? 48 : 0));
  if (st > total - room) { const k = (total - room) / st; starters.forEach((v, i) => (starters[i] = v * k)); st = total - room; }
  const bt = bench.reduce((t, v) => t + v, 0);
  const left = total - st;
  // reserves take what the starters leave; if that is more than a reserve can carry, the starters take it back
  const share = bench.map((v) => Math.min(30, (v / bt) * left));
  const spare = left - share.reduce((t, v) => t + v, 0);
  if (spare > 0) starters.forEach((v, i) => (starters[i] = Math.min(46, v + spare / 5)));
  return roster.map((_, i) => (i < 5 ? starters[i] : i < 10 ? share[i - 5] : 0));
}

/** Why a man came off: his fouls, a rest, a game out of reach, or the starters coming back to close it. */
export type SubWhy = "fouls" | "rest" | "rout" | "close";
export interface Change { seg: number; side: 0 | 1; in: string; out: string; why: SubWhy; fouls?: number }

// ---------------------------------------------------------------- game
export interface BoxLine {
  id: string; // stint id
  min: number;
  pts: number;
  reb: number;
  ast: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
  tov: number;
  /** personal fouls */
  pf: number;
}
/** One scoring possession, in order. The game's story (lib/story.ts) and its flow line are built from these. */
export interface GameEvent {
  /** game seconds elapsed (regulation is 0-2880; each overtime adds 300) */
  t: number;
  /** 0 = home scored, 1 = away scored */
  side: 0 | 1;
  /** scorer's stint id */
  by: string;
  pts: number;
  kind: "two" | "three" | "ft";
  /** assisting player's stint id */
  ast?: string;
  /** running score after this play */
  home: number;
  away: number;
}
/** Everything that happens, in order: every shot, made or missed, every pair of free throws and every turnover.
 *  The scoring log above is the subset that changes the score; this is what the floor view plays back. */
export interface Play {
  t: number;
  /** the team with the ball: 0 = home, 1 = away */
  side: 0 | 1;
  /** which stint of the game (0-15, then one for each overtime): the fives on the floor are result.fives[side][seg] */
  seg: number;
  /** the player's slot (0-4) in that five */
  slot: number;
  kind: "two" | "three" | "ft" | "miss2" | "miss3" | "tov";
  by: string;
  /** points scored on the play (free throws: 0, 1 or 2) */
  pts: number;
  ast?: string;
  /** who rebounded a miss, and whether it was the offense */
  reb?: string;
  oreb?: boolean;
  /** running score after this play */
  home: number;
  away: number;
}
export const REGULATION_SECONDS = 2880;
export const OT_SECONDS = 300;

export interface GameResult extends SimulationResult {
  /** a = home, b = away */
  quarters: [number[], number[]];
  /** every scoring possession, chronological */
  events: GameEvent[];
  /** every shot, free-throw trip and turnover, chronological */
  plays: Play[];
  overtimes: number;
  boxA: BoxLine[];
  boxB: BoxLine[];
  ruleSet: string;
  /** the five each side had on the floor in each stint, as stint ids: [home, away], indexed by Play.seg */
  fives: [string[][], string[][]];
  /** every substitution, in order */
  changes: Change[];
  /** trips down the floor each side had, overtime included */
  poss: number;
}

/** A game's fives as stints: [home, away] by stint, from the two rosters it was played with. */
export function lineupsOf(result: GameResult, home: Stint[], away: Stint[]): [Stint[][], Stint[][]] {
  const of = (ids: string[][], roster: Stint[]) => { const by = new Map(roster.map((s) => [s.id, s])); return ids.map((five) => five.map((id) => by.get(id)!)); };
  return [of(result.fives[0], home), of(result.fives[1], away)];
}

/** One on-court five, with everything a possession needs precomputed (a game has 8 segments per side). */
interface Unit {
  lines: BoxLine[];
  zSco: number[];
  zSho: number[];
  ft: number[];
  /** the share of each man's real shots that were threes (-1: not recorded, so his shooting rating stands in), and the league's share in his own era */
  three: number[];
  threeEra: number[];
  /** the chance a shot of his ends in two free throws, from how often he really got to the line */
  foul: number[];
  shootW: number[];
  shootT: number;
  tovW: number[];
  tovT: number;
  rebW: number[];
  rebT: number;
  astW: number[];
  astT: number;
  /** each man's pull on his team's fouls: what he really committed a minute */
  pfW: number[];
  pfT: number;
  def: number; // average defense
  rim: number; // half best rim protector, half average
  reb: number; // average rebounding
  pla: number; // half best playmaker, half average
}

interface Side {
  roster: Stint[];
  /** the five on the floor now, and what a possession needs of them */
  five: Stint[];
  unit: Unit;
  units: Map<string, Unit>;
  /** every five so far, by stint, as stint ids */
  fives: string[][];
  /** per man, in roster order: the minutes he is owed, his box line, and the position he plays (0 = PG) */
  plan: number[];
  lines: BoxLine[];
  slots: number[];
  /** who is on the floor, as roster indices */
  on: number[];
  box: Map<string, BoxLine>;
  form: number;
  /** a real team's anchor (lib/anchor.ts): half is added to its own FG%, half taken from its opponent's */
  edge: number;
}

const newLine = (s: Stint): BoxLine => ({ id: s.id, min: 0, pts: 0, reb: 0, ast: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, tov: 0, pf: 0 });
const sum = (xs: number[]) => xs.reduce((t, v) => t + v, 0);

/**
 * A player's pull on his team's shots. Usage rate already is the share of possessions a player ends, so where it
 * was recorded (1977-78 on) it is used as it stands; before that, the scoring rating stands in for it.
 * Calibrated on real season teams (scripts/sim-calibrate.ts): simulated scoring must track real scoring.
 */
export const shotShare = (s: Stint) =>
  s.usg != null ? Math.pow(s.usg / 20, SIM_TUNING.usgPow) : clamp(Math.exp(SIM_TUNING.scoShare * z(s, "sco")), 0.5, MAX_SHARE);
/** the stand-in may not exceed a 35% usage rate: the highest ratings of the 1950s otherwise took two shots in five */
const MAX_SHARE = 1.75;

/** The rule era a season was played in (the same spans as lib/leagueDef.ts eraForSeason). */
const eraOf = (season: number) => (season < 1980 ? "pre3" : season < 1995 ? "handcheck" : season < 2005 ? "iso" : "freedom");
/** Free-throw attempts per field-goal attempt across the league's history, near enough: what FOUL_RATE stands for. */
const LEAGUE_FTR = 0.3;
const FOUL_RATE = 0.1;
/** How far a player's taste for the three may grow under rules with more of it than his own time had. */
const THREE_GROWTH = 2.5;

/**
 * How often a man shoots the three, as he really did: the share of his own attempts that were threes. Before the
 * line (1979-80) nobody took one, and under any rules such a player still takes none. A season since then with
 * nothing recorded falls back on the shooting rating (-1).
 */
const threeRate = (s: Stint) => (s.season < 1980 ? 0 : s.fg3a != null && s.fga ? clamp(s.fg3a / s.fga, 0, 0.9) : -1);
/** How often a shot of his draws two free throws: the flat rate, scaled by how often he really got to the line. */
const foulRate = (s: Stint) => (s.fta != null && s.fga ? clamp(FOUL_RATE * (s.fta / s.fga / LEAGUE_FTR), 0.03, 0.24) : FOUL_RATE);

function makeUnit(five: Stint[], box: Map<string, BoxLine>): Unit {
  const zs = (k: AttrKey) => five.map((s) => z(s, k));
  const pla = zs("pla"), reb = zs("reb"), rim = zs("rim");
  const shootW = five.map((s) => shotShare(s));
  const tovW = five.map((s) => (s.usg ?? 18) * Math.exp(0.3 * z(s, "pla")));
  const rebW = reb.map((v) => Math.exp(0.6 * v));
  const astW = pla.map((v) => Math.exp(0.7 * v));
  const pfW = five.map((s) => (s.pf ?? 2.5) / Math.max(10, s.mpg ?? 24));
  return {
    lines: five.map((s) => box.get(s.id)!),
    zSco: zs("sco"),
    zSho: zs("sho"),
    ft: five.map((s) => clamp((s.ftp ?? 0.72) * 0.6 + (0.74 + 0.03 * z(s, "sho")) * 0.4, 0.4, 0.95)),
    three: five.map(threeRate),
    threeEra: five.map((s) => ERA_ENV[eraOf(s.season)].threeShare),
    foul: five.map(foulRate),
    shootW, shootT: sum(shootW), tovW, tovT: sum(tovW), rebW, rebT: sum(rebW), astW, astT: sum(astW), pfW, pfT: sum(pfW),
    def: avg(zs("def")),
    rim: 0.5 * Math.max(...rim) + 0.5 * avg(rim),
    reb: avg(reb),
    pla: 0.5 * Math.max(...pla) + 0.5 * avg(pla),
  };
}

function side(roster: Stint[], r: Rand, edge: number): Side {
  const lines = roster.map(newLine);
  const box = new Map(lines.map((l) => [l.id, l]));
  const five = roster.slice(0, 5);
  return {
    roster, five, unit: makeUnit(five, box), units: new Map(), fives: [], plan: planMinutes(roster), lines,
    slots: roster.map((s, i) => (i < 5 ? i : s.pos ? POS_I[s.pos] : 2)), on: [], box, form: normal(r) * SIM_TUNING.form, edge,
  };
}

/** Minutes a man already on the floor is allowed to run ahead of his share before he is brought off. */
const STAY_ON = 3;

/**
 * Put a side's five on the floor for stint `seg` (see the rotation notes above) and credit the minutes. `margin`
 * is this side's lead. Returns who came off for whom.
 */
function sendOut(sd: Side, sideIdx: 0 | 1, seg: number, margin: number, overtime: boolean): Change[] {
  const { roster, lines, plan, slots } = sd;
  const n = roster.length, minutes = overtime ? 5 : STINT_MINUTES;
  const limit = overtime ? FOUL_OUT : foulLimit(seg);
  const close = overtime || (seg >= STINTS - 2 && Math.abs(margin) <= CLOSE_MARGIN);
  const rout = !overtime && !close && ((seg >= 12 && Math.abs(margin) >= 22) || (seg >= 10 && Math.abs(margin) >= 30));
  const due = Math.min(1, ((seg + 1) * STINT_MINUTES) / 48);
  const opening = seg === 0 || seg === 8; // each half starts with the starters
  const was = sd.on;
  // how far a man is behind the minutes he is owed by the end of this stint; a man on the floor stays a while longer
  const need = (i: number) =>
    rout ? (i < 5 ? -100 : 20) - lines[i].min
    : plan[i] * due - lines[i].min + (was.includes(i) ? STAY_ON : 0) + (close && i < 5 ? 100 : 0);
  const on: number[] = [];
  for (let j = 0; j < 5 && j < n; j++) {
    const stOk = lines[j].pf < limit;
    let pick = -1, best = -Infinity;
    if (stOk) { pick = j; best = opening ? Infinity : need(j); }
    if (!opening || !stOk) {
      // a reserve at the position, or one away; failing that, two away
      for (const reach of [1, 2]) {
        let found = false;
        for (let b = 5; b < n; b++) {
          if (on.includes(b) || lines[b].pf >= limit || Math.abs(slots[b] - j) > reach || (!rout && plan[b] <= 0)) continue;
          found = true;
          const v = need(b);
          if (v > best) { best = v; pick = b; }
        }
        if (found) break;
      }
    }
    if (pick < 0) {
      // nobody free at the position: anyone left who has not fouled out, then the starter with his fouls
      for (let b = 5; b < n && pick < 0; b++) if (!on.includes(b) && lines[b].pf < FOUL_OUT) pick = b;
      if (pick < 0) pick = j;
    }
    on.push(pick);
  }
  const changes: Change[] = [];
  if (sd.fives.length) {
    for (let j = 0; j < on.length; j++) {
      const o = was[j];
      if (o === on[j] || on.includes(o)) continue;
      const f = lines[o].pf;
      changes.push({ seg, side: sideIdx, in: roster[on[j]].id, out: roster[o].id, why: f >= limit ? "fouls" : rout ? "rout" : close ? "close" : "rest", ...(f >= limit ? { fouls: f } : {}) });
    }
  }
  let key = 0;
  for (const i of on) { lines[i].min += minutes; key |= 1 << i; }
  // a five is found again by who is in it and in which order (rosters have at most a dozen men)
  const id = `${key}:${on.join("")}`;
  const five = on.map((i) => roster[i]);
  let unit = sd.units.get(id);
  if (!unit) sd.units.set(id, (unit = makeUnit(five, sd.box)));
  sd.on = on;
  sd.five = five;
  sd.unit = unit;
  sd.fives.push(five.map((s) => s.id));
  return changes;
}

/** Charge a personal foul to one of a five, by how often each really fouled; a man with six has no more to give. */
function charge(u: Unit, r: Rand): void {
  let i = draw(r, u.pfW, u.pfT);
  if (u.lines[i].pf >= FOUL_OUT) i = u.lines.findIndex((l) => l.pf < FOUL_OUT);
  if (i >= 0) u.lines[i].pf++;
}
/** The chance a possession brings a foul that is not on a shot: with the shooting fouls, about a real game's worth. */
const LOOSE_FOUL = 0.125;

/** Index drawn in proportion to `w` (total `t`), optionally skipping one index. */
function draw(r: Rand, w: number[], t: number, skip = -1): number {
  let u = r() * (skip >= 0 ? t - w[skip] : t);
  for (let i = 0; i < w.length; i++) {
    if (i === skip) continue;
    u -= w[i];
    if (u <= 0) return i;
  }
  return skip === w.length - 1 ? w.length - 2 : w.length - 1;
}

interface Poss { pts: number; dreb: boolean; by?: string; kind?: GameEvent["kind"]; ast?: string }
type Sub = Pick<Play, "kind" | "by" | "slot" | "pts" | "ast" | "reb" | "oreb">;
/** One possession: points scored (and by whom), and whether it ended in a defensive rebound (credited by the caller). */
function possession(off: Unit, def: Unit, form: number, env: EraEnv, em: Record<string, number>, home: boolean, lead: number, r: Rand, subs: Sub[]): Poss {
  const T = SIM_TUNING;
  const pTov = clamp(env.tov * Math.exp(-T.plaT * off.pla * em.pla + T.plaT * 0.6 * def.def * em.def), 0.06, 0.25);
  const boost = (home ? T.home : 0) + form - T.rubber * clamp(lead, -25, 25);

  if (r() < LOOSE_FOUL) charge(def, r);
  if (r() < pTov) {
    const slot = draw(r, off.tovW, off.tovT);
    off.lines[slot].tov++;
    subs.push({ kind: "tov", by: off.lines[slot].id, slot, pts: 0 });
    return { pts: 0, dreb: false };
  }
  let pts = 0;
  for (let attempt = 0; attempt < 4; attempt++) {
    const i = draw(r, off.shootW, off.shootT);
    const line = off.lines[i];
    // shooting foul: two free throws, as often as this man really got to the line
    if (r() < off.foul[i]) {
      charge(def, r);
      for (let k = 0; k < 2; k++) {
        line.fta++;
        if (r() < off.ft[i]) { line.ftm++; line.pts++; pts++; }
      }
      subs.push({ kind: "ft", by: line.id, slot: i, pts });
      return { pts, dreb: false, by: line.id, kind: "ft" };
    }
    // a three as often as he really took one, scaled by how much more or less of it these rules have than his own
    // time had (a shooter of the 1980s takes more today, but only so many more); with no record, by his shooting
    const own = off.three[i];
    const pThree = env.threeShare === 0 ? 0
      : own < 0 ? clamp(env.threeShare * Math.exp(0.55 * off.zSho[i]), 0, 0.75)
      : clamp(own * Math.min(THREE_GROWTH, env.threeShare / off.threeEra[i]), 0, 0.85);
    const three = r() < pThree;
    const pMake = three
      ? clamp(env.three + T.shoT * off.zSho[i] * em.sho - T.defT * 0.7 * def.def * em.def + boost, 0.15, 0.55)
      : clamp(env.two + T.scoT * off.zSco[i] * em.sco + 0.006 * off.zSho[i] - T.defT * def.def * em.def - T.rimT * def.rim * em.rim + boost, 0.3, 0.7);
    line.fga++;
    if (three) line.tpa++;
    if (r() < pMake) {
      const v = three ? 3 : 2;
      line.fgm++;
      if (three) line.tpm++;
      line.pts += v;
      pts += v;
      let ast: string | undefined;
      if (r() < env.ast) {
        const a = off.lines[draw(r, off.astW, off.astT, i)];
        a.ast++;
        ast = a.id;
      }
      subs.push({ kind: three ? "three" : "two", by: line.id, slot: i, pts: v, ast });
      return { pts, dreb: false, by: line.id, kind: three ? "three" : "two", ast };
    }
    // miss: rebound
    const pOreb = clamp(env.oreb + T.rebT * (off.reb - def.reb) * em.reb, 0.12, 0.45);
    const miss: Sub = { kind: three ? "miss3" : "miss2", by: line.id, slot: i, pts: 0 };
    subs.push(miss);
    if (r() < pOreb) {
      const o = off.lines[draw(r, off.rebW, off.rebT)];
      o.reb++;
      miss.reb = o.id;
      miss.oreb = true;
      continue;
    }
    return { pts, dreb: true };
  }
  return { pts, dreb: false }; // fourth straight offensive rebound: possession ends (shot-clock violation)
}

/** `edges`: each side's team anchor in FG% (see lib/anchor.ts); zero for any team that never played together. */
export function simulateGame(home: Stint[], away: Stint[], rs: RuleSetEra, seed: number, edges: [number, number] = [0, 0]): GameResult {
  const r = rng(seed);
  const env = ERA_ENV[rs.id] ?? ERA_ENV.freedom;
  const H = side(home, r, edges[0]);
  const A = side(away, r, edges[1]);
  const poss = Math.max(70, Math.round(env.pace + normal(r) * SIM_TUNING.paceSd));
  const qa = [0, 0, 0, 0];
  const qb = [0, 0, 0, 0];
  let sa = 0;
  let sb = 0;
  const em: Record<string, number> = {};
  for (const k of ["sco", "sho", "pla", "reb", "def", "rim"] as AttrKey[]) em[k] = rs.emphasis[k] ?? 1;
  const events: GameEvent[] = [];
  // `t` is derived from the possession index, never from the random stream, so logging changes no result
  const plays: Play[] = [];
  /** `span`: game seconds one trip down the floor takes, for spacing the shots within a possession */
  const run = (offSide: Side, defSide: Side, seg: number, isHome: boolean, t: number, span: number) => {
    const def = defSide.unit;
    const subs: Sub[] = [];
    const p = possession(offSide.unit, def, offSide.form + (offSide.edge - defSide.edge) / 2, env, em, isHome, isHome ? sa - sb : sb - sa, r, subs);
    if (p.dreb) {
      const d = def.lines[draw(r, def.rebW, def.rebT)];
      d.reb++;
      if (subs.length) subs[subs.length - 1].reb = d.id;
    }
    subs.forEach((x, k) => {
      const last = k === subs.length - 1;
      plays.push({
        ...x, t: Math.round(t - (subs.length - 1 - k) * span * 0.22), side: isHome ? 0 : 1, seg,
        home: sa + (isHome && last ? p.pts : 0), away: sb + (!isHome && last ? p.pts : 0),
      });
    });
    if (p.pts > 0 && p.by && p.kind)
      events.push({ t: Math.round(t), side: isHome ? 0 : 1, by: p.by, pts: p.pts, kind: p.kind, ast: p.ast, home: sa + (isHome ? p.pts : 0), away: sb + (isHome ? 0 : p.pts) });
    return p.pts;
  };
  const changes: Change[] = [];
  let on = -1;
  for (let i = 0; i < poss; i++) {
    const seg = Math.min(STINTS - 1, Math.floor((i / poss) * STINTS));
    if (seg !== on) {
      changes.push(...sendOut(H, 0, seg, sa - sb, false), ...sendOut(A, 1, seg, sb - sa, false));
      on = seg;
    }
    const q = Math.floor(seg / 4);
    const pa = run(H, A, seg, true, ((i + 0.45) / poss) * REGULATION_SECONDS, REGULATION_SECONDS / poss / 2);
    qa[q] += pa;
    sa += pa;
    const pb = run(A, H, seg, false, ((i + 0.95) / poss) * REGULATION_SECONDS, REGULATION_SECONDS / poss / 2);
    qb[q] += pb;
    sb += pb;
  }
  let overtimes = 0;
  while (sa === sb && overtimes < 6) {
    overtimes++;
    const otPoss = Math.round(poss * 5 / 48);
    let oa = 0;
    let ob = 0;
    const t0 = REGULATION_SECONDS + (overtimes - 1) * OT_SECONDS;
    on = STINTS - 1 + overtimes;
    changes.push(...sendOut(H, 0, on, 0, true), ...sendOut(A, 1, on, 0, true));
    for (let i = 0; i < otPoss; i++) {
      const pa = run(H, A, on, true, t0 + ((i + 0.45) / otPoss) * OT_SECONDS, OT_SECONDS / otPoss / 2);
      oa += pa;
      sa += pa;
      const pb = run(A, H, on, false, t0 + ((i + 0.95) / otPoss) * OT_SECONDS, OT_SECONDS / otPoss / 2);
      ob += pb;
      sb += pb;
    }
    qa.push(oa);
    qb.push(ob);
  }
  if (sa === sb) {
    // six overtimes without a winner: home free throw (vanishingly rare)
    sa += 1;
    events.push({ t: REGULATION_SECONDS + overtimes * OT_SECONDS, side: 0, by: H.roster[0].id, pts: 1, kind: "ft", home: sa, away: sb });
    plays.push({ t: REGULATION_SECONDS + overtimes * OT_SECONDS, side: 0, seg: on, slot: 0, by: H.five[0].id, pts: 1, kind: "ft", home: sa, away: sb });
  }
  const order = (sd: Side) => sd.roster.map((s) => sd.box.get(s.id)!).filter((l) => l.min > 0);
  return {
    scoreA: sa,
    scoreB: sb,
    method: SIM_ENGINE_ID,
    validation: "unvalidated",
    quarters: [qa, qb],
    events,
    plays,
    overtimes,
    boxA: order(H),
    boxB: order(A),
    ruleSet: rs.id,
    fives: [H.fives, A.fives],
    changes,
    poss: poss + overtimes * Math.round(poss * 5 / 48),
  };
}

