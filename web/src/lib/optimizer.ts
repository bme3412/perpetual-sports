// Roster optimization engine — five separate stages:
//   1. eligibility   which player-seasons may be selected            (rules.ts)
//   2. scoring       how valuable each candidate is for the objective  scoreStint()
//   3. construction  a roster that satisfies every hard constraint     construct()
//   4. evaluation    positional balance and lineup compatibility       evaluate()
//   5. explanation   why each pick, and the best alternatives          explain()
//
// Deterministic: no randomness; every sort breaks ties by stint id, so the same
// inputs always produce the same roster. Alternatives come from explicit exclusions.

import type { AttrKey, Position, Stint, Universe } from "./types";
import { ATTR_LABEL, POSITIONS } from "./types";
import { type RuleSet, eligible, groupKey, matches, rosterCompliance, type Compliance } from "./rules";
import { decadeOf } from "./types";

// ---------------------------------------------------------------- objectives
export type ObjectiveId =
  | "overall" | "offense" | "defense" | "shooting" | "rebounding" | "playmaking"
  | "athleticism" | "balance" | "compatibility" | "greatness" | "modern" | "oldschool";

export interface Objective {
  id: ObjectiveId;
  label: string;
  weights: Partial<Record<AttrKey, number>>;
  fitWeight: number; // how much lineup compatibility counts relative to individual value
}

export const OBJECTIVES: Record<ObjectiveId, Objective> = {
  overall: { id: "overall", label: "Overall talent", weights: { ovr: 1 }, fitWeight: 1 },
  offense: { id: "offense", label: "Offensive efficiency", weights: { off: 0.5, sco: 0.25, sho: 0.15, pla: 0.1 }, fitWeight: 1 },
  defense: { id: "defense", label: "Defensive ability", weights: { def: 0.7, rim: 0.15, reb: 0.15 }, fitWeight: 0.8 },
  shooting: { id: "shooting", label: "Shooting", weights: { sho: 0.85, off: 0.15 }, fitWeight: 0.5 },
  rebounding: { id: "rebounding", label: "Rebounding", weights: { reb: 0.85, imp: 0.15 }, fitWeight: 0.5 },
  playmaking: { id: "playmaking", label: "Playmaking", weights: { pla: 0.8, off: 0.2 }, fitWeight: 0.5 },
  athleticism: { id: "athleticism", label: "Athleticism (estimated)", weights: { ath: 0.8, ovr: 0.2 }, fitWeight: 0.5 },
  balance: { id: "balance", label: "Positional balance", weights: { ovr: 1 }, fitWeight: 2 },
  compatibility: { id: "compatibility", label: "Team compatibility", weights: { ovr: 1 }, fitWeight: 2.5 },
  greatness: { id: "greatness", label: "Historical greatness", weights: { grt: 1 }, fitWeight: 0.6 },
  modern: { id: "modern", label: "Shooting + switchable defense", weights: { sho: 0.4, def: 0.4, ovr: 0.2 }, fitWeight: 1 },
  oldschool: { id: "oldschool", label: "Interior scoring + physical defense", weights: { sco: 0.3, reb: 0.3, def: 0.25, rim: 0.15 }, fitWeight: 1 },
};

const NULL_ATTR = 50; // a missing estimate counts as below average, never as average-or-better

export function scoreStint(s: Stint, obj: Objective, rules: RuleSet, U: Universe): number {
  let acc = 0;
  let wsum = 0;
  for (const [k, w] of Object.entries(obj.weights) as [AttrKey, number][]) {
    acc += (s.A[k] ?? NULL_ATTR) * w;
    wsum += w;
  }
  let v = acc / wsum;
  for (const p of rules.prefer) if (matches(p.rule, s, U)) v += p.weight;
  return v;
}

// ---------------------------------------------------------------- evaluation (stage 4)
const POS_INDEX: Record<Position, number> = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };

function permutations<T>(arr: T[]): T[][] {
  if (arr.length <= 1) return [arr];
  const out: T[][] = [];
  arr.forEach((x, i) => {
    for (const rest of permutations([...arr.slice(0, i), ...arr.slice(i + 1)])) out.push([x, ...rest]);
  });
  return out;
}
const PERMS5 = permutations([0, 1, 2, 3, 4]);

