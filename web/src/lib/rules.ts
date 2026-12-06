// Structured, machine-readable roster constraints.
//
//   CandidateRule  filters individual player-season stints (stage 1: eligibility)
//   RosterRule     constrains the roster as a whole (stage 3: construction), always hard
//   Preference     soft bonus/penalty applied during scoring (stage 2)
//
// Every rule has a deterministic evaluator and a short human description, so challenges
// are data, not prose, and can be composed freely.

import type { AttrKey, Position, Stint, Universe } from "./types";
import { ATTR_LABEL, decadeOf, heightLabel } from "./types";

type Range = { min?: number; max?: number };
export type CareerField = "mvps" | "rings" | "allStars" | "allNba" | "allDef" | "dpoys" | "smoys" | "roys" | "franchiseCount" | "seasons";
export type SeasonStat = "ppg" | "rpg" | "apg" | "spg" | "bpg" | "fg3p" | "fg3a" | "ftp" | "tsp" | "per" | "bpm" | "ws48" | "mpg" | "g" | "usg";

export type CandidateRule =
  | { kind: "franchise"; ids: string[] }
  | { kind: "conference"; value: "East" | "West" }
  | { kind: "division"; value: string }
  | { kind: "seasons"; from?: number; to?: number }
  | { kind: "decades"; values: number[] }
  | { kind: "age"; min?: number; max?: number }
  | { kind: "position"; any: Position[] }
  | { kind: "height"; min?: number; max?: number }
  | { kind: "weight"; min?: number; max?: number }
  | { kind: "draftYear"; values: number[] }
  | { kind: "draftRound"; values: number[] }
  | { kind: "draftPick"; min?: number; max?: number }
  | { kind: "undrafted" }
  | { kind: "college"; any: string[] }
  | { kind: "career"; field: CareerField; min?: number; max?: number }
  | { kind: "seasonFlag"; flag: "allStar" | "ring" | "mvp" | "dpoy" | "smoy" | "roy" | "allNba" | "allDef" | "rookie" | "final" }
  | { kind: "stat"; stat: SeasonStat; min?: number; max?: number }
  | { kind: "attr"; attr: AttrKey; min?: number; max?: number }
  | { kind: "tag"; any: string[] }
  | { kind: "eliteSkills"; exactly: number; threshold: number }
  | { kind: "hof"; value: boolean }
  | { kind: "not"; rule: CandidateRule }
  | { kind: "anyOf"; rules: CandidateRule[] };

export type RosterRule =
  | { kind: "uniquePlayer" }
  | { kind: "maxPerFranchise"; n: number }
  | { kind: "minDecades"; n: number }
  | { kind: "onePerDecade"; decades: number[] }
  | { kind: "minWith"; n: number; rule: CandidateRule; label: string }
  | { kind: "maxWith"; n: number; rule: CandidateRule; label: string }
  | { kind: "sameGroup"; by: "draftYear" | "college" | "franchise"; label: string };

export interface Preference {
  rule: CandidateRule;
  weight: number; // added to normalized objective score (0-100 scale) when the rule matches
  label: string;
}

export interface RuleSet {
  candidate: CandidateRule[];
  roster: RosterRule[];
  prefer: Preference[];
}

// ---------------------------------------------------------------- evaluation
const inRange = (v: number | null | undefined, r: Range) =>
  v != null && (r.min == null || v >= r.min) && (r.max == null || v <= r.max);

export function careerValue(s: Stint, f: CareerField): number {
  const p = s.player;
  if (f === "franchiseCount") return p.franchises.filter((x) => x !== "DEFUNCT").length;
  return p[f] as number;
}

