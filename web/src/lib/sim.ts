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
// Ten-man rotation. Eight six-minute segments: starters play segments 0, 3, 4 and 7 (opening and closing
// each half) plus two of the four middle segments; the bench fills the rest, each reserve replacing the
// starter whose listed position is closest. Starters 36 min, reserves 18/12/12/12/6: 240 minutes.
const BENCH_SEGMENTS = [3, 2, 2, 2, 1];
const MIDDLE = [1, 2, 5, 6];
const POS_I: Record<Position, number> = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };

export function rotation(roster: Stint[]): Stint[][] {
  const starters = roster.slice(0, 5);
  const bench = roster.slice(5, 10);
  const lineups = Array.from({ length: 8 }, () => [...starters]);
  const rest = new Map(starters.map((s) => [s.id, 2]));
  const benchCount = [0, 0, 0, 0, 0, 0, 0, 0];
  bench.forEach((b, bi) => {
    const want = BENCH_SEGMENTS[bi] ?? 0;
    const bp = b.pos ? POS_I[b.pos] : 2;
    for (let n = 0; n < want; n++) {
      // the middle segment with the fewest reserves so far that this player isn't already in
      const segs = MIDDLE.filter((g) => !lineups[g].includes(b)).sort((x, y) => benchCount[x] - benchCount[y] || x - y);
      let done = false;
      for (const g of segs) {
        const out = lineups[g]
          .map((s, slot) => ({ s, slot }))
          .filter(({ s }) => (rest.get(s.id) ?? 0) > 0)
          .sort((x, y) => Math.abs((x.s.pos ? POS_I[x.s.pos] : x.slot) - bp) - Math.abs((y.s.pos ? POS_I[y.s.pos] : y.slot) - bp) || x.slot - y.slot)[0];
        if (!out) continue;
        lineups[g][out.slot] = b;
        rest.set(out.s.id, rest.get(out.s.id)! - 1);
        benchCount[g]++;
        done = true;
        break;
      }
      if (!done) break;
    }
  });
  return lineups;
}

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
  /** rotation segment (0-7): the on-court fives are rotation(roster)[seg] for each side */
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
}

/** One on-court five, with everything a possession needs precomputed (a game has 8 segments per side). */
interface Unit {
  lines: BoxLine[];
  zSco: number[];
  zSho: number[];
  ft: number[];
  shootW: number[];
  shootT: number;
  tovW: number[];
  tovT: number;
  rebW: number[];
  rebT: number;
  astW: number[];
  astT: number;
  def: number; // average defense
  rim: number; // half best rim protector, half average
  reb: number; // average rebounding
  pla: number; // half best playmaker, half average
}

interface Side {
  roster: Stint[];
  units: Unit[];
  box: Map<string, BoxLine>;
  form: number;
  /** a real team's anchor (lib/anchor.ts): half is added to its own FG%, half taken from its opponent's */
  edge: number;
}

const newLine = (s: Stint): BoxLine => ({ id: s.id, min: 0, pts: 0, reb: 0, ast: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, tov: 0 });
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

function makeUnit(five: Stint[], box: Map<string, BoxLine>): Unit {
  const zs = (k: AttrKey) => five.map((s) => z(s, k));
  const pla = zs("pla"), reb = zs("reb"), rim = zs("rim");
  const shootW = five.map((s) => shotShare(s));
  const tovW = five.map((s) => (s.usg ?? 18) * Math.exp(0.3 * z(s, "pla")));
  const rebW = reb.map((v) => Math.exp(0.6 * v));
  const astW = pla.map((v) => Math.exp(0.7 * v));
  return {
    lines: five.map((s) => box.get(s.id)!),
    zSco: zs("sco"),
    zSho: zs("sho"),
    ft: five.map((s) => clamp((s.ftp ?? 0.72) * 0.6 + (0.74 + 0.03 * z(s, "sho")) * 0.4, 0.4, 0.95)),
    shootW, shootT: sum(shootW), tovW, tovT: sum(tovW), rebW, rebT: sum(rebW), astW, astT: sum(astW),
    def: avg(zs("def")),
    rim: 0.5 * Math.max(...rim) + 0.5 * avg(rim),
    reb: avg(reb),
    pla: 0.5 * Math.max(...pla) + 0.5 * avg(pla),
  };
}

function side(roster: Stint[], r: Rand, edge: number): Side {
  const lineups = rotation(roster);
  const box = new Map<string, BoxLine>();
  for (const lu of lineups) for (const s of lu) {
    if (!box.has(s.id)) box.set(s.id, newLine(s));
    box.get(s.id)!.min += 6;
  }
  return { roster, units: lineups.map((lu) => makeUnit(lu, box)), box, form: normal(r) * SIM_TUNING.form, edge };
}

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
    // shooting foul: two free throws
    if (r() < 0.1) {
      for (let k = 0; k < 2; k++) {
        line.fta++;
        if (r() < off.ft[i]) { line.ftm++; line.pts++; pts++; }
      }
      subs.push({ kind: "ft", by: line.id, slot: i, pts });
      return { pts, dreb: false, by: line.id, kind: "ft" };
    }
    const pThree = env.threeShare === 0 ? 0 : clamp(env.threeShare * Math.exp(0.55 * off.zSho[i]), 0, 0.75);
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
    const def = defSide.units[seg];
    const subs: Sub[] = [];
    const p = possession(offSide.units[seg], def, offSide.form + (offSide.edge - defSide.edge) / 2, env, em, isHome, isHome ? sa - sb : sb - sa, r, subs);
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
  for (let i = 0; i < poss; i++) {
    const seg = Math.min(7, Math.floor((i / poss) * 8));
    const q = Math.floor(seg / 2);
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
    for (let i = 0; i < otPoss; i++) {
      const pa = run(H, A, 7, true, t0 + ((i + 0.45) / otPoss) * OT_SECONDS, OT_SECONDS / otPoss / 2);
      oa += pa;
      sa += pa;
      const pb = run(A, H, 7, false, t0 + ((i + 0.95) / otPoss) * OT_SECONDS, OT_SECONDS / otPoss / 2);
      ob += pb;
      sb += pb;
    }
    qa.push(oa);
    qb.push(ob);
    for (const sd of [H, A]) for (const l of sd.units[7].lines) l.min += 5;
  }
  if (sa === sb) {
    // six overtimes without a winner: home free throw (vanishingly rare)
    sa += 1;
    events.push({ t: REGULATION_SECONDS + overtimes * OT_SECONDS, side: 0, by: H.roster[0].id, pts: 1, kind: "ft", home: sa, away: sb });
    plays.push({ t: REGULATION_SECONDS + overtimes * OT_SECONDS, side: 0, seg: 7, slot: 0, by: H.roster[0].id, pts: 1, kind: "ft", home: sa, away: sb });
  }
  const order = (sd: Side) => sd.roster.filter((s) => sd.box.has(s.id)).map((s) => sd.box.get(s.id)!);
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
  };
}

