// A scouting report on one pool team: how its starting five reads to the simulator next to every other team on the
// ladder, where it is strong and where it can be got at, and how the simulator actually plays its roster (who is on
// the floor for how long, and who takes the shots). Everything here is read from the same numbers lib/sim.ts uses:
// the attribute ratings, the rotation, usage-weighted shot shares and each rule set's emphasis. Two parts of it are
// simulation results, from the games every team played when the pool was built (lib/power.ts): the outlook (where
// the team stands and what its own rules are worth to it) and how it plays
// (its scoring, its threes, its passing).

import { powerOf, powerText, type League } from "./league";
import type { LeagueTeam, TeamKind } from "./leagueDef";
import { COMPARE_KEYS, RULE_SETS, type RuleSetEra } from "./matchup";
import { rotation, shotShare } from "./sim";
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
export interface Scout {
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
  const lineups = rotation(roster);
  const mins = new Map<string, number>();
  const shots = new Map<string, number>();
  for (const lu of lineups) {
    const w = lu.map((s) => shotShare(s));
    const tot = w.reduce((a, b) => a + b, 0);
    lu.forEach((s, i) => {
      mins.set(s.id, (mins.get(s.id) ?? 0) + 6);
      shots.set(s.id, (shots.get(s.id) ?? 0) + w[i] / tot / lineups.length);
    });
  }
  const rot: RotationLine[] = roster.map((s, i) => {
    const covers = i < 5 ? [] : starters.filter((_, slot) => lineups.some((lu) => lu[slot] === s));
    return { s, min: mins.get(s.id) ?? 0, shots: shots.get(s.id) ?? 0, role: i < 5 ? "starter" : mins.get(s.id) ? "reserve" : "out", covers };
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

  return { outlook: outlookOf(base, order, t), style: styleOf(order, t, rot), n, dims, height, bench, verdict: verdict[0].toUpperCase() + verdict.slice(1), strengths, weaknesses, beat, rotation: rot, usage, courts };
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
    const offence = hi((s) => s.pf), defence = lo((s) => s.pa);
    const lean = offence <= defence - n * 0.15 ? "It wins with its offence" : defence <= offence - n * 0.15 ? "It wins with its defence" : offence <= n * 0.25 ? "It is strong at both ends" : "Neither end stands out";
    out.push(`${lean}: its games average ${sim.pf.toFixed(1)}–${sim.pa.toFixed(1)}. It is the ${ordinal(offence)} highest-scoring team of ${n} and allows the ${ordinal(defence)} fewest.`);
    const three = Math.round(sim.tpr * 100), threeRank = hi((s) => s.tpr);
    out.push(
      (three < 8 ? "It hardly shoots the three" : three >= 32 ? "It lives on the three" : three >= 22 ? "It shoots its share of threes" : "It plays inside the arc more than out") +
      `: ${three}% of its shots are threes (${ordinal(threeRank)} most), across games under its own rules and other eras'.`,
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
