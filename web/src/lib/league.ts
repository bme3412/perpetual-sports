// The All-Time League: a perpetual simulated league with no backend. Every schedule, game and standing is a
// pure function of league.json + the clock, so every browser sees the same league, and it advances on its own.
//
// Season layout (114 game days; at four game days a real day, a season takes about four weeks):
//   days 0-81    regular season, every team plays once per game day (82 games, 41 at home)
//   days 82-109  playoffs: top eight per conference, four best-of-seven rounds, each round on seven fixed days
//   days 110-113 offseason (champion recap)

import type { Stint, Universe } from "./types";
import { RULE_SETS } from "./matchup";
import type { LeagueDef, LeagueTeam } from "./leagueDef";
import { hashSeed, rng, simulateGame, type BoxLine, type GameResult } from "./sim";

export const REG_DAYS = 82;
export const ROUND_DAYS = 7;
export const PLAYOFF_ROUNDS = 4;
export const OFFSEASON_DAYS = 4;
export const SEASON_DAYS = REG_DAYS + ROUND_DAYS * PLAYOFF_ROUNDS + OFFSEASON_DAYS;
export const ROUND_NAMES = ["First round", "Conference semifinals", "Conference finals", "Finals"];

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

// ---------------------------------------------------------------- clock
const msPerGameDay = (def: LeagueDef) => 86_400_000 / def.gameDaysPerDay;
/** Absolute game-day index at time `now`; games of every earlier index are final. */
export function gameDayAt(def: LeagueDef, now: number): number {
  return Math.floor((now - Date.parse(def.epoch)) / msPerGameDay(def));
}
export const timeOfGameDay = (def: LeagueDef, g: number) => Date.parse(def.epoch) + g * msPerGameDay(def);
export const seasonOf = (g: number) => Math.floor(g / SEASON_DAYS) + 1;
export const dayInSeason = (g: number) => ((g % SEASON_DAYS) + SEASON_DAYS) % SEASON_DAYS;
export const absDay = (season: number, day: number) => (season - 1) * SEASON_DAYS + day;
export type Phase = "regular" | "playoffs" | "offseason";
export const phaseOf = (day: number): Phase => (day < REG_DAYS ? "regular" : day < REG_DAYS + ROUND_DAYS * PLAYOFF_ROUNDS ? "playoffs" : "offseason");

// ---------------------------------------------------------------- regular-season schedule
export interface ScheduledGame {
  id: string; // `${season}-${day}-${n}`
  season: number;
  day: number;
  n: number;
  home: string;
  away: string;
  era: string;
  playoff?: { round: number; series: string; game: number };
}

