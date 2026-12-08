// Roster optimization engine — five separate stages:
//   1. eligibility   which player-seasons may be selected            (rules.ts)
//   2. scoring       how valuable each candidate is for the objective  scoreStint()
//   3. construction  a roster that satisfies every hard constraint     construct()
//   4. evaluation    positional balance and lineup compatibility       evaluate()
//   5. explanation   why each pick, and the best alternatives          explain()
//
// Deterministic: no randomness; every sort breaks ties by stint id, so the same
// inputs always produce the same roster. Alternative rosters come from explicit player exclusions;
// per-pick alternatives come from explain().

import type { AttrKey, Position, Stint, Universe } from "./types";
import { ATTR_LABEL, POSITIONS } from "./types";
import { type RuleSet, type RosterRule, describe, describeRoster, eligible, groupKeys, matches, rosterCompliance, type Compliance } from "./rules";
import { decadeOf } from "./types";

// ---------------------------------------------------------------- objectives
export type ObjectiveId =
  | "overall" | "offense" | "defense" | "shooting" | "rebounding" | "playmaking"
  | "athleticism" | "balance" | "compatibility" | "greatness" | "modern" | "oldschool";

export interface Objective {
  id: ObjectiveId;
  label: string;
  short: string; // card label for this objective's score, e.g. GRT
  weights: Partial<Record<AttrKey, number>>;
  fitWeight: number; // how much lineup compatibility counts relative to individual value
}

const GROUP_SOFT_CAP = 120; // groups evaluated once a feasible roster exists
const GROUP_HARD_CAP = 600; // groups evaluated while still searching for one

export const OBJECTIVES: Record<ObjectiveId, Objective> = {
  overall: { id: "overall", label: "Overall talent", short: "OVR", weights: { ovr: 1 }, fitWeight: 1 },
  offense: { id: "offense", label: "Offensive efficiency", short: "OFF", weights: { off: 0.5, sco: 0.25, sho: 0.15, pla: 0.1 }, fitWeight: 1 },
  defense: { id: "defense", label: "Defensive ability", short: "DEF", weights: { def: 0.7, rim: 0.15, reb: 0.15 }, fitWeight: 0.8 },
  shooting: { id: "shooting", label: "Shooting", short: "SHO", weights: { sho: 0.85, off: 0.15 }, fitWeight: 0.5 },
  rebounding: { id: "rebounding", label: "Rebounding", short: "REB", weights: { reb: 0.85, imp: 0.15 }, fitWeight: 0.5 },
  playmaking: { id: "playmaking", label: "Playmaking", short: "PLA", weights: { pla: 0.8, off: 0.2 }, fitWeight: 0.5 },
  athleticism: { id: "athleticism", label: "Athleticism (estimated)", short: "ATH", weights: { ath: 0.8, ovr: 0.2 }, fitWeight: 0.5 },
  balance: { id: "balance", label: "Positional balance", short: "OVR", weights: { ovr: 1 }, fitWeight: 2 },
  compatibility: { id: "compatibility", label: "Team compatibility", short: "OVR", weights: { ovr: 1 }, fitWeight: 2.5 },
  greatness: { id: "greatness", label: "Historical greatness", short: "GRT", weights: { grt: 1 }, fitWeight: 0.6 },
  modern: { id: "modern", label: "Shooting + switchable defense", short: "MOD", weights: { sho: 0.4, def: 0.4, ovr: 0.2 }, fitWeight: 1 },
  oldschool: { id: "oldschool", label: "Interior scoring + physical defense", short: "OLD", weights: { sco: 0.3, reb: 0.3, def: 0.25, rim: 0.15 }, fitWeight: 1 },
};

// A missing estimate (e.g. rim protection before blocks were tracked in 1973-74) counts as the season's
// population mean, so pre-1974 players are neither rewarded nor punished for data that was never recorded.
// The UI shows the missing input and its zero confidence separately.
const NULL_ATTR = 60;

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
  /** "sum" adds up unmet quotas (safe); "max" takes the largest (lets one pick satisfy several quotas) */
  lookahead: "sum" | "max";
}

/** Hard-constraint feasibility of adding `c` to a partial roster with `slotsLeftAfter` slots remaining.
 *  sameGroup is enforced upstream: in group mode the candidate set is already one group. */
