// A scouting report on one pool team: how its starting five reads to the simulator next to every other team on the
// ladder, where it is strong and where it can be got at, and how the simulator actually plays its roster (who is on
// the floor for how long, and who takes the shots). Everything here is read from the same numbers lib/sim.ts uses:
// the attribute ratings, the rotation, usage-weighted shot shares and each rule set's emphasis. Two parts of it are
// simulation results, from the games every team played when the pool was built (lib/power.ts): the outlook (where
// the team stands and what its own rules are worth to it) and how it plays
// (its scoring, its threes, its passing).

import { powerOf, powerText, type League } from "./league";
import { seriesChance } from "./odds";
import type { LeagueTeam, RealSeason, TeamKind } from "./leagueDef";
import { COMPARE_KEYS, RULE_SETS, type RuleSetEra } from "./matchup";
import { planMinutes, shotShare } from "./sim";
import { ATTR_LABEL, seasonLabel, type AttrKey, type Stint } from "./types";

export const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

const val = (s: Stint, k: AttrKey) => s.A[k] ?? 50;
const avg = (xs: number[]) => (xs.length ? xs.reduce((t, v) => t + v, 0) / xs.length : 0);
const surname = (s: Stint) => s.player.name.split(" ").filter((w) => !/^(jr\.?|sr\.?|i{2,3}|iv)$/i.test(w)).slice(-1)[0];

/**
 * A five as the simulator reads it: playmaking and rim protection count the best man half and the five's average
 * half (one great passer or shot-blocker carries a lineup); the rest are the five's averages.
 */
function fiveProfile(five: Stint[]): Record<AttrKey, number> {
  const out = {} as Record<AttrKey, number>;
  for (const k of COMPARE_KEYS) {
    const v = five.map((s) => val(s, k));
    out[k] = k === "pla" || k === "rim" ? 0.5 * Math.max(...v) + 0.5 * avg(v) : avg(v);
  }
  return out;
}

interface TeamNumbers {
  five: Record<AttrKey, number>;
  height: number | null;
  bench: number | null;
}

function numbersOf(roster: Stint[]): TeamNumbers {
  const starters = roster.slice(0, 5);
  const hs = starters.map((s) => s.player.ht).filter((h): h is number => h != null);
  const bench = roster.slice(5, 10);
  return {
    five: fiveProfile(starters),
    height: hs.length ? avg(hs) : null,
    bench: bench.length ? avg(bench.map((s) => val(s, "ovr"))) : null,
  };
}

/** 1 = the highest of `all`; ties share the better rank. */
const rankIn = (all: number[], v: number) => 1 + all.filter((x) => x > v + 1e-9).length;

export interface Dim { key: AttrKey; label: string; v: number; rank: number; median: number; homeWeight: number }
export interface RotationLine {
  s: Stint;
  min: number;
  /** share of the team's shots he takes over a game, as the simulator draws them */
  shots: number;
  role: "starter" | "reserve" | "out";
  /** for a reserve: the starters whose minutes he takes */
  covers: Stint[];
}
/** The report as a page of a magazine (components/scoutsheet.tsx): every line of it written by rule from the numbers. */
export interface Sheet {
  /** what the team is, under its name */
  subtitle: string;
  /** three things to know at a glance: its offence, its defence and its most marked trait */
  glance: { icon: "offence" | "defence" | "trait"; title: string; sub: string }[];
  takeaways: { strength: string; question: string; risk: string };
  /** the starting five as it sets up: who has the ball (a slot, 0 = PG) and the two men it goes to */
  look: { names: string[]; from: number; to: number[] };
  /** over and under the diagram, where it is not the simulation's guess: a real team's is drawn from its season */
  lookTitle?: string;
  lookNote?: string;
  /** the best five the roster can put out, in position order; `same` when that is the five that starts */
  love: { five: Stint[]; same: boolean; note: string };
  headline: string;
  lead: string[];
  sections: { title: string; body: string }[];
  /** under the verdict: what its strength means over a series */
  series: string;
  /** a real team's verdict is its season; an invented one keeps the read on its ratings (Scout.verdict) */
  verdict?: string;
}

export interface Scout {
  sheet: Sheet;
  /** where the team stands and what the simulation makes of it; and how it plays. Sentences, in order. */
  outlook: string[];
  style: string[];
  n: number;
  dims: Dim[];
  height: { v: number | null; rank: number | null };
  bench: { v: number | null; rank: number | null; startersRank: number };
  verdict: string;
  strengths: string[];
  weaknesses: string[];
  beat: string[];
  rotation: RotationLine[];
  usage: { sum: number; from: number } | null;
  courts: { rs: RuleSetEra; score: number }[];
}

/** What a rating means in a sentence about the man who carries it. */
function carrier(key: AttrKey, five: Stint[]): string {
  const best = [...five].sort((a, b) => val(b, key) - val(a, key))[0];
  const n = surname(best);
  const one = (v: number | null) => (v == null ? null : v.toFixed(1));
  switch (key) {
    case "sco": return `${n} leads it (${one(best.ppg) ?? "–"} points a game in ${seasonLabel(best.season)})`;
    case "sho": {
      const k = five.filter((s) => val(s, "sho") >= 70).length;
      const deep = five.filter((s) => s.fg3p != null && (s.fg3a ?? 0) >= 2).sort((a, b) => b.fg3p! - a.fg3p!)[0];
      return `${k} of the five rate 70 or better as shooters${deep ? `; ${surname(deep)} hit ${(deep.fg3p! * 100).toFixed(1)}% from three` : ""}`;
    }
    case "pla": return `${n} runs it (${one(best.apg) ?? "–"} assists a game)`;
    case "reb": return `${n} owns the glass (${one(best.rpg) ?? "–"} rebounds a game)`;
    case "def": return `${n} anchors it${best.allDef ? ` (All-Defensive ${best.allDef} that season)` : best.dpoy ? " (Defensive Player of the Year)" : ""}`;
    case "rim": return `${n} guards the rim (${one(best.bpg) ?? "–"} blocks a game)`;
    default: return "";
  }
}

