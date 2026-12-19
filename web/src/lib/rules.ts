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
export type SeasonStat = "ppg" | "rpg" | "apg" | "spg" | "bpg" | "fg3p" | "fg3a" | "ftp" | "tsp" | "per" | "bpm" | "ws48" | "mpg" | "g" | "usg" | "mvpShare";
export type Kin = "father" | "son" | "brother";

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
  | { kind: "seasonFlag"; flag: "allStar" | "ring" | "mvp" | "dpoy" | "smoy" | "roy" | "allNba" | "allDef" | "rookie" | "final" | "traded" | "finalist" }
  | { kind: "stat"; stat: SeasonStat; min?: number; max?: number }
  | { kind: "attr"; attr: AttrKey; min?: number; max?: number }
  | { kind: "tag"; any: string[] }
  /** exactly N of the six core skills ≥ threshold; optionally every other core skill ≤ othersMax */
  | { kind: "eliteSkills"; exactly: number; threshold: number; othersMax?: number }
  | { kind: "hof"; value: boolean }
  /** born in one of these calendar years */
  | { kind: "bornYear"; values: number[] }
  /** family name, suffixes (Jr., III) aside */
  | { kind: "surname"; any: string[] }
  /** the share of its games the player's team won that season (0-1) */
  | { kind: "teamRecord"; min?: number; max?: number }
  /** a country he could be picked for: see Player.nations */
  | { kind: "nation"; any: string[]; label?: string }
  /** any country but the United States */
  | { kind: "international" }
  /** has a father, a son or a brother who also played in the league */
  | { kind: "family"; any: Kin[] }
  | { kind: "left" }
  /** also played in the ABA (his NBA seasons are what count here) */
  | { kind: "aba" }
  | { kind: "noCollege" }
  /** a named group of players: an Olympic squad */
  | { kind: "players"; ids: string[]; label: string }
  | { kind: "not"; rule: CandidateRule }
  | { kind: "anyOf"; rules: CandidateRule[] };

export type RosterRule =
  | { kind: "uniquePlayer" }
  | { kind: "maxPerFranchise"; n: number }
  | { kind: "minDecades"; n: number }
  /** at least one player-season from each listed decade */
  | { kind: "onePerDecade"; decades: number[] }
  /** at least n matching players; scope "starters" counts only the starting five */
  | { kind: "minWith"; n: number; rule: CandidateRule; label: string; scope?: "starters" }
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
  if (f === "franchiseCount") return p.franchises.length;
  return p[f] as number;
}

export function matches(rule: CandidateRule, s: Stint, U: Universe): boolean {
  const p = s.player;
  switch (rule.kind) {
    case "franchise":
      return rule.ids.includes(s.fr);
    case "conference":
      return s.conf === rule.value;
    case "division":
      return s.div === rule.value;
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
      return p.undrafted === true;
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
        case "traded":
          return s.traded;
        case "finalist":
          return U.league.get(s.season)?.runnerUp === s.team;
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
      const vals = CORE_SKILLS.map((k) => s.A[k]);
      const elite = vals.filter((v) => (v ?? 0) >= rule.threshold).length;
      if (elite !== rule.exactly) return false;
      return rule.othersMax == null || vals.every((v) => v == null || v >= rule.threshold || v <= rule.othersMax!);
    }
    case "hof":
      return p.hof === rule.value;
    case "bornYear":
      return p.born != null && rule.values.includes(Number(p.born.slice(0, 4)));
    case "surname":
      return rule.any.includes(surname(p.name));
    case "teamRecord":
      return s.teamW != null && s.teamL != null && s.teamW + s.teamL > 0 && inRange(s.teamW / (s.teamW + s.teamL), rule);
    case "nation":
      return p.nations.some((n) => rule.any.includes(n));
    case "international":
      return p.nations.length > 0;
    case "family":
      return rule.any.some((k) => (k === "father" ? p.fatherOf : k === "son" ? p.sonOf : p.brotherOf).length > 0);
    case "left":
      return p.left;
    case "aba":
      return p.aba;
    case "noCollege":
      return p.colleges.length === 0;
    case "players":
      return rule.ids.includes(s.pid);
    case "not":
      return !matches(rule.rule, s, U);
    case "anyOf":
      return rule.rules.some((r) => matches(r, s, U));
  }
}