export function matches(rule: CandidateRule, s: Stint, U: Universe): boolean {
  const p = s.player;
  switch (rule.kind) {
    case "franchise":
      return rule.ids.includes(s.fr);
    case "conference":
      return U.franchiseById.get(s.fr)?.conf === rule.value;
    case "division":
      return U.franchiseById.get(s.fr)?.div === rule.value;
    case "seasons":
      return inRange(s.season, { min: rule.from, max: rule.to });
    case "decades":
      return rule.values.includes(decadeOf(s.season));
    case "age":
      return inRange(s.age, rule);
    case "position":
      return s.pos != null && rule.any.includes(s.pos);
    case "height":
      return inRange(p.ht, rule);
    case "weight":
      return inRange(p.wt, rule);
    case "draftYear":
      return p.draft != null && rule.values.includes(p.draft.year);
    case "draftRound":
      return p.draft?.round != null && rule.values.includes(p.draft.round);
    case "draftPick":
      return inRange(p.draft?.pick, rule);
    case "undrafted":
      return p.undrafted;
    case "college":
      return p.colleges.some((c) => rule.any.includes(c));
    case "career":
      return inRange(careerValue(s, rule.field), rule);
    case "seasonFlag":
      switch (rule.flag) {
        case "rookie":
          return s.exp === 1;
        case "final":
          return p.finalSeason === s.season;
        case "allNba":
          return s.allNba != null;
        case "allDef":
          return s.allDef != null;
        default:
          return Boolean(s[rule.flag]);
      }
    case "stat":
      return inRange(s[rule.stat] as number | null, rule);
    case "attr":
      return inRange(s.A[rule.attr], rule);
    case "tag":
      return s.tags.some((t) => rule.any.includes(t));
    case "eliteSkills": {
      const skills: AttrKey[] = ["sco", "sho", "pla", "reb", "def", "rim"];
      return skills.filter((k) => (s.A[k] ?? 0) >= rule.threshold).length === rule.exactly;
    }
    case "hof":
      return p.hof === rule.value;
    case "not":
      return !matches(rule.rule, s, U);
    case "anyOf":
      return rule.rules.some((r) => matches(r, s, U));
  }
}

export const eligible = (s: Stint, rules: CandidateRule[], U: Universe) => rules.every((r) => matches(r, s, U));

// ---------------------------------------------------------------- descriptions
const rangeText = (r: Range, unit = "") =>
  r.min != null && r.max != null
    ? `${r.min}–${r.max}${unit}`
    : r.min != null
      ? `≥ ${r.min}${unit}`
      : `≤ ${r.max}${unit}`;

const CAREER_TEXT: Record<CareerField, string> = {
  mvps: "career MVPs",
  rings: "career titles",
  allStars: "career All-Star selections",
  allNba: "career All-NBA selections",
  allDef: "career All-Defense selections",
  dpoys: "career DPOY awards",
  smoys: "career Sixth Man awards",
  roys: "Rookie of the Year awards",
  franchiseCount: "career franchises",
  seasons: "career seasons",
};

const FLAG_TEXT: Record<string, string> = {
  allStar: "All-Star season",
  ring: "Championship season",
  mvp: "MVP season",
  dpoy: "DPOY season",
  smoy: "Sixth Man of the Year season",
  roy: "Rookie of the Year season",
  allNba: "All-NBA season",
  allDef: "All-Defense season",
  rookie: "Rookie season",
  final: "Final career season",
};

export function describe(rule: CandidateRule, U?: Universe): string {
  switch (rule.kind) {
    case "franchise":
      return rule.ids.map((id) => U?.franchiseById.get(id)?.name ?? id).join(" / ") + " seasons only";
    case "conference":
      return `${rule.value}ern Conference franchises`;
    case "division":
      return `${rule.value} Division franchises`;
    case "seasons":
      return `Seasons ${rule.from ?? "…"}–${rule.to ?? "…"}`;
    case "decades":
      return rule.values.map((d) => `${d}s`).join(", ");
    case "age":
      return `Age ${rangeText(rule)}`;
    case "position":
      return rule.any.join("/");
    case "height":
      return rule.min != null && rule.max == null
        ? `${heightLabel(rule.min)} or taller`
        : rule.max != null && rule.min == null
          ? `Under ${heightLabel(rule.max + 1)}`
          : `Height ${heightLabel(rule.min ?? 0)}–${heightLabel(rule.max ?? 0)}`;
    case "weight":
      return `Weight ${rangeText(rule, " lb")}`;
    case "draftYear":
      return `${rule.values.join(", ")} draft class`;
    case "draftRound":
      return rule.values.map((r) => (r === 1 ? "First" : r === 2 ? "Second" : `Round ${r}`)).join("/") + "-round picks";
    case "draftPick":
      return `Pick ${rangeText(rule)}`;
    case "undrafted":
      return "Undrafted";
    case "college":
      return rule.any.join(" / ");
    case "career":
      return rule.max === 0 ? `No ${CAREER_TEXT[rule.field]}` : `${rangeText(rule)} ${CAREER_TEXT[rule.field]}`;
    case "seasonFlag":
      return FLAG_TEXT[rule.flag];
    case "stat":
      return `${rule.stat.toUpperCase()} ${rangeText(rule)}`;
    case "attr":
      return `${ATTR_LABEL[rule.attr]} ${rangeText(rule)}`;
    case "tag":
      return rule.any.join(" / ");
    case "eliteSkills":
      return `Exactly ${rule.exactly} elite skill (≥ ${rule.threshold})`;
    case "hof":
      return rule.value ? "Hall of Famers" : "Not in the Hall of Fame";
    case "not":
      return `Not: ${describe(rule.rule, U)}`;
    case "anyOf":
      return rule.rules.map((r) => describe(r, U)).join(" or ");
  }
}