/** How an opponent goes at a team whose weakest area is `key`, in the terms the simulator plays by. */
const ATTACK: Partial<Record<AttrKey, string>> = {
  sco: "Make someone else beat you: its scoring is the thinnest part of the five, so a defense that takes away the first option leaves shots to men who make fewer of them.",
  sho: "Pack the paint and dare it to shoot. Shooting is the thinnest part of its five: its threes go in less often than its other strengths suggest, and a crowded lane costs it more than it costs a team of shooters.",
  pla: "Pressure the ball. In the simulator a five's turnovers rise as its playmaking falls, and this is where it is lightest.",
  reb: "Crash the offensive glass. Its rebounding is its lowest mark, and every offensive rebound is another shot at it.",
  def: "Attack it one on one. Its team defense is its lowest mark, so good shooters and scorers make more of their shots against it.",
  rim: "Go to the rim. With little shot-blocking behind its defense, twos go in more often than against most teams near it.",
};

export function scoutTeam(base: League, order: LeagueTeam[], id: string): Scout {
  const t = base.teamById.get(id)!;
  const roster = base.rosters.get(id)!;
  const starters = roster.slice(0, 5);
  const all = order.map((x) => numbersOf(base.rosters.get(x.id)!));
  const me = numbersOf(roster);
  const n = all.length;
  const home = RULE_SETS.find((r) => r.id === t.homeEra) ?? RULE_SETS[RULE_SETS.length - 1];

  const dims: Dim[] = COMPARE_KEYS.map((key) => {
    const col = all.map((x) => x.five[key]).sort((a, b) => a - b);
    return { key, label: ATTR_LABEL[key], v: me.five[key], rank: rankIn(col, me.five[key]), median: col[Math.floor(col.length / 2)], homeWeight: home.emphasis[key] ?? 1 };
  });
  const heights = all.map((x) => x.height).filter((h): h is number => h != null);
  const benches = all.map((x) => x.bench).filter((b): b is number => b != null);
  const height = { v: me.height, rank: me.height == null ? null : rankIn(heights, me.height) };
  const startersAll = all.map((x) => avg(COMPARE_KEYS.map((k) => x.five[k])));
  const bench = { v: me.bench, rank: me.bench == null ? null : rankIn(benches, me.bench), startersRank: rankIn(startersAll, avg(COMPARE_KEYS.map((k) => me.five[k]))) };

  // ---- strengths: its best-ranked areas (at least one, however it ranks), each with the man who carries it
  const byRank = [...dims].sort((a, b) => a.rank - b.rank || b.v - a.v);
  const top = Math.max(3, Math.round(n * 0.08));
  const strong = byRank.filter((d) => d.rank <= top).slice(0, 3);
  if (!strong.length) strong.push(byRank[0]);
  const strengths = strong.map((d) => `${d.label}, ${ordinal(d.rank)} of ${n}: ${carrier(d.key, starters)}.`);
  if (height.rank != null && height.rank <= Math.round(n * 0.1)) strengths.push(`Size: the starters average ${inches(height.v!)}, ${ordinal(height.rank)} tallest of ${n}.`);
  if (bench.rank != null && bench.rank <= Math.round(n * 0.1)) strengths.push(`Depth: its reserves are the ${ordinal(bench.rank)} best second unit of ${n}, so the middle minutes do not let anyone back in.`);

  // ---- a real team that played together: the part of its record its players' ratings do not explain
  const edge = t.edge ?? 0;
  if (edge >= 0.005) strengths.push(`It played together, and it was better than its parts: fit, coaching and health the ratings cannot see. The simulator makes up the difference with ${(edge * 100).toFixed(1)} points of field-goal percentage, so it plays to its real net rating.`);

  // ---- weak spots: its lowest-ranked areas, said plainly even when they would be another team's strengths
  const weakest = byRank[byRank.length - 1];
  const weak = byRank.slice(-2).reverse().filter((d) => !strong.includes(d));
  const weaknesses = weak.map((d, i) =>
    `${d.label}, ${ordinal(d.rank)} of ${n}${i === 0 && d.rank <= n * 0.25 ? ", its lowest mark and still better than most" : i === 0 ? ", its lowest mark" : ""}: the best of it is ${surname([...starters].sort((a, b) => val(b, d.key) - val(a, d.key))[0])} at ${Math.round(Math.max(...starters.map((s) => val(s, d.key))))}.`);
  if (edge <= -0.005) weaknesses.push(`It played together, and it was worse than its parts. The simulator takes ${(-edge * 100).toFixed(1)} points of field-goal percentage off it, so it plays to its real net rating.`);
  if (height.rank != null && height.rank > n * 0.6) weaknesses.push(`Size: the starters average ${inches(height.v!)}, ${ordinal(height.rank)} of ${n}.`);
  if (bench.rank != null && bench.rank > bench.startersRank + n * 0.15) weaknesses.push(`The bench: ${ordinal(bench.rank)} of ${n}, well below the starting five (${ordinal(bench.startersRank)}). The reserves play the middle of each half.`);

  // ---- too many first options: usage was recorded from 1977-78; it is the share of his own team's possessions a man used
  const usgs = starters.map((s) => s.usg).filter((u): u is number => u != null);
  const usage = usgs.length >= 4 ? { sum: (usgs.reduce((a, b) => a + b, 0) * 5) / usgs.length, from: usgs.length } : null;

  // ---- rotation as the simulator plays it, and the shots each man takes over a game
  // (the plan: what each man is meant to play, lib/sim.ts planMinutes. A game then bends it: fouls, a close finish, a rout.)
  const plan = planMinutes(roster);
  // whole minutes that still add up to the team's total: round down, then give the spare minutes to the largest remainders
  const whole = plan.map(Math.floor);
  const spare = Math.round(plan.reduce((a, b) => a + b, 0)) - whole.reduce((a, b) => a + b, 0);
  plan.map((v, i) => ({ i, f: v - whole[i] })).sort((a, b) => b.f - a.f).slice(0, spare).forEach(({ i }) => whole[i]++);
  const weight = roster.map((s, i) => plan[i] * shotShare(s));
  const weightSum = weight.reduce((a, b) => a + b, 0) || 1;
  const POS = ["PG", "SG", "SF", "PF", "C"];
  const at = (s: Stint) => (s.pos ? POS.indexOf(s.pos) : 2);
  const rot: RotationLine[] = roster.map((s, i) => {
    // a reserve stands in at the positions nearest his own
    const covers = i < 5 || !plan[i] ? [] : starters.filter((st, slot) => Math.abs(at(s) - (st.pos ? POS.indexOf(st.pos) : slot)) <= 1);
    return { s, min: whole[i], shots: weight[i] / weightSum, role: i < 5 ? "starter" : plan[i] ? "reserve" : "out", covers };
  });
  if (usage && usage.sum > 115) {
    const squeezed = rot.slice(0, 5).filter((r) => r.s.usg != null).sort((a, b) => a.shots / a.s.usg! - b.shots / b.s.usg!)[0];
    weaknesses.push(
      `Too many first options: with their own teams the five used ${Math.round(usage.sum)}% of the possessions between them, and a five only has 100%.` +
      (squeezed ? ` Someone gives way: ${surname(squeezed.s)} used ${squeezed.s.usg!.toFixed(0)}% of his team's possessions that season and takes ${Math.round(squeezed.shots * 100)}% of the shots here.` : ""),
    );
  }

  // ---- courts: which rule set suits it best and worst (its ranks weighted by what each set rewards)
  const pct = (d: Dim) => 1 - (d.rank - 1) / Math.max(1, n - 1) - 0.5;
  const courts = RULE_SETS.map((rs) => ({ rs, score: dims.reduce((acc, d) => acc + pct(d) * ((rs.emphasis[d.key] ?? 1) - 1), 0) })).sort((a, b) => b.score - a.score);
  const best = courts[0], worst = courts[courts.length - 1];

  const beat: string[] = [];
  if (ATTACK[weakest.key]) beat.push(ATTACK[weakest.key]!);
  if (worst.rs.id !== best.rs.id) {
    const lost = dims.filter((d) => (worst.rs.emphasis[d.key] ?? 1) < 1).sort((a, b) => a.rank - b.rank)[0];
    beat.push(
      `Play it under ${worst.rs.label.toLowerCase()} rules (${worst.rs.years}), its worst court of the four` +
      (lost ? `: its ${lost.label.toLowerCase()}, ${ordinal(lost.rank)} of ${n}, counts for ×${(worst.rs.emphasis[lost.key] ?? 1).toFixed(2)} there.` : ".") +
      ` In the cup and on the ladder the home team's era sets the rules, so it takes a team that hosts in that era.` +
      (t.homeEra === best.rs.id ? ` Its own home court, ${best.rs.label.toLowerCase()}, is the one that suits it best.` : ""),
    );
  }
  if (bench.rank != null && bench.rank > bench.startersRank + n * 0.1) {
    const resMin = rot.filter((r) => r.role === "reserve").reduce((a, r) => a + r.min, 0);
    beat.push(`Win the middle of each half. Its reserves play ${resMin} of the 240 minutes, and they are the ${ordinal(bench.rank)} best second unit, against ${ordinal(bench.startersRank)} for the starters.`);
  }
  if (!beat.length) beat.push("There is no soft spot to aim at: it ranks high in everything the simulator weighs. Beat it with a better team, or on a good night.");

  const verdict = strong[0].rank > top
    ? `Its best area is ${strong[0].label.toLowerCase()} (${ordinal(strong[0].rank)} of ${n}); ${weakest.label.toLowerCase()} (${ordinal(weakest.rank)}) is where it can be got at.`
    : `${andList(strong.map((d) => d.label.toLowerCase()))} ${strong.length > 1 ? "are" : "is"} what it beats teams with; ` +
    `${weakest.label.toLowerCase()} (${ordinal(weakest.rank)} of ${n}) is where it can be got at.`;

  const outlook = outlookOf(base, order, t), style = styleOf(order, t, rot);
  const sheet = sheetOf(base, order, t, roster, { dims, strengths, beat, bench, usage, rot, weakest, outlook, style, height });
  return { sheet, outlook, style, n, dims, height, bench, verdict: verdict[0].toUpperCase() + verdict.slice(1), strengths, weaknesses, beat, rotation: rot, usage, courts };
}

