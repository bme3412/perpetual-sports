// The Daily Cup: a perpetual knockout with no backend and a court that never goes dark. Every 24 hours is a
// new cup: up to 128 teams drawn from the pool (lib/leagueDef.ts) by that day's theme, single elimination,
// games back to back, a champion crowned as the day ends. Every field, bracket, tip-off and result is a pure
// function of pool.json + the clock, so every browser sees the same cup, and it advances on its own.
//
//   day % 7   0 Great Seasons · 1 Franchise Decades · 2 College Alumni · 3 Great Seasons
//             4 Franchise Decades · 5 College Alumni · 6 the Open Cup (the week's champions, the all-time
//             franchises and the themed rosters)
//
// A cup is always a 128-slot bracket; a smaller field gives its top seeds byes. The day's games are spread
// evenly over the 24 hours: each has a slot, plays live for LIVE_SHARE of it, and the rest is the break.
// The whole cup is computed up front, but callers must only show what the clock has revealed: use
// statusOf / entrants / matchupKnown rather than reading results directly.

import type { Stint, Universe } from "./types";
import { RULE_SETS } from "./matchup";
import { homeEraOf, rate, type LeagueDef, type LeagueTeam, type TeamKind } from "./leagueDef";
import { OT_SECONDS, REGULATION_SECONDS, hashSeed, rng, simulateGame, type BoxLine, type GameResult } from "./sim";

export const DAY_MS = 86_400_000;
export const SLOTS = 128;
export const ROUNDS = 7;
export const ROUND_NAMES = ["Round of 128", "Round of 64", "Round of 32", "Round of 16", "Quarterfinals", "Semifinals", "Final"];
export const ROUND_GAME = ["Round of 128", "Round of 64", "Round of 32", "Round of 16", "Quarterfinal", "Semifinal", "Final"];
/** The share of its slot a game is live for; the rest is the break before the next tip-off. */
export const LIVE_SHARE = 0.72;
/** How far back history is kept. */
export const HISTORY_DAYS = 14;

export interface League {
  def: LeagueDef;
  U: Universe;
  teams: LeagueTeam[];
  teamById: Map<string, LeagueTeam>;
  rosters: Map<string, Stint[]>;
}

export function makeLeague(def: LeagueDef, U: Universe): League {
  const rosters = new Map(def.teams.map((t) => [t.id, t.roster.map((id) => U.stintById.get(id)).filter((s): s is Stint => !!s)]));
  return { def, U, teams: def.teams, teamById: new Map(def.teams.map((t) => [t.id, t])), rosters };
}

// ---------------------------------------------------------------- themes
export interface Theme { id: "seasons" | "decades" | "colleges" | "open"; title: string; blurb: string; kind: TeamKind | null }
const THEMES: Record<Theme["id"], Theme> = {
  seasons: { id: "seasons", title: "Great Seasons", blurb: "Real teams as they were: one season, that year's roster.", kind: "season" },
  decades: { id: "decades", title: "Franchise Decades", blurb: "Each franchise's best players of a single decade.", kind: "decade" },
  colleges: { id: "colleges", title: "College Alumni", blurb: "Every college's NBA alumni, as one team.", kind: "college" },
  open: { id: "open", title: "The Open Cup", blurb: "The week's six champions, the 30 all-time franchises and the themed rosters.", kind: null },
};
const ROTA: Theme["id"][] = ["seasons", "decades", "colleges", "seasons", "decades", "colleges", "open"];
export const themeOf = (day: number): Theme => THEMES[ROTA[((day % 7) + 7) % 7]];

// ---------------------------------------------------------------- bracket shape
/** Standard seeded bracket order for `n` slots: 1 v n, then the pairings that keep top seeds apart longest. */
function bracketOrder(n: number): number[] {
  let o = [1];
  while (o.length < n) {
    const m = o.length * 2 + 1;
    o = o.flatMap((s) => [s, m - s]);
  }
  return o;
}
const ORDER = bracketOrder(SLOTS);
export const matchesIn = (round: number) => (SLOTS / 2) >> round;