/** "Larry Nance Jr." -> "Nance"; "John Lucas III" -> "Lucas" */
export const surname = (name: string) => name.split(" ").filter((w) => !/^(Jr\.?|Sr\.?|II|III|IV)$/.test(w)).pop() ?? name;

export const CORE_SKILLS: AttrKey[] = ["sco", "sho", "pla", "reb", "def", "rim"];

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
  traded: "A season in which he was traded",
  finalist: "Lost the Finals that season",
};
const KIN_TEXT: Record<Kin, string> = { father: "a son", son: "a father", brother: "a brother" };
const pct = (v: number) => `${Math.round(v * 100)}%`;

export function describe(rule: CandidateRule, U?: Universe): string {
  switch (rule.kind) {
    case "franchise":
      return rule.ids.map((id) => U?.franchiseById.get(id)?.name ?? id).join(" / ") + " seasons only";
    case "conference":
      return `${rule.value} (as aligned that season)`;
    case "division":
      return `${rule.value} Division (as aligned that season)`;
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
      return rule.stat === "mvpShare" ? `MVP vote share ${rangeText(rule)}` : `${rule.stat.toUpperCase()} ${rangeText(rule)}`;
    case "attr":
      return `${ATTR_LABEL[rule.attr]} ${rangeText(rule)}`;
    case "tag":
      return rule.any.join(" / ");
    case "eliteSkills":
      return `Exactly ${rule.exactly} elite skill (≥ ${rule.threshold})${rule.othersMax != null ? `, all others ≤ ${rule.othersMax}` : ""}`;
    case "hof":
      return rule.value ? "Hall of Famers" : "Not in the Hall of Fame";
    case "bornYear":
      return `Born in ${rule.values.join(" or ")}`;
    case "surname":
      return `Named ${rule.any.join(" or ")}`;
    case "teamRecord":
      return rule.min != null && rule.max == null
        ? `His team won at least ${pct(rule.min)} of its games`
        : rule.max != null && rule.min == null
          ? `His team won no more than ${pct(rule.max)} of its games`
          : `His team won ${pct(rule.min ?? 0)}–${pct(rule.max ?? 1)} of its games`;
    case "nation":
      return rule.label ?? rule.any.join(" / ");
    case "international":
      return "From outside the United States";
    case "family":
      return `Has ${rule.any.map((k) => KIN_TEXT[k]).join(" or ")} who played in the league`;
    case "left":
      return "Left-handed (a short list of well-known cases)";
    case "aba":
      return "Also played in the ABA";
    case "noCollege":
      return "No college";
    case "players":
      return rule.label;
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
      return `At least one from each: ${rule.decades.map((d) => `${d}s`).join(", ")}`;
    case "minWith":
      return `At least ${rule.n} × ${rule.label}${rule.scope === "starters" ? " in the starting five" : ""}`;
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

/** Every group a stint belongs to (a player can have attended several colleges). */
export function groupKeys(s: Stint, by: "draftYear" | "college" | "franchise"): string[] {
  if (by === "draftYear") return s.player.draft ? [String(s.player.draft.year)] : [];
  if (by === "college") return s.player.colleges;
  return [s.fr];
}

/** Groups shared by every stint on the roster. */
export function commonGroups(roster: Stint[], by: "draftYear" | "college" | "franchise"): string[] {
  if (!roster.length) return [];
  return roster.slice(1).reduce((acc, s) => acc.filter((k) => groupKeys(s, by).includes(k)), groupKeys(roster[0], by));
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
        const pool = r.scope === "starters" ? roster.slice(0, 5) : roster;
        const n = pool.filter((s) => matches(r.rule, s, U)).length;
        out.push({ label, ok: n >= r.n, detail: `${n} ${r.scope === "starters" ? "starting" : "on roster"}`, hard: true });
        break;
      }
      case "maxWith": {
        const n = roster.filter((s) => matches(r.rule, s, U)).length;
        out.push({ label, ok: n <= r.n, detail: `${n} on roster`, hard: true });
        break;
      }
      case "sameGroup": {
        const common = commonGroups(roster, r.by);
        out.push({ label, ok: roster.length > 0 && common.length > 0, detail: common.join(", ") || "No shared group", hard: true });
        break;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- untrusted input (share links)
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const optNum = (v: unknown) => v === undefined || (typeof v === "number" && Number.isFinite(v));
const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const numArr = (v: unknown) => Array.isArray(v) && v.every(num);
const strArr = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "string");
const range = (r: Record<string, unknown>) => optNum(r.min) && optNum(r.max);
const CAREER_FIELDS = Object.keys(CAREER_TEXT);
const FLAGS = Object.keys(FLAG_TEXT);
const STATS: SeasonStat[] = ["ppg", "rpg", "apg", "spg", "bpg", "fg3p", "fg3a", "ftp", "tsp", "per", "bpm", "ws48", "mpg", "g", "usg", "mvpShare"];

/** Full shape check of a candidate rule from an untrusted source: every field its evaluator reads. */
export function isCandidateRule(v: unknown, depth = 0): v is CandidateRule {
  if (!isObj(v) || typeof v.kind !== "string" || depth > 8) return false;
  switch (v.kind) {
    case "franchise": return strArr(v.ids);
    case "conference": return v.value === "East" || v.value === "West";
    case "division": return typeof v.value === "string";
    case "seasons": return optNum(v.from) && optNum(v.to);
    case "decades": case "draftYear": case "draftRound": return numArr(v.values);
    case "age": case "height": case "weight": case "draftPick": return range(v);
    case "position": case "college": case "tag": return strArr(v.any);
    case "undrafted": return true;
    case "career": return CAREER_FIELDS.includes(v.field as string) && range(v);
    case "seasonFlag": return FLAGS.includes(v.flag as string);
    case "stat": return STATS.includes(v.stat as SeasonStat) && range(v);
    case "attr": return Object.hasOwn(ATTR_LABEL, v.attr as string) && range(v);
    case "eliteSkills": return num(v.exactly) && num(v.threshold) && optNum(v.othersMax);
    case "hof": return typeof v.value === "boolean";
    case "bornYear": return numArr(v.values);
    case "surname": return strArr(v.any);
    case "teamRecord": return range(v);
    case "nation": return strArr(v.any) && (v.label === undefined || typeof v.label === "string");
    case "international": case "left": case "aba": case "noCollege": return true;
    case "family": return Array.isArray(v.any) && v.any.every((k) => k === "father" || k === "son" || k === "brother");
    case "players": return strArr(v.ids) && typeof v.label === "string";
    case "not": return isCandidateRule(v.rule, depth + 1);
    case "anyOf": return Array.isArray(v.rules) && v.rules.every((r) => isCandidateRule(r, depth + 1));
    default: return false;
  }
}

export function isRosterRule(v: unknown): v is RosterRule {
  if (!isObj(v)) return false;
  switch (v.kind) {
    case "uniquePlayer": return true;
    case "maxPerFranchise": case "minDecades": return num(v.n);
    case "onePerDecade": return numArr(v.decades);
    case "minWith": return num(v.n) && isCandidateRule(v.rule) && typeof v.label === "string" && (v.scope === undefined || v.scope === "starters");
    case "maxWith": return num(v.n) && isCandidateRule(v.rule) && typeof v.label === "string";
    case "sameGroup": return ["draftYear", "college", "franchise"].includes(v.by as string) && typeof v.label === "string";
    default: return false;
  }
}

export function isRuleSet(v: unknown): v is RuleSet {
  return (
    isObj(v) &&
    Array.isArray(v.candidate) && v.candidate.every((r) => isCandidateRule(r)) &&
    Array.isArray(v.roster) && v.roster.every(isRosterRule) &&
    Array.isArray(v.prefer) && v.prefer.every((p) => isObj(p) && isCandidateRule(p.rule) && num(p.weight) && typeof p.label === "string")
  );
}