// ---------------------------------------------------------------- the report as a page
const SUBTITLE: Record<TeamKind, string> = {
  season: "One real team, one season", decade: "A franchise's best of one decade", college: "One college's NBA alumni",
  franchise: "A franchise's best of all time", themed: "A cross-era roster built to a theme",
};
const POSN = ["PG", "SG", "SF", "PF", "C"];
const posOf = (s: Stint, fallback = 2) => (s.pos ? POSN.indexOf(s.pos) : fallback);
/** How a rank reads as a grade, among `n`. */
const grade = (rank: number, n: number) => { const f = rank / n; return f <= 0.08 ? "Elite" : f <= 0.25 ? "Strong" : f <= 0.6 ? "Solid" : f <= 0.85 ? "Thin" : "Poor"; };
const firstSentence = (x: string) => { const i = x.indexOf(". "); return i < 0 ? x : x.slice(0, i + 1); };

function sheetOf(
  base: League, order: LeagueTeam[], t: LeagueTeam, roster: Stint[],
  x: { dims: Dim[]; strengths: string[]; beat: string[]; bench: Scout["bench"]; usage: Scout["usage"]; rot: RotationLine[]; weakest: Dim; outlook: string[]; style: string[]; height: Scout["height"] },
): Sheet {
  const n = order.length;
  const starters = roster.slice(0, 5);
  const sim = t.sim;
  const p = powerOf(base, t);
  const dim = (k: AttrKey) => x.dims.find((d) => d.key === k)!;
  const sims = order.map((o) => o.sim).filter((s): s is NonNullable<typeof s> => !!s);
  // where its scoring and its defence rank among the pool's measured games; a Lab roster has none, so its ratings stand in
  const offRank = sim ? 1 + sims.filter((s) => s.off > sim.off + 1e-9).length : Math.round((dim("sco").rank + dim("sho").rank) / 2);
  const defRank = sim ? 1 + sims.filter((s) => s.def < sim.def - 1e-9).length : Math.round((dim("def").rank + dim("rim").rank) / 2);
  const per100 = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)}`;

  // ---- at a glance
  const three = sim ? Math.round(sim.tpr * 100) : null;
  const glance: Sheet["glance"] = [
    { icon: "offence", title: `${grade(offRank, n)} offence`,
      sub: sim ? `${per100(sim.off)} points per 100 possessions on an average game, ${ordinal(offRank)} of ${n}${three != null ? (three >= 30 ? "; lives on the three" : three < 8 ? "; all of it inside the arc" : "") : ""}` : `Scoring ${ordinal(dim("sco").rank)}, shooting ${ordinal(dim("sho").rank)} of ${n}` },
    { icon: "defence", title: `${grade(defRank, n)} defence`,
      sub: `${sim ? `Gives up ${per100(sim.def)} per 100 on an average game, ${ordinal(defRank)} best` : `Defense ${ordinal(dim("def").rank)} of ${n}`}; ${dim("rim").rank < dim("def").rank ? "protects the rim first" : "starts on the ball"}` },
  ];
  const home = sim?.home ?? null;
  const benchGap = x.bench.rank != null ? x.bench.rank - x.bench.startersRank : 0;
  glance.push(
    home != null && home >= 3 ? { icon: "trait", title: "A team of its time", sub: `${home.toFixed(1)} points better under its own era's rules than under another's` }
    : home != null && home <= -3 ? { icon: "trait", title: "Better on the road", sub: `${(-home).toFixed(1)} points better under other eras' rules than its own` }
    : x.bench.rank != null && x.bench.rank <= n * 0.1 ? { icon: "trait", title: "Deep bench", sub: `Its reserves are the ${ordinal(x.bench.rank)} best second unit of ${n}` }
    : benchGap > n * 0.25 ? { icon: "trait", title: "Top-heavy", sub: `The five rank ${ordinal(x.bench.startersRank)}, the reserves ${ordinal(x.bench.rank!)}` }
    : x.height.rank != null && x.height.rank <= n * 0.08 ? { icon: "trait", title: "Size everywhere", sub: `The ${ordinal(x.height.rank)} tallest starting five of ${n}` }
    : home != null && Math.abs(home) < 1 ? { icon: "trait", title: "Travels well", sub: "Much the same team under any era's rules" }
    : { icon: "trait", title: "No one thing", sub: "It is not built around a single edge" },
  );

  // ---- three takeaways
  const question =
    x.usage && x.usage.sum > 115 ? `Is there enough of the ball to go round? With their own teams the five used ${Math.round(x.usage.sum)}% of the possessions between them, and a five has 100%.`
    : home != null && home >= 3 ? `Can it win under someone else's rules? Against other eras it is ${home.toFixed(1)} points worse there than at home.`
    : benchGap > n * 0.2 ? `What happens when the starters sit? The five rank ${ordinal(x.bench.startersRank)} of ${n}; the reserves, ${ordinal(x.bench.rank!)}.`
    : three != null && three < 8 && t.homeEra !== "pre3" ? `Can it keep up without the three? Only ${three}% of its shots come from there.`
    : `Can it get by on its ${x.weakest.label.toLowerCase()}? It ranks ${ordinal(x.weakest.rank)} of ${n} there.`;
  const takeaways = { strength: firstSentence(x.strengths[0] ?? ""), question, risk: firstSentence(x.beat[0] ?? "") };

  // ---- how the five sets up: the point man, and the two men the ball goes to
  const pla = (s: Stint) => s.A.pla ?? 50;
  let from = 0;
  for (const group of [[0, 1], [2], [3, 4]]) {
    const at = starters.map((s, i) => ({ s, i })).filter(({ s, i }) => group.includes(posOf(s, i))).sort((a, b) => pla(b.s) - pla(a.s))[0];
    if (at) { from = at.i; break; }
  }
  const to = x.rot.slice(0, 5).map((r, i) => ({ i, v: r.shots })).filter((o) => o.i !== from).sort((a, b) => b.v - a.v).slice(0, 2).map((o) => o.i);
  const look = { names: starters.map(surname), from, to };

  // ---- the best five on the roster: by overall rating, with no more than two big men and at least one guard
  const ovr = (s: Stint) => s.A.ovr ?? 50;
  const pool = [...roster].sort((a, b) => ovr(b) - ovr(a));
  const best: Stint[] = [];
  for (const s of pool) {
    if (best.length === 5) break;
    const bigs = best.filter((b) => posOf(b) >= 3).length, guards = best.filter((b) => posOf(b) <= 1).length;
    if (posOf(s) >= 3 && bigs >= 2) continue;
    if (posOf(s) <= 1 && guards >= 3) continue;
    if (best.length === 4 && guards === 0 && posOf(s) > 1 && pool.some((o) => !best.includes(o) && posOf(o) <= 1)) continue;
    best.push(s);
  }
  for (const s of pool) if (best.length < 5 && !best.includes(s)) best.push(s);
  best.sort((a, b) => posOf(a) - posOf(b));
  const same = best.every((s) => starters.includes(s));
  const shooters = best.filter((s) => (s.A.sho ?? 0) >= 70).length;
  const runner = [...best].sort((a, b) => pla(b) - pla(a))[0];
  const anchor = [...best].sort((a, b) => (b.A.rim ?? 0) - (a.A.rim ?? 0))[0];
  const ins = best.filter((s) => !starters.includes(s)), outs = starters.filter((s) => !best.includes(s));
  const love = {
    five: best, same,
    note: (same ? "The five that starts is the best five it has. " : `${andList(ins.map(surname))} for ${andList(outs.map(surname))}. `) +
      `${shooters === 0 ? "No one in it rates 70 as a shooter" : `${shooters} of the five rate 70 or better as shooters`}, ` +
      (runner === anchor ? `and ${surname(runner)} both runs it and guards the rim behind it.` : `${surname(runner)} runs it and ${surname(anchor)} is the last line behind it.`),
  };

  // ---- the write-up
  const real = !!t.real;
  const offTop = offRank <= n * 0.1, defTop = defRank <= n * 0.1;
  const headline =
    offTop && defTop ? (p >= 25 ? "Good luck guarding all of this." : "No soft spot to aim at.")
    : offTop && defRank > n * 0.4 ? "They will outscore you. They have to."
    : defTop && offRank > n * 0.4 ? "Points are hard to come by."
    : real && p >= 9 ? "As good as the record says."
    : home != null && home >= 4 ? "A team of its time."
    : real && p >= 4 ? "A good team in fast company."
    : p < 3 ? "Honest, and outgunned."
    : offRank < defRank ? "The offence carries it." : "The defence carries it.";
  const def = dim("def"), rim = dim("rim"), reb = dim("reb");
  const reserves = x.rot.filter((r) => r.role === "reserve").slice(0, 3);
  const sections: Sheet["sections"] = [
    { title: "How they score", body: x.style.join(" ") },
    { title: "At the other end", body: `Defense ranks ${ordinal(def.rank)} of ${n}: ${carrier("def", starters)}. Rim protection ranks ${ordinal(rim.rank)}: ${carrier("rim", starters)}. On the glass it is ${ordinal(reb.rank)}: ${carrier("reb", starters)}.` },
    ...(reserves.length ? [{
      title: "Off the bench",
      body: `${surname(reserves[0].s)} is first off it, for about ${reserves[0].min} minutes${reserves.length > 1 ? `; then ${andList(reserves.slice(1).map((r) => `${surname(r.s)} (${r.min})`))}` : ""}.` +
        (x.bench.rank != null ? ` The reserves rank ${ordinal(x.bench.rank)} of ${n} as a second unit; the starters rank ${ordinal(x.bench.startersRank)}.` : ""),
    }] : []),
    { title: "Where they're vulnerable", body: x.beat.join(" ") },
  ];
  const sp = seriesChance(p);
  const series = `Against an average real NBA team it would win a best-of-seven ${sp > 0.99 ? "more than 99 times in 100" : sp < 0.01 ? "less than once in 100" : `${Math.round(sp * 100)}% of the time`}.`;
  // (sentences are joined from parts: no doubled spaces left between them)
  for (const s of sections) s.body = s.body.replace(/\s+/g, " ").trim();
  const sheet: Sheet = { subtitle: t.about ?? SUBTITLE[t.kind], glance, takeaways, look, love, headline, lead: x.outlook.slice(0, 2), sections, series };
  // a real team is written up from its season as it happened; what the simulation makes of it comes last
  const rung = order.findIndex((o) => o.id === t.id) + 1;
  return t.real?.rank && t.real.teams ? { ...sheet, ...seasonSheet(base, t, t.real, roster, { rung, n, home, p }) } : sheet;
}