export function positionCost(s: Stint, slot: Position) {
  if (!s.pos) return 1;
  return Math.abs(POS_INDEX[s.pos] - POS_INDEX[slot]);
}

/** Best assignment of up to five starters to PG..C, minimizing total positional displacement. */
export function assignSlots(starters: Stint[]): { slots: (Stint | null)[]; cost: number } {
  const five = [...starters.slice(0, 5)];
  while (five.length < 5) five.push(null as unknown as Stint);
  let best = { slots: five as (Stint | null)[], cost: Infinity };
  for (const perm of PERMS5) {
    let cost = 0;
    for (let slot = 0; slot < 5; slot++) {
      const s = five[perm[slot]];
      if (s) cost += positionCost(s, POSITIONS[slot]);
    }
    if (cost < best.cost) best = { slots: perm.map((i) => five[i] ?? null), cost };
  }
  return best;
}

export interface FitItem {
  key: string;
  label: string;
  delta: number; // contribution to team value (negative = penalty)
  note: string;
}

const a = (s: Stint, k: AttrKey) => s.A[k] ?? NULL_ATTR;

/** Lineup compatibility of a starting five. Each term is explicit so the UI can explain it. */
export function lineupFit(starters: Stint[]): FitItem[] {
  if (starters.length === 0) return [];
  const items: FitItem[] = [];
  const maxPla = Math.max(...starters.map((s) => a(s, "pla")));
  items.push({
    key: "creation", label: "Primary creator",
    delta: maxPla >= 72 ? 2 : -(72 - maxPla) * 0.9,
    note: maxPla >= 72 ? "At least one true playmaker" : "No starter rates as a primary playmaker",
  });
  const shooters = starters.filter((s) => a(s, "sho") >= 68).length;
  items.push({
    key: "spacing", label: "Floor spacing",
    delta: shooters === 0 ? -8 : Math.min(shooters, 3) * 2 - 2,
    note: `${shooters} starter${shooters === 1 ? "" : "s"} rated ≥ 68 shooting`,
  });
  const interior = Math.max(...starters.map((s) => Math.max(a(s, "rim"), a(s, "reb"))));
  items.push({
    key: "interior", label: "Interior anchor",
    delta: interior >= 75 ? 2 : -(75 - interior) * 0.8,
    note: interior >= 75 ? "A rim protector or elite rebounder starts" : "No interior anchor in the starting five",
  });
  const highUsage = starters.filter((s) => a(s, "sco") >= 80).length;
  items.push({
    key: "usage", label: "Usage overlap",
    delta: highUsage > 3 ? -(highUsage - 3) * 5 : 0,
    note: highUsage > 3 ? `${highUsage} high-usage scorers share one ball` : `${highUsage} high-usage scorer${highUsage === 1 ? "" : "s"}`,
  });
  const defAvg = starters.reduce((t, s) => t + a(s, "def"), 0) / starters.length;
  items.push({
    key: "defense", label: "Defensive floor",
    delta: defAvg >= 62 ? 0 : -(62 - defAvg) * 0.8,
    note: `Starting-five defense averages ${Math.round(defAvg)}`,
  });
  const { cost } = assignSlots(starters);
  items.push({
    key: "positions", label: "Positional fit",
    delta: -cost * 2.5,
    note: cost === 0 ? "Every starter at a listed position" : `${cost} step${cost === 1 ? "" : "s"} of positional displacement`,
  });
  return items;
}

const BENCH_WEIGHTS = [0.55, 0.5, 0.45, 0.4, 0.3, 0.25, 0.2, 0.15, 0.1, 0.1];

export function rosterValue(roster: Stint[], scores: Map<string, number>, obj: Objective): number {
  const starters = roster.slice(0, 5);
  let v = starters.reduce((t, s) => t + (scores.get(s.id) ?? 0), 0);
  roster.slice(5).forEach((s, i) => (v += (scores.get(s.id) ?? 0) * (BENCH_WEIGHTS[i] ?? 0.1)));
  if (starters.length === 5) v += obj.fitWeight * lineupFit(starters).reduce((t, f) => t + f.delta, 0);
  return v;
}

