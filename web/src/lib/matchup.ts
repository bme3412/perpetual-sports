// Matchup analysis: structured comparison of two rosters under a chosen historical rule set.
// compareRosters() is NOT a simulation and produces no win probability: it reports where each roster
// holds an edge, how large, and how the rule set changes the weighting. Simulated games come from the
// registered SimulationEngine (lib/sim.ts, possession-v0), which declares itself unvalidated; the UI
// labels every simulated result that way.

import type { AttrKey, Position, Stint } from "./types";
import { ATTR_LABEL, POSITIONS } from "./types";
import { assignSlots } from "./optimizer";
import { SIM_ENGINE_ID, simulateGame } from "./sim";

export interface RuleSetEra {
  id: string;
  label: string;
  years: string;
  summary: string;
  /** multipliers on how much each attribute matters in this environment */
  emphasis: Partial<Record<AttrKey, number>>;
}

export const RULE_SETS: RuleSetEra[] = [
  {
    id: "pre3", label: "No three-point line", years: "1955–1979",
    summary: "Shot clock, no arc. Spacing comes from cutting, not shooting; size and the glass decide possessions.",
    emphasis: { sho: 0.4, reb: 1.35, rim: 1.25, sco: 1.1 },
  },
  {
    id: "handcheck", label: "Hand-check era", years: "1980–1994",
    summary: "Hand-checking and illegal-defense rules: perimeter creators are bumped, post play thrives, threes are a specialty.",
    emphasis: { sho: 0.75, reb: 1.2, def: 1.15, rim: 1.15, pla: 0.95 },
  },
  {
    id: "iso", label: "Isolation era", years: "1995–2004",
    summary: "Slower pace, physical defense, one-on-one scoring. Zone still illegal; rim protection is premium.",
    emphasis: { sho: 0.9, sco: 1.15, rim: 1.2, def: 1.1 },
  },
  {
    id: "freedom", label: "Freedom of movement", years: "2005–present",
    summary: "No hand-checking, legal zones, defensive three seconds. Shooting and switchable defense are worth the most.",
    emphasis: { sho: 1.35, pla: 1.15, def: 1.05, rim: 0.95, reb: 0.85 },
  },
];

export const COMPARE_KEYS: AttrKey[] = ["sco", "sho", "pla", "reb", "def", "rim"];

const val = (s: Stint | null, k: AttrKey) => (s?.A[k] ?? 50);

export type EdgeSize = "even" | "slight" | "clear" | "decisive";
export const edgeSize = (d: number): EdgeSize => {
  const x = Math.abs(d);
  return x < 2 ? "even" : x < 6 ? "slight" : x < 12 ? "clear" : "decisive";
};

export interface SlotMatchup {
  slot: Position;
  a: Stint | null;
  b: Stint | null;
  rows: { key: AttrKey; a: number; b: number }[];
  /** emphasis-weighted mean attribute difference (a - b) */
  edge: number;
  note: string;
}

export interface MatchupReport {
  ruleSet: RuleSetEra;
  slots: SlotMatchup[];
  profile: { key: AttrKey; a: number; b: number; weight: number }[];
  /** averages are null when a roster has no reserves (5-man rosters) */
  bench: { a: number | null; b: number | null; depthA: number; depthB: number; sizeA: number; sizeB: number };
  /** reserves paired by depth order (6th vs 6th, 7th vs 7th...) */
  benchPairs: { rank: number; a: Stint | null; b: Stint | null }[];
  notes: { side: "a" | "b" | "both"; text: string }[];
  heightA: number | null;
  heightB: number | null;
}

function weightedEdge(a: Stint | null, b: Stint | null, rs: RuleSetEra) {
  let acc = 0;
  let w = 0;
  for (const k of COMPARE_KEYS) {
    const m = rs.emphasis[k] ?? 1;
    acc += (val(a, k) - val(b, k)) * m;
    w += m;
  }
  return acc / w;
}

function slotNote(a: Stint | null, b: Stint | null): string {
  if (!a || !b) return "Open slot";
  const diffs = COMPARE_KEYS.map((k) => ({ k, d: val(a, k) - val(b, k) })).sort((x, y) => Math.abs(y.d) - Math.abs(x.d));
  const top = diffs[0];
  if (Math.abs(top.d) < 4) return "Mirror matchup — no attribute separates them by more than a few points";
  const who = top.d > 0 ? a : b;
  return `${who.player.name.split(" ").slice(-1)[0]} holds the ${ATTR_LABEL[top.k].toLowerCase()} edge (+${Math.abs(Math.round(top.d))})`;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((t, v) => t + v, 0) / xs.length : 0);
const avgOrNull = (xs: number[]) => (xs.length ? avg(xs) : null);
const maxOr = (xs: number[], d = 0) => (xs.length ? Math.max(...xs) : d);