// ---------------------------------------------------------------- a real team: its season as it happened
type Factor = "efg" | "tov" | "orb" | "ft" | "oefg" | "otov" | "drb" | "oft";
const pct1 = (v: number) => `${(v * 100).toFixed(1)}%`;
/** Each of the eight factors: what it is called, who did it and what they did, and the doubt it raises when it is low. */
const FACTOR: Record<Factor, { name: string; who: "they" | "opponents"; did: (r: RealSeason) => string; doubt: string }> = {
  efg: { name: "Shooting", who: "they", did: (r) => `shot an effective ${pct1(r.efg!)}`, doubt: "Could they make enough shots?" },
  tov: { name: "Care of the ball", who: "they", did: (r) => `turned it over on ${r.tov!.toFixed(1)}% of their plays`, doubt: "Could they hold on to the ball?" },
  orb: { name: "The offensive glass", who: "they", did: (r) => `took back ${r.orb!.toFixed(1)}% of their own misses`, doubt: "Did they get any second shots?" },
  ft: { name: "Getting to the line", who: "they", did: (r) => `made ${(r.ft! * 100).toFixed(1)} free throws for every 100 shots they took`, doubt: "Could they get to the line?" },
  oefg: { name: "Contesting shots", who: "opponents", did: (r) => `shot an effective ${pct1(r.oefg!)}`, doubt: "Could they stop a good shooting team?" },
  otov: { name: "Forcing turnovers", who: "opponents", did: (r) => `gave the ball up on ${r.otov!.toFixed(1)}% of their plays`, doubt: "Could they take the ball away?" },
  drb: { name: "The defensive glass", who: "they", did: (r) => `took ${r.drb!.toFixed(1)}% of the defensive rebounds on offer`, doubt: "Could they finish a stop with the rebound?" },
  oft: { name: "Defending without fouling", who: "opponents", did: (r) => `made ${(r.oft! * 100).toFixed(1)} free throws for every 100 shots they took`, doubt: "Could they defend without fouling?" },
};