function canAdd(roster: Stint[], c: Stint, slotsLeftAfter: number, { rules, U, lookahead }: Ctx): boolean {
  const next = [...roster, c];
  const unmet: number[] = [];
  let startersUnmet = 0;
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
      case "minWith":
        if (r.scope === "starters") {
          const have = next.slice(0, 5).filter((s) => matches(r.rule, s, U)).length;
          startersUnmet = Math.max(startersUnmet, r.n - have);
        } else {
          unmet.push(Math.max(0, r.n - next.filter((s) => matches(r.rule, s, U)).length));
        }
        break;
      case "onePerDecade":
        unmet.push(r.decades.filter((d) => !next.some((s) => decadeOf(s.season) === d)).length);
        break;
      case "minDecades":
        unmet.push(Math.max(0, r.n - new Set(next.map((s) => decadeOf(s.season))).size));
        break;
      case "sameGroup":
        break;
    }
  }
  if (startersUnmet > Math.max(0, 5 - next.length)) return false;
  const need = lookahead === "sum" ? unmet.reduce((t, v) => t + v, 0) : Math.max(0, ...unmet);
  return need <= slotsLeftAfter;
}

const byScore = (scores: Map<string, number>) => (x: Stint, y: Stint) =>
  (scores.get(y.id) ?? 0) - (scores.get(x.id) ?? 0) || (x.id < y.id ? -1 : 1);

/** Depth reserved per roster rule, so a truncated pool can still satisfy every hard constraint. */
function reserveKeys(s: Stint, rules: RosterRule[], U: Universe): [string, number][] {
  const keys: [string, number][] = [];
  rules.forEach((r, i) => {
    switch (r.kind) {
      case "minWith":
        if (matches(r.rule, s, U)) keys.push([`mw${i}`, 30]);
        break;
      case "maxWith": // enough non-matching depth to fill the rest of the roster
        if (!matches(r.rule, s, U)) keys.push([`xw${i}`, 60]);
        break;
      case "onePerDecade":
        if (r.decades.includes(decadeOf(s.season))) keys.push([`od${i}:${decadeOf(s.season)}`, 20]);
        break;
      case "minDecades":
        keys.push([`md:${decadeOf(s.season)}`, 12]);
        break;
      case "maxPerFranchise":
        keys.push([`fr:${s.fr}`, Math.max(4, r.n * 2)]);
        break;
    }
  });
  return keys;
}