// ---------------------------------------------------------------- clock
export const dayStart = (def: LeagueDef, day: number) => Date.parse(def.epoch) + day * DAY_MS;
/** The cup in progress at `now` (0-based; before the epoch, day 0 is simply yet to start). */
export const dayAt = (def: LeagueDef, now: number) => Math.max(0, Math.floor((now - Date.parse(def.epoch)) / DAY_MS));

// ---------------------------------------------------------------- games
export interface Game {
  id: string; // `${day}-${round}-${match}` (an exhibition: `x-${seed}`)
  day: number;
  round: number;
  match: number;
  /** the host, whose era's rules the game is played under. In a cup tie this is the game that decided the series. */
  home: string;
  away: string;
  homeSeed: number;
  awaySeed: number;
  era: string;
  /** tip-off and final whistle, ms since the Unix epoch */
  tip: number;
  end: number;
  result: GameResult;
  homeScore: number;
  awayScore: number;
  winner: string;
  loser: string;
  /** a cup tie is a series (see play()): this game is its last. Absent on exhibitions and Ladder games. */
  series?: Series;
}

/**
 * A cup tie: a best-of-seven between the two teams, of which the game shown is the one that decided it. `hi` is
 * the higher seed, which has the extra home game. Everything here gives the result away, so it is shown only once
 * the game has been seen.
 */
export interface Series {
  hi: string;
  lo: string;
  /** games won by the higher seed and by the lower */
  wins: [number, number];
  /** every game in order: who hosted and the score, host first */
  games: { home: string; homeScore: number; awayScore: number }[];
}
/** Who hosts each game of a tie: the higher seed (0) has games one, two, five and seven. */
export const SERIES_HOSTS = [0, 0, 1, 1, 0, 1, 0];
export const SERIES_WINS = 4;

export interface Tournament {
  day: number;
  theme: Theme;
  start: number;
  /** ms from one tip-off to the next */
  slot: number;
  /** team ids by seed: seeds[0] is the 1 seed */
  seeds: string[];
  seedOf: Map<string, number>;
  /** games by round and match; null is a bye, or a match nobody reached */
  rounds: (Game | null)[][];
  /** who comes out of each match, byes included (full knowledge: gate on the clock before showing) */
  adv: (string | null)[][];
  /** every game in tip-off order */
  games: Game[];
  champion: string;
  /** set when this is a private copy of the cup with the viewer's own roster in it */
  wildcard?: { id: string; seed: number };
}

/** Game seconds a game lasts (regulation plus overtimes). */
export const gameSeconds = (g: Game) => REGULATION_SECONDS + g.result.overtimes * OT_SECONDS;
/** the two teams' anchors (lib/anchor.ts), home first */
const edgesOf = (L: League, home: string, away: string): [number, number] => [L.teamById.get(home)?.edge ?? 0, L.teamById.get(away)?.edge ?? 0];
export const teamRating = (L: League, id: string) => L.teamById.get(id)?.rating ?? 60;