function seasonSheet(base: League, t: LeagueTeam, r: RealSeason, roster: Stint[], sim: { rung: number; n: number; home: number | null; p: number }): Partial<Sheet> {
  const N = r.teams!, rk = r.rank!;
  const of = (v: number) => `${ordinal(v)} of ${N}`;
  const season = Number(t.id.split(":")[1]);
  const champion = !!t.fr && base.U.league.get(season)?.champion === t.fr;
  const one = (v: number | null | undefined) => (v == null ? "–" : v.toFixed(1));
  const by = (f: (s: Stint) => number | null) => [...roster].filter((s) => f(s) != null).sort((a, b) => f(b)! - f(a)!);
  const scorers = by((s) => s.ppg), boards = by((s) => s.rpg), passers = by((s) => s.apg);
  const starters = roster.slice(0, 5), bench = roster.slice(5);
  const g = r.games;
  const series = r.series ?? [];
  const last = series[series.length - 1];

  // ---- honours that season
  const honours = (s: Stint) => [
    s.mvp ? "Most Valuable Player" : "", s.dpoy ? "Defensive Player of the Year" : "", s.smoy ? "Sixth Man of the Year" : "", s.roy ? "Rookie of the Year" : "",
    s.allNba ? `All-NBA ${s.allNba} team` : "", s.allDef ? `All-Defensive ${s.allDef} team` : "",
  ].filter(Boolean);
  const honoured = roster.map((s) => ({ s, h: honours(s) })).filter((o) => o.h.length).sort((a, b) => b.h.length - a.h.length).slice(0, 3);
  const stars = roster.filter((s) => s.allStar);
  const honourLine = honoured.length
    ? honoured.map((o) => `${o.s.player.name} was ${andList(o.h)}`).join("; ") + "."
    : stars.length ? `${andList(stars.map((s) => s.player.name))} ${stars.length > 1 ? "were All-Stars" : "was an All-Star"}.` : "";

  // ---- the eight factors it has a rank for, best first
  const factors = (Object.keys(FACTOR) as Factor[]).filter((k) => rk[k] != null && r[k] != null).sort((a, b) => rk[a]! - rk[b]!);
  const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
  /** one factor as a clause with its subject ("they shot an effective 51.7%"), and its place in the league */
  const clause = (k: Factor) => `${FACTOR[k].who} ${FACTOR[k].did(r)}`;
  const place = (k: Factor) => (rk[k] === 1 ? `the best of ${N}` : rk[k] === N ? `the worst of ${N}` : of(rk[k]!));
  /** several factors as sentences: one for what the team did, one for what its opponents did, each mark with its rank */
  const told = (keys: Factor[]) => (["they", "opponents"] as const)
    .map((who) => keys.filter((k) => FACTOR[k].who === who))
    .filter((ks) => ks.length)
    .map((ks) => `${cap(FACTOR[ks[0]].who)} ${andList(ks.map((k) => `${FACTOR[k].did(r)} (${ordinal(rk[k]!)})`))}.`)
    .join(" ");
  const off = (["efg", "tov", "orb", "ft"] as Factor[]).filter((k) => factors.includes(k));
  const def = (["oefg", "otov", "drb", "oft"] as Factor[]).filter((k) => factors.includes(k));

  const top3 = (v: number | undefined) => v != null && v <= 3;
  const headline =
    champion && rk.wins === 1 && top3(rk.off) && top3(rk.def) ? `${r.w} wins, the title, and top three at both ends.`
    : champion ? `Champions, ${r.w}–${r.l}.`
    : rk.net === 1 && base.U.league.get(season)?.champion ? "The league's best team, and no title to show for it."
    : last?.round === "finals" && last.w < last.l ? `${r.w} wins, and beaten in the Finals${last.w === 3 ? " in seven" : ""}.`
    : top3(rk.off) && rk.def != null && rk.def > N / 2 ? `The league's ${ordinal(rk.off!)} best offence, and its ${ordinal(rk.def)} best defence.`
    : top3(rk.def) && rk.off != null && rk.off > N / 2 ? `They won with defence: ${ordinal(rk.def!)} at that end, ${ordinal(rk.off)} at the other.`
    : r.playoffs ? `${r.w}–${r.l}, the ${ordinal(rk.net ?? rk.wins ?? 1)} best team of ${N}.`
    : `${r.w}–${r.l}, and home before the playoffs.`;

  const lead = [
    `The ${t.name} went ${r.w}–${r.l}, ${rk.wins === 1 ? `the best record of the league's ${N} teams` : `the ${ordinal(rk.wins ?? 1)} best record of ${N}`}, ` +
    `${champion ? "and won the championship" : r.playoffs ? "and made the playoffs" : "and missed the playoffs"}.` +
    (r.mov != null ? ` They ${r.mov >= 0 ? "outscored opponents" : "were outscored"} by ${Math.abs(r.mov).toFixed(1)} points a game${rk.net != null ? `, the ${rk.net === 1 ? "best" : `${ordinal(rk.net)} best`} margin in the league` : ""}.` : ""),
    honourLine,
  ].filter(Boolean);

  const sections: Sheet["sections"] = [];
  if (r.ortg != null && rk.off != null) sections.push({
    title: "How they scored",
    body: `They scored ${r.ortg.toFixed(1)} points per 100 possessions, ${of(rk.off)}.` +
      (off.length ? ` ${told(off)}` : "") +
      (r.x3par != null && r.lg3par != null ? ` ${pct1(r.x3par)} of their shots were threes, when the league's were ${pct1(r.lg3par)}.` : "") +
      (scorers.length ? ` ${scorers[0].player.name} led them with ${one(scorers[0].ppg)} points a game${scorers[1] ? `; ${surname(scorers[1])} had ${one(scorers[1].ppg)}${scorers[2] ? ` and ${surname(scorers[2])} ${one(scorers[2].ppg)}` : ""}` : ""}.` : ""),
  });
  if (r.drtg != null && rk.def != null) {
    const allDef = roster.filter((s) => s.allDef);
    const blocker = by((s) => s.bpg)[0], thief = by((s) => s.spg)[0];
    sections.push({
      title: "How they defended",
      body: `They allowed ${r.drtg.toFixed(1)} per 100, ${of(rk.def)}.` +
        (def.length ? ` ${told(def)}` : "") +
        (allDef.length ? ` ${andList(allDef.map((s) => `${surname(s)} (${s.allDef} team)`))} made the All-Defensive teams.` : "") +
        (boards[0] ? ` ${boards[0].player.name} took ${one(boards[0].rpg)} rebounds a game` + (blocker && (blocker.bpg ?? 0) >= 1.5 ? `; ${surname(blocker)} blocked ${one(blocker.bpg)} shots` : "") + (thief && (thief.spg ?? 0) >= 1.8 ? `; ${surname(thief)} had ${one(thief.spg)} steals` : "") + "." : ""),
    });
  }
  // ---- its games, one by one, and its playoff series
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const day = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
  const rec = (x: [number, number]) => `${x[0]}–${x[1]}`;
  if (g) {
    const at = (n: { home: boolean; opp: string }) => `${n.home ? "at home to" : "away to"} the ${n.opp}`;
    sections.push({
      title: "The season, game by game",
      body: `They started ${rec(g.start)} and won ${g.streakW} in a row at their best; their longest losing run was ${g.streakL === 1 ? "a single game" : `${g.streakL} games`}.` +
        (g.home && g.road ? ` They were ${rec(g.home)} at home and ${rec(g.road)} away.` : "") +
        ` They went ${rec(g.winning)} against teams with winning records and ${rec(g.close)} in games decided by three points or fewer.` +
        ` Their widest win was ${g.best.pf}–${g.best.pa}, ${at(g.best)} on ${day(g.best.date)}` +
        (g.worst ? `; their heaviest defeat was ${g.worst.pa}–${g.worst.pf}, ${at(g.worst)} on ${day(g.worst.date)}.` : "."),
    });
  }
  const roundName = (s: { round?: "finals" | "semis" }) => (s.round === "finals" ? "the Finals" : s.round === "semis" ? (season < 1971 ? "the division finals" : "the conference finals") : "");
  if (series.length) {
    const tell = (s: (typeof series)[number]) => `the ${s.opp} ${s.w}–${s.l}${s.round ? ` in ${roundName(s)}` : ""}`;
    const won = series.filter((s) => s.w > s.l), lost = series.find((s) => s.w < s.l);
    const total: [number, number] = [series.reduce((a, s) => a + s.w, 0), series.reduce((a, s) => a + s.l, 0)];
    sections.push({
      title: "The playoffs",
      body: (won.length ? `They beat ${andList(won.map(tell))}` : "") +
        (lost ? `${won.length ? ", then lost to" : "They lost to"} the ${lost.opp} ${lost.w}–${lost.l}${lost.round ? ` in ${roundName(lost)}` : ""}.` : ".") +
        ` ${champion ? "As champions they" : "In all they"} went ${rec(total)} in the playoffs.`,
    });
  } else if (r.playoffs) {
    sections.push({ title: "The playoffs", body: "They made the playoffs. The game record this site holds ends before that spring, so their series are not set out here." });
  }
  const sixth = bench[0];
  sections.push({
    title: "Pace and the rotation",
    body: (r.pace != null ? `They played ${r.pace.toFixed(1)} possessions a game${rk.pace != null ? `, ${of(rk.pace)} in pace` : ""}${r.age != null ? `, with an average age of ${r.age.toFixed(1)}` : ""}${r.arena ? `, at ${r.arena}` : ""}. ` : "") +
      `${andList(starters.map(surname))} are the five who started most.` +
      (sixth ? ` ${sixth.player.name} was first off the bench at ${one(sixth.mpg)} minutes a game${sixth.smoy ? ", and was Sixth Man of the Year" : ""}.` : "") +
      (passers[0] ? ` ${passers[0].player.name} led them with ${one(passers[0].apg)} assists a game.` : ""),
  });
  // only what was really below the middle of the league; a great team may have nothing there
  const soft = [...factors].reverse().filter((k) => rk[k]! > N / 2).slice(0, 3);
  const lowest = factors[factors.length - 1];
  if (lowest) sections.push({
    title: "Where they could be had",
    body: soft.length
      ? `${soft.map((k) => `${FACTOR[k].name}: ${clause(k)}, ${place(k)}`).join(". ")}.`
      : `There was not much. Their lowest mark was ${FACTOR[lowest].name.toLowerCase()}: ${clause(lowest)}, ${place(lowest)}.`,
  });
  sections.push({
    title: "In this simulation",
    body: `Held to that record, they stand on rung ${sim.rung} of ${sim.n} here, among every team in the pool, real and invented, with a strength of ${powerText(sim.p)}.` +
      (sim.home == null ? "" : Math.abs(sim.home) < 1 ? " Their game travels: against other eras they are much the same under any rules." : sim.home > 0 ? ` They are a team of their time: against other eras they are ${sim.home.toFixed(1)} points better under their own rules.` : ` Against other eras they are ${(-sim.home).toFixed(1)} points better under the other side's rules than their own.`),
  });

  const glance: Sheet["glance"] = [];
  if (r.ortg != null && rk.off != null) glance.push({ icon: "offence", title: rk.off === 1 ? "The best offence" : `${ordinal(rk.off)} in offence`, sub: `${r.ortg.toFixed(1)} points per 100 possessions, of ${N} teams` });
  if (r.drtg != null && rk.def != null) glance.push({ icon: "defence", title: rk.def === 1 ? "The best defence" : `${ordinal(rk.def)} in defence`, sub: `${r.drtg.toFixed(1)} allowed per 100 possessions, of ${N} teams` });
  glance.push(
    champion ? { icon: "trait", title: "Champions", sub: `${r.w}–${r.l}${r.mov != null ? `, ${Math.abs(r.mov).toFixed(1)} points a game ${r.mov >= 0 ? "better" : "worse"} than their opponents` : ""}` }
    : rk.pace != null && r.pace != null && rk.pace <= N * 0.2 ? { icon: "trait", title: "Played fast", sub: `${r.pace.toFixed(1)} possessions a game, ${of(rk.pace)}` }
    : rk.pace != null && r.pace != null && rk.pace > N * 0.8 ? { icon: "trait", title: "Played slow", sub: `${r.pace.toFixed(1)} possessions a game, ${of(rk.pace)}` }
    : { icon: "trait", title: r.playoffs ? "A playoff team" : "Out of the playoffs", sub: `${r.w}–${r.l}, the ${ordinal(rk.wins ?? 1)} best record of ${N}` },
  );
  // the three takeaways, from every mark the record gives: its offence and defence as wholes, then the factors
  const marks: { rank: number; fact: string; doubt: string }[] = [
    ...(r.ortg != null && rk.off != null ? [{ rank: rk.off, fact: `Offence: ${r.ortg.toFixed(1)} points per 100 possessions, ${rk.off === 1 ? `the best of ${N}` : of(rk.off)}.`, doubt: "Could they score enough?" }] : []),
    ...(r.drtg != null && rk.def != null ? [{ rank: rk.def, fact: `Defence: ${r.drtg.toFixed(1)} allowed per 100 possessions, ${rk.def === 1 ? `the best of ${N}` : of(rk.def)}.`, doubt: "Could they get stops?" }] : []),
    ...factors.map((k) => ({ rank: rk[k]!, fact: `${FACTOR[k].name}: ${clause(k)}, ${place(k)}.`, doubt: FACTOR[k].doubt })),
  ].sort((a, b) => a.rank - b.rank);
  const lowMark = marks[marks.length - 1], nextLow = marks[marks.length - 2];
  const takeaways = marks.length >= 3 ? {
    strength: marks[0].fact,
    question: `${lowMark.doubt} ${lowMark.fact.replace(/^[^:]+: /, "").replace(/^./, (c) => c.toUpperCase())}`,
    risk: nextLow.rank > N / 2 ? nextLow.fact
      : g && g.close[0] < g.close[1] ? `Close games: they went ${rec(g.close)} in those decided by three points or fewer.`
      : g?.road && g.home && g.road[0] / Math.max(1, g.road[0] + g.road[1]) < g.home[0] / Math.max(1, g.home[0] + g.home[1]) - 0.25 ? `The road: ${rec(g.road)} away, against ${rec(g.home)} at home.`
      : `Little else. Their next lowest mark: ${nextLow.fact.replace(/^./, (c) => c.toLowerCase())}`,
  } : undefined;
  // who the offence ran through: the starter with the most assists, and the two other starters who scored most
  const num0 = (v: number | null) => v ?? 0;
  const from = starters.map((s, i) => ({ s, i })).sort((a, b) => num0(b.s.apg) - num0(a.s.apg))[0].i;
  const to = starters.map((s, i) => ({ s, i })).filter((o) => o.i !== from).sort((a, b) => num0(b.s.ppg) - num0(a.s.ppg)).slice(0, 2).map((o) => o.i);
  const look = { names: starters.map(surname), from, to };
  const lookNote = `${surname(starters[from])} led the starters with ${one(starters[from].apg)} assists a game; ${andList(to.map((i) => `${surname(starters[i])} (${one(starters[i].ppg)} points)`))} were the scorers beside him.`;
  const ends = rk.off != null && rk.def != null ? `: ${ordinal(rk.off)} in offence and ${ordinal(rk.def)} in defence of ${N} teams` : "";
  return {
    subtitle: `${r.w}–${r.l} · net rating ${powerText(r.net)}${champion ? " · champions" : r.playoffs ? "" : " · missed the playoffs"}`,
    headline, lead, sections, ...(glance.length === 3 ? { glance } : {}), ...(takeaways ? { takeaways } : {}),
    ...(starters.length === 5 ? { look, lookTitle: "Who the offence ran through", lookNote } : {}),
    verdict: `${r.w}–${r.l}${champion ? ", champions" : last && last.w < last.l ? `, out in ${roundName(last) || "the playoffs"}` : ""}${ends}.`,
    series: `In the simulation, held to that record, they would win a best-of-seven against an average real team ${seriesChance(sim.p) > 0.99 ? "more than 99 times in 100" : `${Math.round(seriesChance(sim.p) * 100)}% of the time`}.`,
  };
}