function shuffle<T>(xs: T[], r: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Circle-method round robin: n-1 rounds of n/2 unordered pairs. */
function roundRobin(ids: string[]): [string, string][][] {
  const n = ids.length;
  const rot = ids.slice(1);
  const rounds: [string, string][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const circle = [ids[0], ...rot];
    const pairs: [string, string][] = [];
    for (let i = 0; i < n / 2; i++) pairs.push([circle[i], circle[n - 1 - i]]);
    rounds.push(pairs);
    rot.unshift(rot.pop()!);
  }
  return rounds;
}

/** Orient an even-degree graph's edges along closed walks, so every team gets exactly half its games at home. */
function balancedHomes(pairs: [string, string][]): Map<number, boolean> {
  const adj = new Map<string, number[]>();
  pairs.forEach(([a, b], i) => {
    (adj.get(a) ?? adj.set(a, []).get(a)!).push(i);
    (adj.get(b) ?? adj.set(b, []).get(b)!).push(i);
  });
  const used = new Set<number>();
  const firstIsHome = new Map<number, boolean>();
  for (const start of adj.keys()) {
    let v = start;
    for (;;) {
      const e = adj.get(v)!.find((i) => !used.has(i));
      if (e == null) break;
      used.add(e);
      const [a, b] = pairs[e];
      firstIsHome.set(e, a === v); // walking out of v: v hosts
      v = a === v ? b : a;
    }
  }
  return firstIsHome;
}

const scheduleCache = new Map<string, ScheduledGame[][]>();
/** The 82 regular-season game days, each with 15 games. */
export function regularSchedule(L: League, season: number): ScheduledGame[][] {
  const key = `${L.def.version}:${season}`;
  const hit = scheduleCache.get(key);
  if (hit) return hit;
  const r = rng(hashSeed("schedule", L.def.version, season));
  const ids = shuffle(L.teams.map((t) => t.id).sort(), r);
  const rr = roundRobin(ids);
  // passes one and two: everyone home and away against everyone (58 games, 29 home)
  const rounds: [string, string][][] = [...rr, ...rr.map((pairs) => pairs.map(([a, b]): [string, string] => [b, a]))];
  // pass three: 24 rounds of a fresh rotation, homes balanced to 12 each
  const extra = roundRobin(shuffle(ids, r)).slice(0, REG_DAYS - rounds.length);
  const flat = extra.flat();
  const home = balancedHomes(flat);
  let k = 0;
  for (const pairs of extra) rounds.push(pairs.map(([a, b]) => (home.get(k++) ? [a, b] : [b, a])));
  const days = shuffle(rounds, r).map((pairs, day) =>
    pairs.map(([h, a], n): ScheduledGame => ({ id: `${season}-${day}-${n}`, season, day, n, home: h, away: a, era: L.teamById.get(h)!.homeEra })),
  );
  scheduleCache.set(key, days);
  return days;
}

// ---------------------------------------------------------------- results
export interface PlayedGame extends ScheduledGame {
  result: GameResult;
  homeScore: number;
  awayScore: number;
  winner: string;
}

export function playGame(L: League, g: ScheduledGame): PlayedGame {
  const rs = RULE_SETS.find((x) => x.id === g.era)!;
  const result = simulateGame(L.rosters.get(g.home)!, L.rosters.get(g.away)!, rs, hashSeed("game", L.def.version, L.def.dataVersion, g.id));
  return { ...g, result, homeScore: result.scoreA, awayScore: result.scoreB, winner: result.scoreA > result.scoreB ? g.home : g.away };
}

// ---------------------------------------------------------------- standings
export interface TeamRecord {
  id: string;
  w: number;
  l: number;
  hw: number;
  hl: number;
  pf: number;
  pa: number;
  byEra: Record<string, [number, number]>;
  results: ("W" | "L")[]; // chronological
}
export interface StandingRow extends TeamRecord {
  pct: number;
  gb: number;
  streak: string;
  last10: string;
  seed: number; // within conference
}

function emptyRecord(id: string): TeamRecord {
  return { id, w: 0, l: 0, hw: 0, hl: 0, pf: 0, pa: 0, byEra: {}, results: [] };
}

function addGame(recs: Map<string, TeamRecord>, g: PlayedGame) {
  for (const id of [g.home, g.away]) {
    const r = recs.get(id)!;
    const win = g.winner === id;
    const isHome = id === g.home;
    if (win) r.w++; else r.l++;
    if (isHome) { if (win) r.hw++; else r.hl++; }
    r.pf += isHome ? g.homeScore : g.awayScore;
    r.pa += isHome ? g.awayScore : g.homeScore;
    const e = (r.byEra[g.era] ??= [0, 0]);
    e[win ? 0 : 1]++;
    r.results.push(win ? "W" : "L");
  }
}

const streakOf = (rs: ("W" | "L")[]) => {
  if (!rs.length) return "—";
  const last = rs[rs.length - 1];
  let n = 0;
  for (let i = rs.length - 1; i >= 0 && rs[i] === last; i--) n++;
  return `${last}${n}`;
};

export function rankConference(L: League, recs: Map<string, TeamRecord>, conf: "East" | "West"): StandingRow[] {
  const rows = L.teams
    .filter((t) => t.conf === conf)
    .map((t) => recs.get(t.id)!)
    .map((r) => ({ ...r, pct: r.w + r.l ? r.w / (r.w + r.l) : 0 }))
    .sort((a, b) => b.pct - a.pct || (b.pf - b.pa) - (a.pf - a.pa) || (a.id < b.id ? -1 : 1));
  const lead = rows[0];
  return rows.map((r, i) => {
    const l10 = r.results.slice(-10);
    return {
      ...r,
      gb: ((lead.w - r.w) + (r.l - lead.l)) / 2,
      streak: streakOf(r.results),
      last10: `${l10.filter((x) => x === "W").length}-${l10.filter((x) => x === "L").length}`,
      seed: i + 1,
    };
  });
}

// ---------------------------------------------------------------- playoffs
export interface Series {
  id: string; // `R${round}-${conf}-${slot}`
  round: number;
  conf: "East" | "West" | "Finals";
  high: string; // higher seed (home court)
  low: string;
  highSeed: number;
  lowSeed: number;
  wins: [number, number]; // [high, low]
  games: PlayedGame[];
  winner: string | null;
}
const HOME_PATTERN = [true, true, false, false, true, false, true]; // 2-2-1-1-1, true = higher seed hosts

// ---------------------------------------------------------------- season state (memoized, incremental)
/** The most recent game day of the season that had games (playoff off-days and the offseason have none). */
export function latestResults(st: SeasonState): PlayedGame[] {
  for (let d = st.days.length - 1; d >= 0; d--) if (st.days[d].length) return st.days[d];
  return [];
}

export interface SeasonState {
  season: number;
  daysPlayed: number; // game days of this season that are final
  days: PlayedGame[][]; // final games by day (index = day; empty once a playoff round's series are all decided, and in the offseason)
  records: Map<string, TeamRecord>; // regular season only
  series: Series[];
  champion: string | null;
  box: Map<string, { team: string; gp: number; min: number; pts: number; reb: number; ast: number }>; // regular season, by stint id
}

const stateCache = new Map<string, SeasonState>();

function addBox(st: SeasonState, team: string, lines: BoxLine[]) {
  for (const b of lines) {
    const t = st.box.get(b.id) ?? { team, gp: 0, min: 0, pts: 0, reb: 0, ast: 0 };
    t.gp++;
    t.min += b.min;
    t.pts += b.pts;
    t.reb += b.reb;
    t.ast += b.ast;
    st.box.set(b.id, t);
  }
}

function seedPlayoffs(L: League, st: SeasonState) {
  for (const conf of ["East", "West"] as const) {
    const rows = rankConference(L, st.records, conf).slice(0, 8);
    // bracket order: 1v8, 4v5, 2v7, 3v6 (winners of adjacent slots meet)
    [[0, 7], [3, 4], [1, 6], [2, 5]].forEach(([h, l], slot) =>
      st.series.push({ id: `R0-${conf}-${slot}`, round: 0, conf, high: rows[h].id, low: rows[l].id, highSeed: h + 1, lowSeed: l + 1, wins: [0, 0], games: [], winner: null }),
    );
  }
}

function nextRound(L: League, st: SeasonState, round: number) {
  const prev = st.series.filter((s) => s.round === round - 1);
  const pct = (id: string) => {
    const r = st.records.get(id)!;
    return r.w / Math.max(1, r.w + r.l);
  };
  const pair = (a: Series, b: Series, conf: Series["conf"], slot: number): Series => {
    const wa = a.winner!, wb = b.winner!;
    const sa = wa === a.high ? a.highSeed : a.lowSeed;
    const sb = wb === b.high ? b.highSeed : b.lowSeed;
    // higher seed hosts; across conferences (Finals) the better regular-season record hosts
    const aHigh = conf === "Finals" ? pct(wa) > pct(wb) || (pct(wa) === pct(wb) && wa < wb) : sa < sb;
    return {
      id: `R${round}-${conf}-${slot}`, round, conf, high: aHigh ? wa : wb, low: aHigh ? wb : wa,
      highSeed: aHigh ? sa : sb, lowSeed: aHigh ? sb : sa, wins: [0, 0], games: [], winner: null,
    };
  };
  if (round < 3) {
    for (const conf of ["East", "West"] as const) {
      const ps = prev.filter((s) => s.conf === conf);
      for (let i = 0; i < ps.length; i += 2) st.series.push(pair(ps[i], ps[i + 1], conf, i / 2));
    }
  } else {
    const e = prev.find((s) => s.conf === "East")!;
    const w = prev.find((s) => s.conf === "West")!;
    st.series.push(pair(e, w, "Finals", 0));
  }
}

function playDay(L: League, st: SeasonState, day: number) {
  const games: PlayedGame[] = [];
  if (day < REG_DAYS) {
    for (const g of regularSchedule(L, st.season)[day]) {
      const p = playGame(L, g);
      addGame(st.records, p);
      addBox(st, p.home, p.result.boxA);
      addBox(st, p.away, p.result.boxB);
      games.push(p);
    }
  } else if (day < REG_DAYS + ROUND_DAYS * PLAYOFF_ROUNDS) {
    const rel = day - REG_DAYS;
    const round = Math.floor(rel / ROUND_DAYS);
    const gameNo = rel % ROUND_DAYS;
    if (gameNo === 0) {
      if (round === 0) seedPlayoffs(L, st);
      else nextRound(L, st, round);
    }
    let n = 0;
    for (const s of st.series.filter((x) => x.round === round && !x.winner)) {
      const highHome = HOME_PATTERN[gameNo];
      const g: ScheduledGame = {
        id: `${st.season}-${day}-${n}`, season: st.season, day, n: n++,
        home: highHome ? s.high : s.low, away: highHome ? s.low : s.high,
        era: L.teamById.get(highHome ? s.high : s.low)!.homeEra,
        playoff: { round, series: s.id, game: gameNo + 1 },
      };
      const p = playGame(L, g);
      s.games.push(p);
      s.wins[p.winner === s.high ? 0 : 1]++;
      if (s.wins[0] === 4 || s.wins[1] === 4) s.winner = s.wins[0] === 4 ? s.high : s.low;
      games.push(p);
    }
    if (round === PLAYOFF_ROUNDS - 1) {
      const f = st.series.find((x) => x.round === round);
      if (f?.winner) st.champion = f.winner;
    }
  }
  st.days.push(games);
  st.daysPlayed = day + 1;
}

/** Season state with the first `days` game days played (clamped to the season length). */
export function seasonState(L: League, season: number, days: number): SeasonState {
  const key = `${L.def.version}:${L.def.dataVersion}:${season}`;
  let st = stateCache.get(key);
  const target = Math.max(0, Math.min(SEASON_DAYS, days));
  if (!st || st.daysPlayed > target) {
    st = {
      season, daysPlayed: 0, days: [], records: new Map(L.teams.map((t) => [t.id, emptyRecord(t.id)])),
      series: [], champion: null, box: new Map(),
    };
  }
  while (st.daysPlayed < target) playDay(L, st, st.daysPlayed);
  // only cache forward progress: a request for an earlier day builds a throwaway state
  const cached = stateCache.get(key);
  if (!cached || cached.daysPlayed <= st.daysPlayed) stateCache.set(key, st);
  return st;
}

/** Where the league stands at absolute game day `g` (games of day g are not yet final). */
export function leagueNow(L: League, g: number) {
  if (g <= 0) return { season: 1, day: 0, state: seasonState(L, 1, 0), preseason: true as const };
  const season = seasonOf(g);
  const day = dayInSeason(g);
  return { season, day, state: seasonState(L, season, day), preseason: false as const };
}

/** Champions of every completed season before `season`. */
export function pastChampions(L: League, season: number): { season: number; champion: string; runnerUp: string; finals: [number, number] }[] {
  const out = [];
  for (let s = 1; s < season; s++) {
    const st = seasonState(L, s, SEASON_DAYS);
    const f = st.series.find((x) => x.round === PLAYOFF_ROUNDS - 1)!;
    out.push({ season: s, champion: f.winner!, runnerUp: f.winner === f.high ? f.low : f.high, finals: f.wins });
  }
  return out;
}

/** Simple team strength used for upset detection and previews: average starter overall plus bench. */
export function teamRating(L: League, id: string): number {
  const r = L.rosters.get(id) ?? [];
  const v = (s: Stint) => s.A.ovr ?? 60;
  const st = r.slice(0, 5).reduce((t, s) => t + v(s), 0) / 5;
  const bn = r.slice(5, 10).reduce((t, s) => t + v(s), 0) / Math.max(1, r.slice(5, 10).length);
  return st * 0.75 + bn * 0.25;
}

/** One-line recap from the box score. */
export function recap(L: League, g: PlayedGame): string {
  const win = g.winner;
  const lose = win === g.home ? g.away : g.home;
  const wBox = win === g.home ? g.result.boxA : g.result.boxB;
  const top = [...wBox].sort((a, b) => b.pts - a.pts || b.reb - a.reb)[0];
  const s = L.U.stintById.get(top.id)!;
  const margin = Math.abs(g.homeScore - g.awayScore);
  const verb = g.result.overtimes ? `survive ${g.result.overtimes > 1 ? `${g.result.overtimes}OT` : "OT"} against` : margin >= 20 ? "rout" : margin <= 3 ? "edge" : "beat";
  const extra = top.reb >= 15 ? ` and ${top.reb} rebounds` : top.ast >= 10 ? ` and ${top.ast} assists` : "";
  const name = (id: string) => L.teamById.get(id)!.name.split(" ").slice(-1)[0];
  const hi = Math.max(g.homeScore, g.awayScore);
  const lo = Math.min(g.homeScore, g.awayScore);
  return `${s.player.name} scores ${top.pts}${extra} as the ${name(win)} ${verb} the ${name(lose)}, ${hi}–${lo}.`;
}

// ---------------------------------------------------------------- presentation helpers
/** Team nickname ("Celtics", "Trail Blazers", "76ers"). */
export function nickname(L: League, id: string): string {
  const name = L.teamById.get(id)?.name ?? id;
  if (name.endsWith("Trail Blazers")) return "Trail Blazers";
  return name.split(" ").slice(-1)[0];
}

/** What a series looks like right now: "Celtics lead 3–1", "Series tied 2–2", "Celtics win 4–2". */
export function seriesLine(L: League, s: Series): string {
  const [h, l] = s.wins;
  if (s.winner) return `${nickname(L, s.winner)} win ${Math.max(h, l)}–${Math.min(h, l)}`;
  if (h === l) return h === 0 ? "Series begins" : `Series tied ${h}–${l}`;
  return `${nickname(L, h > l ? s.high : s.low)} lead ${Math.max(h, l)}–${Math.min(h, l)}`;
}

export interface Headline {
  kind: "upset" | "performance" | "streak" | "series" | "champion";
  text: string;
  gameId?: string;
  team?: string;
}

/** Storylines from the most recent final game day of `st`. */
export function headlines(L: League, st: SeasonState): Headline[] {
  const out: Headline[] = [];
  if (st.champion) {
    const f = st.series.find((s) => s.round === PLAYOFF_ROUNDS - 1)!;
    out.push({ kind: "champion", team: st.champion, text: `The ${L.teamById.get(st.champion)!.name} are Season ${st.season} champions, beating the ${nickname(L, st.champion === f.high ? f.low : f.high)} ${Math.max(...f.wins)}–${Math.min(...f.wins)} in the Finals.` });
  }
  const last = latestResults(st);
  // biggest upset by pre-game strength gap
  const upsets = last
    .map((g) => ({ g, gap: teamRating(L, g.winner === g.home ? g.away : g.home) - teamRating(L, g.winner) }))
    .filter((x) => x.gap >= 2)
    .sort((a, b) => b.gap - a.gap);
  if (upsets[0]) {
    const { g } = upsets[0];
    const lose = g.winner === g.home ? g.away : g.home;
    out.push({ kind: "upset", gameId: g.id, text: `Upset: the ${nickname(L, g.winner)} take down the ${nickname(L, lose)}, ${Math.max(g.homeScore, g.awayScore)}–${Math.min(g.homeScore, g.awayScore)}.` });
  }
  // top individual performance
  let best: { g: PlayedGame; b: BoxLine; team: string } | null = null;
  for (const g of last)
    for (const [team, box] of [[g.home, g.result.boxA], [g.away, g.result.boxB]] as const)
      for (const b of box) if (!best || b.pts + 0.3 * (b.reb + b.ast) > best.b.pts + 0.3 * (best.b.reb + best.b.ast)) best = { g, b, team };
  if (best) {
    const s = L.U.stintById.get(best.b.id)!;
    const extra = [best.b.reb >= 10 ? `${best.b.reb} rebounds` : "", best.b.ast >= 10 ? `${best.b.ast} assists` : ""].filter(Boolean).join(" and ");
    out.push({ kind: "performance", gameId: best.g.id, team: best.team, text: `${s.player.name} (${s.season - 1}–${String(s.season).slice(2)}) puts up ${best.b.pts} points${extra ? `, ${extra}` : ""} for the ${nickname(L, best.team)}.` });
  }
  if (st.daysPlayed <= REG_DAYS) {
    const rows = [...st.records.values()].map((r) => ({ r, s: streakOf(r.results) }));
    const hot = rows.filter((x) => x.s.startsWith("W")).sort((a, b) => Number(b.s.slice(1)) - Number(a.s.slice(1)))[0];
    if (hot && Number(hot.s.slice(1)) >= 5) out.push({ kind: "streak", team: hot.r.id, text: `The ${nickname(L, hot.r.id)} have won ${hot.s.slice(1)} straight.` });
    const cold = rows.filter((x) => x.s.startsWith("L")).sort((a, b) => Number(b.s.slice(1)) - Number(a.s.slice(1)))[0];
    if (cold && Number(cold.s.slice(1)) >= 6) out.push({ kind: "streak", team: cold.r.id, text: `The ${nickname(L, cold.r.id)} have lost ${cold.s.slice(1)} in a row.` });
  } else if (!st.champion) {
    const round = Math.max(...st.series.map((s) => s.round));
    for (const s of st.series.filter((x) => x.round === round)) out.push({ kind: "series", team: s.high, text: `${ROUND_NAMES[round]}: ${nickname(L, s.high)} vs ${nickname(L, s.low)}, ${seriesLine(L, s).toLowerCase().replace(/^./, (c) => c.toUpperCase())}.` });
  }
  return out;
}

/** The next game day's matchups (regular season: the schedule; playoffs: the next game of each live series). */
export function upcoming(L: League, st: SeasonState): { home: string; away: string; era: string; label?: string }[] {
  const day = st.daysPlayed;
  if (day < REG_DAYS) return regularSchedule(L, st.season)[day].map((g) => ({ home: g.home, away: g.away, era: g.era }));
  if (day >= REG_DAYS + ROUND_DAYS * PLAYOFF_ROUNDS) return [];
  const rel = day - REG_DAYS;
  const round = Math.floor(rel / ROUND_DAYS);
  const gameNo = rel % ROUND_DAYS;
  if (gameNo === 0) return []; // a new round: matchups are set when it tips off
  return st.series
    .filter((s) => s.round === round && !s.winner)
    .map((s) => {
      const highHome = HOME_PATTERN[gameNo];
      const home = highHome ? s.high : s.low;
      return { home, away: highHome ? s.low : s.high, era: L.teamById.get(home)!.homeEra, label: `${ROUND_NAMES[round]} · Game ${gameNo + 1} · ${seriesLine(L, s)}` };
    });
}

/** Regular-season per-game leaders (players with at least half their team's games). */
export function leaders(L: League, st: SeasonState, stat: "pts" | "reb" | "ast", n = 5) {
  const teamGames = (team: string) => {
    const r = st.records.get(team)!;
    return r.w + r.l;
  };
  return [...st.box.entries()]
    .filter(([, v]) => v.gp >= Math.max(1, teamGames(v.team) / 2))
    .map(([id, v]) => ({ stint: L.U.stintById.get(id)!, team: v.team, gp: v.gp, value: v[stat] / v.gp }))
    .sort((a, b) => b.value - a.value)
    .slice(0, n);
}

/** Find a final game by id within a season state. */
export function findGame(st: SeasonState, id: string): PlayedGame | null {
  const [, d] = id.split("-").map(Number);
  return st.days[d]?.find((g) => g.id === id) ?? null;
}