export function compareRosters(A: Stint[], B: Stint[], rs: RuleSetEra): MatchupReport {
  const sa = assignSlots(A.slice(0, 5)).slots;
  const sb = assignSlots(B.slice(0, 5)).slots;
  const slots: SlotMatchup[] = POSITIONS.map((slot, i) => ({
    slot,
    a: sa[i],
    b: sb[i],
    rows: COMPARE_KEYS.map((k) => ({ key: k, a: val(sa[i], k), b: val(sb[i], k) })),
    edge: weightedEdge(sa[i], sb[i], rs),
    note: slotNote(sa[i], sb[i]),
  }));
  const startersA = A.slice(0, 5);
  const startersB = B.slice(0, 5);
  const profile = COMPARE_KEYS.map((k) => ({
    key: k,
    a: avg(startersA.map((s) => val(s, k))),
    b: avg(startersB.map((s) => val(s, k))),
    weight: rs.emphasis[k] ?? 1,
  }));
  const benchA = A.slice(5, 10);
  const benchB = B.slice(5, 10);
  const bench = {
    a: avgOrNull(benchA.map((s) => val(s, "ovr"))),
    b: avgOrNull(benchB.map((s) => val(s, "ovr"))),
    depthA: A.slice(5).filter((s) => val(s, "ovr") >= 70).length,
    depthB: B.slice(5).filter((s) => val(s, "ovr") >= 70).length,
    sizeA: Math.max(0, A.length - 5),
    sizeB: Math.max(0, B.length - 5),
  };
  const benchPairs = Array.from({ length: Math.max(bench.sizeA, bench.sizeB) }, (_, i) => ({
    rank: i + 6, a: A[i + 5] ?? null, b: B[i + 5] ?? null,
  }));
  const notes: MatchupReport["notes"] = [];
  const shooters = (xs: Stint[]) => xs.filter((s) => val(s, "sho") >= 70).length;
  const anchor = (xs: Stint[]) => maxOr(xs.map((s) => Math.max(val(s, "rim"), val(s, "reb"))));
  const shA = shooters(startersA), shB = shooters(startersB);
  if (Math.abs(shA - shB) >= 2)
    notes.push({
      side: shA > shB ? "a" : "b",
      text: `Spacing: ${Math.max(shA, shB)} starting shooters vs ${Math.min(shA, shB)}${rs.id === "pre3" ? " — muted without a three-point line" : rs.id === "freedom" ? " — amplified under freedom-of-movement rules" : ""}.`,
    });
  const anA = anchor(startersA), anB = anchor(startersB);
  if (Math.abs(anA - anB) >= 6)
    notes.push({ side: anA > anB ? "a" : "b", text: `Interior: the stronger rim/glass anchor (${Math.round(Math.max(anA, anB))} vs ${Math.round(Math.min(anA, anB))}).` });
  const plA = maxOr(startersA.map((s) => val(s, "pla"))), plB = maxOr(startersB.map((s) => val(s, "pla")));
  if (Math.abs(plA - plB) >= 6)
    notes.push({ side: plA > plB ? "a" : "b", text: `Creation: the better primary playmaker (${Math.round(Math.max(plA, plB))} vs ${Math.round(Math.min(plA, plB))}).` });
  if (bench.a != null && bench.b != null && Math.abs(bench.a - bench.b) >= 3)
    notes.push({ side: bench.a > bench.b ? "a" : "b", text: `Depth: stronger second unit (avg overall ${Math.round(Math.max(bench.a, bench.b))} vs ${Math.round(Math.min(bench.a, bench.b))}).` });
  else if ((bench.a == null) !== (bench.b == null))
    notes.push({ side: bench.a != null ? "a" : "b", text: "Depth: only one roster has a bench at all." });
  const ht = (xs: Stint[]) => {
    const h = xs.map((s) => s.player.ht).filter((v): v is number => v != null);
    return h.length ? avg(h) : null;
  };
  const heightA = ht(startersA), heightB = ht(startersB);
  if (heightA && heightB && Math.abs(heightA - heightB) >= 1.5)
    notes.push({ side: heightA > heightB ? "a" : "b", text: `Size: starting five is ${Math.abs(heightA - heightB).toFixed(1)}″ taller on average.` });
  if (notes.length === 0) notes.push({ side: "both", text: "No structural mismatch: the rosters are built on similar profiles." });
  return { ruleSet: rs, slots, profile, bench, benchPairs, notes, heightA, heightB };
}

// ---------------------------------------------------------------- future simulation hook
export interface SimulationResult {
  scoreA: number;
  scoreB: number;
  method: string;
  /** a simulation must report its own validation status; the UI shows it verbatim */
  validation: "unvalidated" | "backtested";
}
export interface SimulationEngine {
  id: string;
  simulate(a: Stint[], b: Stint[], rs: RuleSetEra, seed: number): SimulationResult;
}
/** possession-v0 (lib/sim.ts): an exhibition model tuned for plausibility, not backtested. `a` is the home side. */
export const SIMULATION_ENGINES: SimulationEngine[] = [{ id: SIM_ENGINE_ID, simulate: (a, b, rs, seed) => simulateGame(a, b, rs, seed) }];

/** Decides a tournament pairing. The user is always an adjudicator; a registered SimulationEngine becomes
 *  one too, and its result is shown with its declared validation status, never as settled fact. */
export interface Adjudicator {
  id: string;
  label: string;
  /** null = this adjudicator needs a human decision */
  decide(a: Stint[], b: Stint[], rs: RuleSetEra, seed: number): { winner: "a" | "b"; result: SimulationResult } | null;
}
export const USER_ADJUDICATOR: Adjudicator = { id: "user", label: "Your call", decide: () => null };
export const ADJUDICATORS: Adjudicator[] = [
  USER_ADJUDICATOR,
  ...SIMULATION_ENGINES.map((e): Adjudicator => ({
    id: e.id,
    label: `Simulation: ${e.id}`,
    decide: (a, b, rs, seed) => {
      if (a.length < 5 || b.length < 5) return null; // a game needs five a side
      const result = e.simulate(a, b, rs, seed);
      return { winner: result.scoreA >= result.scoreB ? "a" : "b", result };
    },
  })),
];