const KIND_OF: Record<TeamKind, string> = { season: "real teams", decade: "decade teams", college: "college teams", franchise: "all-time rosters", themed: "themed rosters" };
const pts = (v: number) => { const a = Math.abs(v); return `${a.toFixed(1)} ${a === 1 ? "point" : "points"}`; };

/** Where the team stands on the ladder and what its measured games say about it (lib/power.ts). */
function outlookOf(base: League, order: LeagueTeam[], t: LeagueTeam): string[] {
  const out: string[] = [];
  const n = order.length;
  const rung = order.findIndex((x) => x.id === t.id) + 1;
  const kin = order.filter((x) => x.kind === t.kind);
  const inKind = kin.findIndex((x) => x.id === t.id) + 1;
  const p = powerOf(base, t);
  const sim = t.sim;
  out.push(
    `Rung ${rung} of ${n}, and ${ordinal(inKind)} of the ${kin.length} ${KIND_OF[t.kind]}. Its strength is ${powerText(p)}: ` +
    (Math.abs(p) < 0.5 ? "level with an average real NBA team" : `${pts(p)} ${p > 0 ? "better than" : "short of"} an average real NBA team`) +
    (sim ? `, and it won ${Math.round(sim.win * 100)}% of its measured games against the whole pool.` : "."),
  );
  if (t.real) {
    out.push(`That season it really went ${t.real.w}–${t.real.l} with a net rating of ${powerText(t.real.net)}${t.real.playoffs ? "" : ", and missed the playoffs"}. The simulation holds real teams to those records, so its place here follows what it did, moved by how its game travels to other eras.`);
  } else {
    out.push(`It never played a game together, so there is no record to hold it to: its place is what the simulation makes of these ${t.kind === "college" ? "alumni" : "players"} as a team.`);
  }
  if (sim?.home != null) {
    const own = (RULE_SETS.find((r) => r.id === t.homeEra)?.label ?? "its own").toLowerCase();
    out.push(
      Math.abs(sim.home) < 1 ? `It travels. Against teams of other eras it is much the same under their rules as under its own (${own}): the difference is ${pts(sim.home)}.`
      : sim.home > 0 ? `It is a team of its time. Against teams of other eras it is ${pts(sim.home)} better under its own rules (${own}) than under theirs, so who hosts matters.`
      : `It is better away from its own rules. Against teams of other eras it is ${pts(sim.home)} better under theirs than under its own (${own}).`,
    );
  }
  return out;
}