// ---------------------------------------------------------------- construction (stage 3)
interface Ctx {
  rules: RuleSet;
  size: number;
  U: Universe;
}

/** Hard-constraint feasibility of adding `c` to a partial roster with `slotsLeftAfter` slots remaining. */
function canAdd(roster: Stint[], c: Stint, slotsLeftAfter: number, { rules, U }: Ctx): boolean {
  const next = [...roster, c];
  let unmet = 0;
  for (const r of rules.roster) {
    switch (r.kind) {
      case "uniquePlayer":
        if (roster.some((s) => s.pid === c.pid)) return false;
        break;
      case "maxPerFranchise":
        if (next.filter((s) => s.fr === c.fr).length > r.n) return false;
        break;
      case "maxWith":
        if (next.filter((s) => matches(r.rule, s, U)).length > r.n) return false;
        break;
      case "sameGroup": {
        const k = groupKey(c, r.by);
        if (k == null || (roster.length && groupKey(roster[0], r.by) !== k)) return false;
        break;
      }
      case "minWith":
        unmet += Math.max(0, r.n - next.filter((s) => matches(r.rule, s, U)).length);
        break;
      case "onePerDecade": {
        if (!r.decades.includes(decadeOf(c.season))) return false;
        if (roster.some((s) => decadeOf(s.season) === decadeOf(c.season))) return false;
        break;
      }
      case "minDecades":
        unmet += Math.max(0, r.n - new Set(next.map((s) => decadeOf(s.season))).size);
        break;
    }
  }
  return unmet <= slotsLeftAfter;
}

const byScore = (scores: Map<string, number>) => (x: Stint, y: Stint) =>
  (scores.get(y.id) ?? 0) - (scores.get(x.id) ?? 0) || (x.id < y.id ? -1 : 1);

function buildPool(cands: Stint[], scores: Map<string, number>, ctx: Ctx): Stint[] {
  const sorted = [...cands].sort(byScore(scores));
  const perPlayer = new Map<string, number>();
  const unique = ctx.rules.roster.some((r) => r.kind === "uniquePlayer");
  const pool: Stint[] = [];
  const quotaRules = ctx.rules.roster.filter((r) => r.kind === "minWith" || r.kind === "onePerDecade");
  const quotaCounts = new Map<number, number>();
  for (const s of sorted) {
    const n = perPlayer.get(s.pid) ?? 0;
    if (unique && n >= 3) continue; // a player's three best seasons are enough to search over
    let take = pool.length < 220;
    // guarantee depth for every quota so hard constraints stay satisfiable
    quotaRules.forEach((r, i) => {
      const hit = r.kind === "minWith" ? matches(r.rule, s, ctx.U) : r.decades.includes(decadeOf(s.season));
      if (hit && (quotaCounts.get(i) ?? 0) < 30) {
        quotaCounts.set(i, (quotaCounts.get(i) ?? 0) + 1);
        take = true;
      }
    });
    if (take) {
      pool.push(s);
      perPlayer.set(s.pid, n + 1);
    }
  }
  return pool;
}

function rosterValid(roster: Stint[], ctx: Ctx): boolean {
  return rosterCompliance(roster, ctx.rules, ctx.size, ctx.U).every((c) => c.ok);
}