// A team's strength by results (lib/power.ts), in points over an average pool team. A roster built in the Lab was
// never measured, so it is read off its roster rating along the line the invented pool teams fall on.
const lines = new WeakMap<LeagueDef, { a: number; b: number }>();
function lineOf(def: LeagueDef) {
  let hit = lines.get(def);
  if (!hit) {
    const xs = def.teams.filter((t) => t.power != null && t.edge == null);
    const n = xs.length || 1;
    const mx = xs.reduce((s, t) => s + t.rating, 0) / n, my = xs.reduce((s, t) => s + t.power!, 0) / n;
    const den = xs.reduce((s, t) => s + (t.rating - mx) ** 2, 0);
    const b = den > 0 ? xs.reduce((s, t) => s + (t.rating - mx) * (t.power! - my), 0) / den : 0.83;
    lines.set(def, (hit = xs.length ? { a: my - b * mx, b } : { a: -0.83 * 68, b: 0.83 }));
  }
  return hit;
}
export const powerOf = (L: League, t: LeagueTeam): number => { const f = lineOf(L.def); return t.power ?? Math.round((f.a + f.b * t.rating) * 10) / 10; };
export const teamPower = (L: League, id: string) => { const t = L.teamById.get(id); return t ? powerOf(L, t) : 0; };
/** "+17.7", "−2.5": strength as it is printed. */
export const powerText = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)}`;

/**
 * One cup tie. A single game between good teams is close to a coin weighted 70-30, and a cup is seven of them in a
 * row, so a tie is played as a best-of-seven: the higher seed hosts games one, two, five and seven, each game under
 * its host's era rules. The series is played out here in full; the game put on the floor is its last, the one that
 * decided it, so the winner of the game shown is the team that goes through.
 */
function play(L: League, id: string, day: number, round: number, match: number, a: string, b: string, seedOf: Map<string, number>): Omit<Game, "tip" | "end"> {
  const [hi, lo] = seedOf.get(a)! < seedOf.get(b)! ? [a, b] : [b, a];
  const wins: [number, number] = [0, 0];
  const games: Series["games"] = [];
  let last: { home: string; away: string; era: string; result: GameResult } | null = null;
  for (let n = 0; n < SERIES_HOSTS.length && wins[0] < SERIES_WINS && wins[1] < SERIES_WINS; n++) {
    const home = SERIES_HOSTS[n] === 0 ? hi : lo, away = home === hi ? lo : hi;
    const era = L.teamById.get(home)!.homeEra;
    const result = simulateGame(L.rosters.get(home)!, L.rosters.get(away)!, RULE_SETS.find((x) => x.id === era)!, hashSeed("game", L.def.version, L.def.dataVersion, id, n), edgesOf(L, home, away));
    wins[(result.scoreA > result.scoreB ? home : away) === hi ? 0 : 1]++;
    games.push({ home, homeScore: result.scoreA, awayScore: result.scoreB });
    last = { home, away, era, result };
  }
  const { home, away, era, result } = last!;
  const homeWon = result.scoreA > result.scoreB;
  return {
    id, day, round, match, home, away, homeSeed: seedOf.get(home)!, awaySeed: seedOf.get(away)!, era,
    result, homeScore: result.scoreA, awayScore: result.scoreB, winner: homeWon ? home : away, loser: homeWon ? away : home,
    series: { hi, lo, wins, games },
  };
}

/** The day's field, strongest first. A themed day samples its kind (a different draw each time it comes round);
 *  the Open Cup seats the week's champions, the franchises, the themed rosters, then the week's best other finishers. */
function fieldFor(L: League, day: number): string[] {
  const theme = themeOf(day);
  // the shared cup never contains a guest: `L` may be a league with this browser's own roster added (withGuest)
  const pool = L.teams.filter((t) => !t.guest);
  const r = rng(hashSeed("field", L.def.version, day));
  // seeded by strength (lib/power.ts), with a little noise so the same teams do not always land on the same seed lines
  const order = (ids: string[], noise: number) =>
    ids.map((id) => ({ id, v: teamPower(L, id) + (r() - 0.5) * noise })).sort((a, b) => b.v - a.v || (a.id < b.id ? -1 : 1)).map((x) => x.id);
  if (theme.kind) {
    const all = pool.filter((t) => t.kind === theme.kind).map((t) => t.id).sort();
    // heavy noise picks the field (any strong team can miss a day); light noise then seeds it
    return order(order(all, 6.5).slice(0, SLOTS), 1.2);
  }
  const field = new Set<string>();
  const week = Array.from({ length: 6 }, (_, i) => day - 6 + i).filter((d) => d >= 0).map((d) => cup(L, d));
  for (const T of week) field.add(T.champion);
  for (const t of pool) if (t.kind === "franchise") field.add(t.id);
  // every themed roster, while they fit; once there are more than the bracket holds, a different draw each week
  const themed = pool.filter((t) => t.kind === "themed").map((t) => t.id).sort();
  const room = SLOTS - field.size;
  for (const id of themed.length > room ? order(themed, 6.5).slice(0, room) : themed) field.add(id);
  // then the week's finalists, semifinalists, and so on down, until the bracket is full
  for (let round = ROUNDS - 1; round >= 0 && field.size < SLOTS; round--)
    for (const T of week) for (const g of T.rounds[round]) if (g && field.size < SLOTS) field.add(g.loser);
  return order([...field].sort(), 1.2);
}

function build(L: League, day: number, seeds: string[], wildcard?: Tournament["wildcard"]): Tournament {
  const seedOf = new Map(seeds.map((id, i) => [id, i + 1]));
  const start = dayStart(L.def, day);
  const rounds: (Game | null)[][] = [];
  const adv: (string | null)[][] = [];
  const pending: Omit<Game, "tip" | "end">[] = [];
  for (let r = 0; r < ROUNDS; r++) {
    const row: (Omit<Game, "tip" | "end"> | null)[] = [];
    const out: (string | null)[] = [];
    for (let m = 0; m < matchesIn(r); m++) {
      const a = r === 0 ? seeds[ORDER[2 * m] - 1] ?? null : adv[r - 1][2 * m];
      const b = r === 0 ? seeds[ORDER[2 * m + 1] - 1] ?? null : adv[r - 1][2 * m + 1];
      if (!a || !b) {
        row.push(null); // a bye (or, in a small field, a match nobody reached)
        out.push(a ?? b);
        continue;
      }
      const g = play(L, `${day}-${r}-${m}`, day, r, m, a, b, seedOf);
      row.push(g);
      pending.push(g);
      out.push(g.winner);
    }
    rounds.push(row as (Game | null)[]);
    adv.push(out);
  }
  // the timetable: bracket order, round by round, evenly across the day
  const slot = DAY_MS / pending.length;
  const games = pending.map((g, k): Game => {
    const tip = Math.round(start + k * slot);
    return Object.assign(g, { tip, end: Math.round(tip + slot * LIVE_SHARE) });
  });
  return { day, theme: themeOf(day), start, slot, seeds, seedOf, rounds, adv, games, champion: adv[ROUNDS - 1][0]!, wildcard };
}

const cache = new Map<string, Tournament>();
/** The cup of `day`, fully played, as everyone sees it. Themed days are independent; an Open Cup needs the six days before it. */
export function cup(L: League, day: number): Tournament {
  const key = `${L.def.version}:${L.def.dataVersion}:${day}`;
  let T = cache.get(key);
  if (!T) cache.set(key, (T = build(L, day, fieldFor(L, day))));
  return T;
}

// ---------------------------------------------------------------- guests: exhibitions and the wildcard
export const GUEST_ID = "YOU";
/** The league plus one guest team: a roster built in the Lab. The pool itself is untouched. */
export function withGuest(L: League, name: string, roster: Stint[], short = "Challengers"): League {
  const guest: LeagueTeam = {
    id: GUEST_ID, kind: "themed", name, short, c1: "#17150f", c2: "#a6331f", homeEra: homeEraOf(roster), rating: rate(roster),
    roster: roster.map((s) => s.id), guest: true,
  };
  return { ...L, teams: [...L.teams, guest], teamById: new Map(L.teamById).set(GUEST_ID, guest), rosters: new Map(L.rosters).set(GUEST_ID, roster) };
}

/** A private copy of a day's cup with the guest in place of one seed (the lowest by default). `L` must come
 *  from withGuest(). The guest's games keep that seed's time slots, and only games on its path can differ
 *  from the shared cup. */
export function wildcardCup(L: League, day: number, seed?: number | null): Tournament {
  const seeds = [...cup(L, day).seeds];
  const at = seed && seed >= 1 && seed <= seeds.length ? seed : seeds.length;
  seeds[at - 1] = GUEST_ID;
  return build(L, day, seeds, { id: GUEST_ID, seed: at });
}

/** Where a roster entered at `now` would go: into today's cup in place of the lowest seed that has not played
 *  yet, or, once the first round is over, into tomorrow's as its lowest seed. */
export function wildcardSlot(L: League, now: number): { day: number; seed: number | null } {
  const day = dayAt(L.def, now);
  const T = cup(L, day);
  const open = T.rounds[0].filter((g): g is Game => !!g && g.tip > now).map((g) => g.awaySeed);
  return open.length ? { day, seed: Math.max(...open) } : { day: day + 1, seed: null };
}

/** A one-off game outside the cup, on the home team's court under its era's rules. It has no place in the
 *  bracket, and each `seed` is a different game. Unless `at` puts it on the clock (a ladder game, lib/ladder.ts),
 *  tip and end are 0. */
export function exhibition(L: League, home: string, away: string, seed: number, at?: { id: string; tip: number; end: number }): Game {
  const era = L.teamById.get(home)!.homeEra;
  const result = simulateGame(L.rosters.get(home)!, L.rosters.get(away)!, RULE_SETS.find((x) => x.id === era)!, seed, edgesOf(L, home, away));
  const homeWon = result.scoreA > result.scoreB;
  return {
    id: at?.id ?? `x-${seed}`, day: -1, round: 0, match: 0, home, away, homeSeed: 0, awaySeed: 0, era, tip: at?.tip ?? 0, end: at?.end ?? 0,
    result, homeScore: result.scoreA, awayScore: result.scoreB, winner: homeWon ? home : away, loser: homeWon ? away : home,
  };
}

// ---------------------------------------------------------------- what the clock has revealed
export type Status = "upcoming" | "live" | "final";
export const statusOf = (g: Game, now: number): Status => (now < g.tip ? "upcoming" : now < g.end ? "live" : "final");

/** The two teams of a bracket cell as known at `now` (bracket order: top, bottom); null = not decided yet, or nobody. */
export function entrants(T: Tournament, round: number, match: number, now: number): [string | null, string | null] {
  if (round === 0) return [T.seeds[ORDER[2 * match] - 1] ?? null, T.seeds[ORDER[2 * match + 1] - 1] ?? null];
  const side = (k: number): string | null => {
    const feeder = T.rounds[round - 1][2 * match + k];
    if (!feeder) return T.adv[round - 1][2 * match + k]; // came through on a bye
    return feeder.end <= now ? feeder.winner : null;
  };
  return [side(0), side(1)];
}
export const matchupKnown = (T: Tournament, g: Game, now: number) => entrants(T, g.round, g.match, now).every(Boolean);
export const finalOf = (T: Tournament) => T.rounds[ROUNDS - 1][0]!;
export const championAt = (T: Tournament, now: number) => (finalOf(T).end <= now ? T.champion : null);
/** Which of the four 32-team regions a match belongs to (rounds 0-4); the last two rounds are the Final Four. */
export const regionOf = (round: number, match: number) => (round >= 5 ? 4 : Math.floor(match / (matchesIn(round) / 4)));

/** The game on the floor now, the next to tip off, and the most recent final. */
export function floor(T: Tournament, now: number): { live: Game | null; next: Game | null; last: Game | null } {
  // games are evenly spaced, so the one whose slot `now` falls in is found directly
  const k = Math.floor((now - T.start) / T.slot);
  const at = (i: number) => (i >= 0 && i < T.games.length ? T.games[i] : null);
  const cur = at(k);
  if (cur && now < cur.end) return { live: cur, next: at(k + 1), last: at(k - 1) };
  return { live: null, next: at(Math.max(0, k + 1)), last: at(Math.min(k, T.games.length - 1)) };
}

/** A game by id, or null if it does not exist. Callers still gate on the clock. */
export function findGame(L: League, id: string, maxDay: number, own?: Tournament | null): { T: Tournament; g: Game } | null {
  const [d, r, m] = id.split("-").map(Number);
  if (!Number.isInteger(d) || d < 0 || d > maxDay || !Number.isInteger(r) || !Number.isInteger(m)) return null;
  const T = own && own.day === d ? own : cup(L, d);
  const g = T.rounds[r]?.[m];
  return g ? { T, g } : null;
}

// ---------------------------------------------------------------- history
export interface Champion { day: number; theme: Theme; champion: string; runnerUp: string; score: [number, number]; gameId: string }
/** Every champion crowned by `now` in the last HISTORY_DAYS days, oldest first. */
export function champions(L: League, now: number): Champion[] {
  const out: Champion[] = [];
  const today = dayAt(L.def, now);
  for (let d = Math.max(0, today - HISTORY_DAYS); d <= today; d++) {
    const T = cup(L, d);
    const f = finalOf(T);
    if (f.end > now) break;
    out.push({ day: d, theme: T.theme, champion: f.winner, runnerUp: f.loser, score: [Math.max(f.homeScore, f.awayScore), Math.min(f.homeScore, f.awayScore)], gameId: f.id });
  }
  return out;
}

/** A single-game best in the cups of the last HISTORY_DAYS days. */
export interface CupMark { v: number; who?: string; team: string; opp: string; gameId: string; day: number }
export type CupRecordKey = "pts" | "reb" | "ast" | "tpm" | "team" | "margin" | "upset";
/** The cup record book: the best single-game marks in every game finished by `now`, over the days history is kept.
 *  `upset` is the gap in seeds when the lower seed won. The earliest game keeps a tied record. */
export function cupRecords(L: League, now: number): Partial<Record<CupRecordKey, CupMark>> {
  const out: Partial<Record<CupRecordKey, CupMark>> = {};
  const today = dayAt(L.def, now);
  const offer = (k: CupRecordKey, v: number, g: Game, team: string, who?: string) => {
    if (v > 0 && v > (out[k]?.v ?? 0)) out[k] = { v, ...(who ? { who } : {}), team, opp: team === g.home ? g.away : g.home, gameId: g.id, day: g.day };
  };
  for (let d = Math.max(0, today - HISTORY_DAYS); d <= today; d++) {
    for (const g of cup(L, d).games) {
      if (g.end > now) break; // games are in tip-off order
      for (const [team, box, score] of [[g.home, g.result.boxA, g.homeScore], [g.away, g.result.boxB, g.awayScore]] as const) {
        for (const b of box as BoxLine[]) for (const k of ["pts", "reb", "ast", "tpm"] as const) offer(k, b[k], g, team, b.id);
        offer("team", score, g, team);
      }
      offer("margin", Math.abs(g.homeScore - g.awayScore), g, g.winner);
      const [ws, ls] = g.winner === g.home ? [g.homeSeed, g.awaySeed] : [g.awaySeed, g.homeSeed];
      offer("upset", ws - ls, g, g.winner);
    }
  }
  return out;
}

/** A team's games in a cup that the clock has revealed (matchup known), in order. */
export const teamGames = (T: Tournament, id: string, now: number) =>
  T.games.filter((g) => (g.home === id || g.away === id) && matchupKnown(T, g, now));

/** Where a team stands in a cup at `now`. */
export function standing(T: Tournament, id: string, now: number): { state: "champion" | "alive" | "out"; round: number; by?: string } {
  if (championAt(T, now) === id) return { state: "champion", round: ROUNDS - 1 };
  const games = teamGames(T, id, now);
  const lost = games.find((g) => g.loser === id && g.end <= now);
  if (lost) return { state: "out", round: lost.round, by: lost.winner };
  // the round of its next game: the first game it has not finished, or the round after its last win
  const pending = games.find((g) => g.end > now);
  const wins = games.filter((g) => g.winner === id && g.end <= now);
  const first = T.games.find((g) => g.home === id || g.away === id);
  return { state: "alive", round: pending?.round ?? (wins.length ? Math.min(ROUNDS - 1, wins[wins.length - 1].round + 1) : first?.round ?? 0) };
}

/** "Champion", "Runner-up", "Semifinals", ... for a finished cup. */
export function finish(T: Tournament, id: string): string {
  if (T.champion === id) return "Champion";
  const lost = T.games.find((g) => g.loser === id)!;
  return lost.round === ROUNDS - 1 ? "Runner-up" : ROUND_NAMES[lost.round];
}

/** Per-player totals over a team's final games in a cup, by stint id. */
export function teamBox(T: Tournament, id: string, now: number) {
  const out = new Map<string, { gp: number; min: number; pts: number; reb: number; ast: number }>();
  for (const g of teamGames(T, id, now)) {
    if (g.end > now) continue;
    for (const b of (g.home === id ? g.result.boxA : g.result.boxB) as BoxLine[]) {
      const t = out.get(b.id) ?? { gp: 0, min: 0, pts: 0, reb: 0, ast: 0 };
      t.gp++;
      t.min += b.min;
      t.pts += b.pts;
      t.reb += b.reb;
      t.ast += b.ast;
      out.set(b.id, t);
    }
  }
  return out;
}

// ---------------------------------------------------------------- presentation helpers
/** What a team is called after "the": "’96 Bulls", "1980s Celtics", "Duke alumni", "Challengers". */
export const nickname = (L: League, id: string): string => L.teamById.get(id)?.short ?? id;
/** "Day 14" reads oddly for people; cups are numbered from 1. */
export const cupNumber = (day: number) => day + 1;