/** How the team plays, from its measured games and from how the simulator shares out its shots. */
function styleOf(order: LeagueTeam[], t: LeagueTeam, rot: RotationLine[]): string[] {
  const out: string[] = [];
  const sim = t.sim;
  const n = order.length;
  if (sim) {
    const sims = order.map((x) => x.sim).filter((x): x is NonNullable<typeof x> => !!x);
    const hi = (f: (s: NonNullable<LeagueTeam["sim"]>) => number) => 1 + sims.filter((s) => f(s) > f(sim) + 1e-9).length;
    const lo = (f: (s: NonNullable<LeagueTeam["sim"]>) => number) => 1 + sims.filter((s) => f(s) < f(sim) - 1e-9).length;
    const offence = hi((s) => s.off), defence = lo((s) => s.def);
    const lean = offence <= defence - n * 0.15 ? "It wins with its offence" : defence <= offence - n * 0.15 ? "It wins with its defence" : offence <= n * 0.25 ? "It is strong at both ends" : "Neither end stands out";
    out.push(`${lean}: possession for possession its offence ranks ${ordinal(offence)} of ${n} and its defence ${ordinal(defence)}. Its games average ${sim.pf.toFixed(1)}–${sim.pa.toFixed(1)}.`);
    const three = Math.round(sim.tpr * 100), threeRank = hi((s) => s.tpr);
    out.push(
      (three < 8 ? "It hardly shoots the three" : three >= 32 ? "It lives on the three" : three >= 22 ? "It shoots its share of threes" : "It plays inside the arc more than out") +
      `: ${three}% of its shots are threes, ${ordinal(threeRank)} most.`,
    );
    const assisted = Math.round(sim.ast * 100), astRank = hi((s) => s.ast);
    out.push(`${astRank <= n * 0.25 ? "It moves the ball" : astRank >= n * 0.75 ? "It scores off the dribble more than the pass" : "It passes about as much as most"}: ${assisted}% of its baskets are assisted (${ordinal(astRank)}).`);
  }
  const takers = rot.filter((r) => r.min > 0).sort((a, b) => b.shots - a.shots);
  if (takers.length >= 2) {
    const [a, b] = takers;
    out.push(
      a.shots >= b.shots * 1.3 ? `It runs through ${surname(a.s)}, who takes ${Math.round(a.shots * 100)}% of its shots; ${surname(b.s)} is next with ${Math.round(b.shots * 100)}%.`
      : `Its shots are shared: ${surname(a.s)} takes ${Math.round(a.shots * 100)}% and ${surname(b.s)} ${Math.round(b.shots * 100)}%.`,
    );
  }
  return out;
}

const andList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const inches = (h: number) => `${Math.floor(h / 12)}′${(h % 12).toFixed(1)}″`;

/** A player's ratings among the six the simulator weighs: his best two and, if any is low, his weakest. */
export function playerRead(s: Stint): { best: { key: AttrKey; v: number }[]; worst: { key: AttrKey; v: number } | null } {
  const rs = COMPARE_KEYS.map((key) => ({ key, v: Math.round(val(s, key)) })).sort((a, b) => b.v - a.v);
  const worst = rs[rs.length - 1];
  return { best: rs.slice(0, 2), worst: worst.v < 55 ? worst : null };
}