function constructFromPool(pool: Stint[], scores: Map<string, number>, obj: Objective, ctx: Ctx): Stint[] {
  const roster: Stint[] = [];
  for (let i = 0; i < ctx.size; i++) {
    let best: Stint | null = null;
    let bestV = -Infinity;
    const base = rosterValue(roster, scores, obj);
    for (const c of pool) {
      if (!canAdd(roster, c, ctx.size - i - 1, ctx)) continue;
      const v = rosterValue([...roster, c], scores, obj) - base;
      if (v > bestV + 1e-9) {
        bestV = v;
        best = c;
      }
    }
    if (!best) break;
    roster.push(best);
  }
  // local search: single swaps (pool -> roster) and starter/bench exchanges, first-improvement, bounded
  const swapPool = pool.slice(0, 140);
  for (let pass = 0; pass < 4; pass++) {
    let improved = false;
    let cur = rosterValue(roster, scores, obj);
    for (let i = 0; i < roster.length; i++) {
      for (let j = 5; j < roster.length && i < 5; j++) {
        const t = [...roster];
        [t[i], t[j]] = [t[j], t[i]];
        const v = rosterValue(t, scores, obj);
        if (v > cur + 1e-6) {
          roster.splice(0, roster.length, ...t);
          cur = v;
          improved = true;
        }
      }
      for (const c of swapPool) {
        if (roster.some((s) => s.id === c.id)) continue;
        const t = [...roster];
        t[i] = c;
        const v = rosterValue(t, scores, obj);
        if (v > cur + 1e-6 && rosterValid(t, ctx)) {
          roster.splice(0, roster.length, ...t);
          cur = v;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  // keep starters in court order and bench sorted by value for a stable presentation
  const starters = assignSlots(roster.slice(0, 5)).slots.filter(Boolean) as Stint[];
  const bench = roster.slice(5).sort(byScore(scores));
  return [...starters, ...bench];
}

export interface GenerateInput {
  rules: RuleSet;
  objective: ObjectiveId;
  size: number;
  exclude?: Set<string>; // player ids to leave out (alternative rosters)
}

export interface GenerateResult {
  roster: Stint[];
  eligibleCount: number;
  eligiblePlayers: number;
  scores: Map<string, number>;
  candidates: Stint[];
  group?: string;
  feasible: boolean;
}

export function generate(input: GenerateInput, U: Universe): GenerateResult {
  const ctx: Ctx = { rules: input.rules, size: input.size, U };
  const obj = OBJECTIVES[input.objective];
  // stage 1
  const candidates = U.stints.filter((s) => eligible(s, input.rules.candidate, U) && !input.exclude?.has(s.pid));
  // stage 2
  const scores = new Map(candidates.map((s) => [s.id, scoreStint(s, obj, input.rules, U)]));
  // stage 3
  const same = input.rules.roster.find((r) => r.kind === "sameGroup");
  let roster: Stint[] = [];
  let group: string | undefined;
  if (same && same.kind === "sameGroup") {
    // evaluate the strongest groups (by their top-N individual scores) and keep the best roster
    const groups = new Map<string, Stint[]>();
    for (const s of candidates) {
      const k = groupKey(s, same.by);
      if (k) groups.set(k, [...(groups.get(k) ?? []), s]);
    }
    const ranked = [...groups.entries()]
      .map(([k, ss]) => {
        const best = new Map<string, number>();
        ss.forEach((s) => best.set(s.pid, Math.max(best.get(s.pid) ?? 0, scores.get(s.id)!)));
        const top = [...best.values()].sort((x, y) => y - x).slice(0, input.size);
        return { k, ss, est: top.length < input.size ? -Infinity : top.reduce((t, v) => t + v, 0) };
      })
      .filter((g) => g.est > -Infinity)
      .sort((x, y) => y.est - x.est || (x.k < y.k ? -1 : 1))
      .slice(0, 6);
    let bestV = -Infinity;
    for (const g of ranked) {
      const r = constructFromPool(buildPool(g.ss, scores, ctx), scores, obj, ctx);
      const v = r.length === input.size ? rosterValue(r, scores, obj) : -Infinity;
      if (v > bestV) {
        bestV = v;
        roster = r;
        group = g.k;
      }
    }
  } else {
    roster = constructFromPool(buildPool(candidates, scores, ctx), scores, obj, ctx);
  }
  const eligiblePlayers = new Set(candidates.map((s) => s.pid)).size;
  return {
    roster, scores, candidates, group,
    eligibleCount: candidates.length, eligiblePlayers,
    feasible: roster.length === input.size && rosterValid(roster, ctx),
  };
}

// ---------------------------------------------------------------- team evaluation (stage 4)
export interface TeamProfile {
  starters: Record<AttrKey, number>;
  bench: Record<AttrKey, number>;
  fit: FitItem[];
  value: number;
  strengths: string[];
  weaknesses: string[];
  avgHeight: number | null;
  eras: Record<string, number>;
}

const PROFILE_KEYS: AttrKey[] = ["sco", "sho", "pla", "reb", "def", "rim", "ath", "imp", "off", "ovr", "grt"];

function avgAttrs(ss: Stint[]): Record<AttrKey, number> {
  const out = {} as Record<AttrKey, number>;
  for (const k of PROFILE_KEYS) {
    const vals = ss.map((s) => s.A[k]).filter((v): v is number => v != null);
    out[k] = vals.length ? vals.reduce((t, v) => t + v, 0) / vals.length : 0;
  }
  return out;
}

export function evaluate(roster: Stint[], scores: Map<string, number>, obj: Objective): TeamProfile {
  const starters = roster.slice(0, 5);
  const fit = lineupFit(starters);
  const st = avgAttrs(starters);
  const strengths: string[] = [];
  const weaknesses: string[] = [];
  const shown: AttrKey[] = ["sco", "sho", "pla", "reb", "def", "rim"];
  const sorted = [...shown].sort((x, y) => st[y] - st[x]);
  sorted.slice(0, 2).forEach((k) => st[k] >= 70 && strengths.push(`${ATTR_LABEL[k]} (${Math.round(st[k])})`));
  sorted.slice(-2).forEach((k) => st[k] < 66 && weaknesses.push(`${ATTR_LABEL[k]} (${Math.round(st[k])})`));
  fit.filter((f) => f.delta >= 2).forEach((f) => strengths.push(f.note));
  fit.filter((f) => f.delta <= -3).forEach((f) => weaknesses.push(f.note));
  const hts = roster.map((s) => s.player.ht).filter((v): v is number => v != null);
  const eras: Record<string, number> = {};
  roster.forEach((s) => (eras[`${decadeOf(s.season)}s`] = (eras[`${decadeOf(s.season)}s`] ?? 0) + 1));
  return {
    starters: st,
    bench: avgAttrs(roster.slice(5)),
    fit,
    value: rosterValue(roster, scores, obj),
    strengths,
    weaknesses,
    avgHeight: hts.length ? hts.reduce((t, v) => t + v, 0) / hts.length : null,
    eras,
  };
}

// ---------------------------------------------------------------- explanation (stage 5)
export interface PickExplanation {
  stint: Stint;
  rank: number; // rank among all eligible player-seasons for this objective
  strengths: { key: AttrKey; value: number }[];
  reason: string;
  alternatives: { stint: Stint; deltaValue: number }[];
}

export function explain(
  roster: Stint[], res: Pick<GenerateResult, "scores" | "candidates">, input: GenerateInput, U: Universe, maxAlts = 3,
): PickExplanation[] {
  const ctx: Ctx = { rules: input.rules, size: input.size, U };
  const obj = OBJECTIVES[input.objective];
  const ranked = [...res.candidates].sort(byScore(res.scores));
  const rankOf = new Map(ranked.map((s, i) => [s.id, i + 1]));
  const base = rosterValue(roster, res.scores, obj);
  const top = ranked.slice(0, 160);
  return roster.map((s, i) => {
    const strengths = (["sco", "sho", "pla", "reb", "def", "rim"] as AttrKey[])
      .map((k) => ({ key: k, value: s.A[k] ?? 0 }))
      .sort((x, y) => y.value - x.value)
      .slice(0, 2);
    const alts: { stint: Stint; deltaValue: number }[] = [];
    const seen = new Set(roster.map((r) => r.pid));
    for (const c of top) {
      if (seen.has(c.pid)) continue;
      const t = [...roster];
      t[i] = c;
      if (!rosterValid(t, ctx)) continue;
      seen.add(c.pid);
      alts.push({ stint: c, deltaValue: rosterValue(t, res.scores, obj) - base });
      if (alts.length >= maxAlts * 3) break;
    }
    alts.sort((x, y) => y.deltaValue - x.deltaValue);
    const rank = rankOf.get(s.id) ?? 0;
    const role = i < 5 ? "starter" : "reserve";
    const reason =
      rank <= input.size
        ? `Top-${input.size} ${obj.label.toLowerCase()} season in the pool; ${role} on value alone.`
        : `Ranked #${rank} individually, chosen as ${role} for ${strengths.map((x) => ATTR_LABEL[x.key].toLowerCase()).join(" and ")} the lineup needed.`;
    return { stint: s, rank, strengths, reason, alternatives: alts.slice(0, maxAlts) };
  });
}

export { rosterCompliance, type Compliance };