function buildPool(cands: Stint[], scores: Map<string, number>, ctx: Ctx, cap: number, perPlayerMax: number): Stint[] {
  const sorted = [...cands].sort(byScore(scores));
  const perPlayer = new Map<string, number>();
  const unique = ctx.rules.roster.some((r) => r.kind === "uniquePlayer");
  const pool: Stint[] = [];
  const counts = new Map<string, number>();
  for (const s of sorted) {
    const n = perPlayer.get(s.pid) ?? 0;
    if (unique && n >= perPlayerMax) continue; // a player's best few seasons are enough to search over
    let take = pool.length < cap;
    for (const [k, depth] of reserveKeys(s, ctx.rules.roster, ctx.U)) {
      const c = counts.get(k) ?? 0;
      if (c < depth) {
        counts.set(k, c + 1);
        take = true;
      }
    }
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
  if (roster.length < ctx.size) return roster;
  // local search: single swaps (pool -> roster) and starter/bench exchanges, first-improvement, bounded.
  // Every accepted move keeps the roster fully compliant.
  for (let pass = 0; pass < 4; pass++) {
    let improved = false;
    let cur = rosterValue(roster, scores, obj);
    for (let i = 0; i < roster.length; i++) {
      for (let j = 5; j < roster.length && i < 5; j++) {
        const t = [...roster];
        [t[i], t[j]] = [t[j], t[i]];
        const v = rosterValue(t, scores, obj);
        if (v > cur + 1e-6 && rosterValid(t, ctx)) {
          roster.splice(0, roster.length, ...t);
          cur = v;
          improved = true;
        }
      }
      for (const c of pool) {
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
  // starters in court order, bench by value (descending order maximizes the weighted bench sum)
  const starters = assignSlots(roster.slice(0, 5)).slots.filter(Boolean) as Stint[];
  const bench = roster.slice(5).sort(byScore(scores));
  return [...starters, ...bench];
}

/** Try progressively wider searches until a compliant roster is found. */
function solve(cands: Stint[], scores: Map<string, number>, obj: Objective, ctx: Ctx): Stint[] {
  const attempts: [number, number, Ctx["lookahead"]][] = [[220, 3, "sum"], [220, 3, "max"], [900, 2, "sum"]];
  let best: Stint[] = [];
  for (const [cap, per, lookahead] of attempts) {
    const c2 = { ...ctx, lookahead };
    const pool = buildPool(cands, scores, c2, cap, per);
    const r = constructFromPool(pool, scores, obj, c2);
    if (r.length === ctx.size && rosterValid(r, c2)) return r;
    if (r.length > best.length) best = r;
    if (pool.length >= cands.length && lookahead === "max") break; // nothing wider to try
  }
  return best;
}

export interface GenerateInput {
  rules: RuleSet;
  objective: ObjectiveId;
  size: number;
  exclude?: Set<string>; // player ids to leave out (alternative rosters)
}

export interface Diagnosis {
  /** unique players remaining after each candidate rule is applied in turn */
  funnel: { label: string; players: number }[];
  issues: string[];
}

export interface GenerateResult {
  roster: Stint[];
  eligibleCount: number;
  eligiblePlayers: number;
  scores: Map<string, number>;
  candidates: Stint[];
  group?: string;
  feasible: boolean;
  diagnosis?: Diagnosis;
}

const uniquePlayers = (ss: Stint[]) => new Set(ss.map((s) => s.pid)).size;
const MAX_FIT_BONUS = 8; // largest positive total lineupFit() can return (creation 2 + spacing 4 + interior 2)

export function generate(input: GenerateInput, U: Universe): GenerateResult {
  const ctx: Ctx = { rules: input.rules, size: input.size, U, lookahead: "sum" };
  const obj = OBJECTIVES[input.objective];
  // stage 1
  const candidates = U.stints.filter((s) => eligible(s, input.rules.candidate, U) && !input.exclude?.has(s.pid));
  // stage 2
  const scores = new Map(candidates.map((s) => [s.id, scoreStint(s, obj, input.rules, U)]));
  // stage 3
  const sameRules = input.rules.roster.filter((r): r is Extract<RosterRule, { kind: "sameGroup" }> => r.kind === "sameGroup");
  let roster: Stint[] = [];
  let group: string | undefined;
  if (sameRules.length) {
    // A group is one value per sameGroup rule (e.g. draft class 2012 × Kentucky). Groups are tried in order
    // of an upper bound on their roster value; the search stops once no remaining group can beat the best.
    const groups = new Map<string, Stint[]>();
    for (const s of candidates) {
      let keys = [""];
      for (const r of sameRules) keys = keys.flatMap((k) => groupKeys(s, r.by).map((g) => (k ? `${k} · ${g}` : g)));
      for (const k of keys) groups.set(k, [...(groups.get(k) ?? []), s]);
    }
    // Without a uniquePlayer rule a roster may hold several seasons of one player, so the bound must count stints.
    const onePerPlayer = input.rules.roster.some((r) => r.kind === "uniquePlayer");
    const ranked = [...groups.entries()]
      .map(([k, ss]) => {
        const best = new Map<string, number>();
        ss.forEach((s) => {
          const key = onePerPlayer ? s.pid : s.id;
          best.set(key, Math.max(best.get(key) ?? -Infinity, scores.get(s.id)!));
        });
        // upper bound on rosterValue (before fit): the best five at full weight, the next best at bench
        // weights (sorted pairing maximizes the weighted sum, so no roster from this group can exceed it)
        const top = [...best.values()].sort((x, y) => y - x).slice(0, input.size);
        const bound = top.reduce((t, v, j) => t + v * (j < 5 ? 1 : BENCH_WEIGHTS[j - 5] ?? 0.1), 0);
        return { k, ss, bound: top.length < input.size ? -Infinity : bound };
      })
      .filter((g) => g.bound > -Infinity)
      .sort((x, y) => y.bound - x.bound || (x.k < y.k ? -1 : 1));
    let bestV = -Infinity;
    let partial: Stint[] = [];
    // Work budget counted in groups, never wall-clock time, so the result is identical on every machine.
    // Keep searching past the soft cap until something feasible turns up (up to the hard cap).
    for (const [i, g] of ranked.entries()) {
      if (g.bound + obj.fitWeight * MAX_FIT_BONUS < bestV) break;
      if ((i >= GROUP_SOFT_CAP && bestV > -Infinity) || i >= GROUP_HARD_CAP) break;
      const r = solve(g.ss, scores, obj, ctx);
      const ok = r.length === input.size && rosterValid(r, ctx);
      if (!ok) {
        if (r.length > partial.length) partial = r;
        continue;
      }
      const v = rosterValue(r, scores, obj);
      if (v > bestV) {
        bestV = v;
        roster = r;
        group = g.k;
      }
    }
    if (!roster.length) roster = partial;
  } else {
    roster = solve(candidates, scores, obj, ctx);
  }
  const feasible = roster.length === input.size && rosterValid(roster, ctx);
  return {
    roster, scores, candidates, group,
    eligibleCount: candidates.length, eligiblePlayers: uniquePlayers(candidates),
    feasible,
    diagnosis: feasible ? undefined : diagnose(input, U, candidates),
  };
}

/** Why a rule set cannot be satisfied: an eligibility funnel plus specific, checkable conflicts. */
export function diagnose(input: GenerateInput, U: Universe, candidates?: Stint[]): Diagnosis {
  const { rules, size } = input;
  const issues: string[] = [];
  const funnel: Diagnosis["funnel"] = [{ label: "All player-seasons", players: uniquePlayers(U.stints) }];
  let cur = U.stints.filter((s) => !input.exclude?.has(s.pid));
  for (const r of rules.candidate) {
    cur = cur.filter((s) => matches(r, s, U));
    funnel.push({ label: describe(r, U), players: uniquePlayers(cur) });
  }
  const cands = candidates ?? cur;
  const nPlayers = uniquePlayers(cands);
  // pairwise contradictions between candidate rules
  const alone = rules.candidate.map((r) => U.stints.filter((s) => matches(r, s, U)));
  for (let i = 0; i < rules.candidate.length; i++)
    for (let j = i + 1; j < rules.candidate.length; j++) {
      if (!alone[i].length || !alone[j].length) continue;
      if (!alone[i].some((s) => matches(rules.candidate[j], s, U)))
        issues.push(`"${describe(rules.candidate[i], U)}" and "${describe(rules.candidate[j], U)}" exclude each other.`);
    }
  rules.candidate.forEach((r, i) => {
    if (!alone[i].length) issues.push(`No player-season in the data matches "${describe(r, U)}".`);
  });
  if (nPlayers < size) issues.push(`Only ${nPlayers} player${nPlayers === 1 ? "" : "s"} meet every eligibility rule; the roster needs ${size}.`);
  for (const r of rules.roster) {
    const label = describeRoster(r, U);
    switch (r.kind) {
      case "minWith": {
        const n = uniquePlayers(cands.filter((s) => matches(r.rule, s, U)));
        if (n < r.n) issues.push(`"${label}": only ${n} eligible.`);
        break;
      }
      case "maxWith": {
        const others = uniquePlayers(cands.filter((s) => !matches(r.rule, s, U)));
        if (others + r.n < size) issues.push(`"${label}": only ${others} eligible players fall outside it, so ${size} cannot be reached.`);
        break;
      }
      case "onePerDecade": {
        const missing = r.decades.filter((d) => !cands.some((s) => decadeOf(s.season) === d));
        if (missing.length) issues.push(`"${label}": no eligible player-season from the ${missing.map((d) => `${d}s`).join(", ")}.`);
        if (r.decades.length > size) issues.push(`"${label}" needs ${r.decades.length} players but the roster has ${size}.`);
        break;
      }
      case "minDecades": {
        const d = new Set(cands.map((s) => decadeOf(s.season))).size;
        if (d < r.n) issues.push(`"${label}": eligible players span only ${d} decades.`);
        if (r.n > size) issues.push(`"${label}" needs ${r.n} players but the roster has ${size}.`);
        break;
      }
      case "maxPerFranchise": {
        const per = new Map<string, Set<string>>();
        cands.forEach((s) => per.set(s.fr, (per.get(s.fr) ?? new Set()).add(s.pid)));
        const reach = [...per.values()].reduce((t, ps) => t + Math.min(r.n, ps.size), 0);
        if (reach < size) issues.push(`"${label}": at most ${reach} players can be taken across all franchises.`);
        break;
      }
      case "sameGroup": {
        const sizes = new Map<string, Set<string>>();
        cands.forEach((s) => groupKeys(s, r.by).forEach((k) => sizes.set(k, (sizes.get(k) ?? new Set()).add(s.pid))));
        const biggest = Math.max(0, ...[...sizes.values()].map((x) => x.size));
        if (biggest < size) issues.push(`"${label}": the largest group has ${biggest} eligible players; the roster needs ${size}.`);
        break;
      }
      case "uniquePlayer":
        break;
    }
  }
  if (!issues.length)
    issues.push("Each rule can be met on its own, but the search found no roster meeting all of them together. Loosen one rule or change the roster size.");
  return { funnel, issues };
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
  rank: number; // rank among all eligible player-seasons for this objective; 0 = not eligible
  strengths: { key: AttrKey; value: number }[];
  reason: string;
  alternatives: { stint: Stint; deltaValue: number }[];
}

/** Explain picks. `only` restricts the work to one roster index (the UI's selected slot). */
export function explain(
  roster: Stint[], res: Pick<GenerateResult, "scores" | "candidates">, input: GenerateInput, U: Universe,
  maxAlts = 3, only?: number,
): PickExplanation[] {
  const ctx: Ctx = { rules: input.rules, size: input.size, U, lookahead: "sum" };
  const obj = OBJECTIVES[input.objective];
  const ranked = [...res.candidates].sort(byScore(res.scores));
  const rankOf = new Map(ranked.map((s, i) => [s.id, i + 1]));
  const base = rosterValue(roster, res.scores, obj);
  const indices = only == null ? roster.map((_, i) => i) : [only];
  return indices.filter((i) => roster[i]).map((i) => {
    const s = roster[i];
    const strengths = (["sco", "sho", "pla", "reb", "def", "rim"] as AttrKey[])
      .map((k) => ({ key: k, value: s.A[k] ?? 0 }))
      .sort((x, y) => y.value - x.value)
      .slice(0, 2);
    // scan candidates in score order (one season per player) and keep the swaps that stay fully compliant
    const alts: { stint: Stint; deltaValue: number }[] = [];
    const seen = new Set(roster.map((r) => r.pid));
    let scanned = 0;
    for (const c of ranked) {
      if (seen.has(c.pid)) continue; // already on the roster or already offered
      if (++scanned > 400) break;
      const t = [...roster];
      t[i] = c;
      if (!rosterValid(t, ctx)) continue; // try this player's other seasons further down
      seen.add(c.pid);
      alts.push({ stint: c, deltaValue: rosterValue(t, res.scores, obj) - base });
      if (alts.length >= maxAlts * 4) break;
    }
    alts.sort((x, y) => y.deltaValue - x.deltaValue);
    const rank = rankOf.get(s.id) ?? 0;
    const role = i < 5 ? "starter" : "reserve";
    const bestAlt = alts[0];
    const reason =
      rank === 0
        ? input.exclude?.has(s.pid)
          ? "Left out to build this alternative roster, then added back by hand."
          : "Not eligible under the current rules (a manual pick)."
        : rank <= input.size
          ? `Top-${input.size} ${obj.label.toLowerCase()} season among eligible players; ${role} on value alone.`
          : bestAlt && bestAlt.deltaValue < 0
            ? `Ranked #${rank} individually, but the best valid replacement (${bestAlt.stint.player.name}) would lower roster value by ${(-bestAlt.deltaValue).toFixed(1)}: this ${role} fits the lineup and the constraints.`
            : `Ranked #${rank} individually; kept as ${role} to satisfy the roster constraints.`;
    return { stint: s, rank, strengths, reason, alternatives: alts.slice(0, maxAlts) };
  });
}

export { rosterCompliance, type Compliance };