export function describeRoster(rule: RosterRule, U?: Universe): string {
  switch (rule.kind) {
    case "uniquePlayer":
      return "One season per player";
    case "maxPerFranchise":
      return `Max ${rule.n} per franchise`;
    case "minDecades":
      return `At least ${rule.n} decades represented`;
    case "onePerDecade":
      return `One from each: ${rule.decades.map((d) => `${d}s`).join(", ")}`;
    case "minWith":
      return `At least ${rule.n} × ${rule.label}`;
    case "maxWith":
      return `At most ${rule.n} × ${rule.label}`;
    case "sameGroup":
      return rule.label;
  }
  void U;
}

// ---------------------------------------------------------------- roster compliance
export interface Compliance {
  label: string;
  ok: boolean;
  detail: string;
  hard: true;
}

export function groupKey(s: Stint, by: "draftYear" | "college" | "franchise"): string | null {
  if (by === "draftYear") return s.player.draft ? String(s.player.draft.year) : null;
  if (by === "college") return s.player.colleges[0] ?? null;
  return s.fr;
}

export function rosterCompliance(roster: Stint[], rules: RuleSet, size: number, U: Universe): Compliance[] {
  const out: Compliance[] = [];
  out.push({ label: `Roster of ${size}`, ok: roster.length === size, detail: `${roster.length}/${size} filled`, hard: true });
  const badCand = roster.filter((s) => !eligible(s, rules.candidate, U));
  out.push({
    label: "Every player-season meets eligibility",
    ok: badCand.length === 0,
    detail: badCand.length ? `Ineligible: ${badCand.map((s) => s.player.name).join(", ")}` : `${roster.length} eligible`,
    hard: true,
  });
  for (const r of rules.roster) {
    const label = describeRoster(r, U);
    switch (r.kind) {
      case "uniquePlayer": {
        const ids = roster.map((s) => s.pid);
        const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
        out.push({ label, ok: dup.length === 0, detail: dup.length ? "Duplicate player" : "No duplicates", hard: true });
        break;
      }
      case "maxPerFranchise": {
        const c = new Map<string, number>();
        roster.forEach((s) => c.set(s.fr, (c.get(s.fr) ?? 0) + 1));
        const worst = [...c.entries()].sort((a, b) => b[1] - a[1])[0];
        out.push({ label, ok: !worst || worst[1] <= r.n, detail: worst ? `Most: ${worst[0]} × ${worst[1]}` : "—", hard: true });
        break;
      }
      case "minDecades": {
        const d = new Set(roster.map((s) => decadeOf(s.season)));
        out.push({ label, ok: d.size >= r.n, detail: `${d.size} decades`, hard: true });
        break;
      }
      case "onePerDecade": {
        const missing = r.decades.filter((d) => !roster.some((s) => decadeOf(s.season) === d));
        out.push({ label, ok: missing.length === 0, detail: missing.length ? `Missing ${missing.map((d) => `${d}s`).join(", ")}` : "All decades covered", hard: true });
        break;
      }
      case "minWith": {
        const n = roster.filter((s) => matches(r.rule, s, U)).length;
        out.push({ label, ok: n >= r.n, detail: `${n} on roster`, hard: true });
        break;
      }
      case "maxWith": {
        const n = roster.filter((s) => matches(r.rule, s, U)).length;
        out.push({ label, ok: n <= r.n, detail: `${n} on roster`, hard: true });
        break;
      }
      case "sameGroup": {
        const keys = new Set(roster.map((s) => groupKey(s, r.by)));
        out.push({ label, ok: keys.size <= 1 && !keys.has(null), detail: [...keys].join(", ") || "—", hard: true });
        break;
      }
    }
  }
  return out;
}
