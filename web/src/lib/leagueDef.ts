// The team pool the Daily Cup draws from. Five kinds of team, all built at export time by
// scripts/export-league.ts into public/data/pool.json (building hundreds of rosters in the browser is slow):
//
//   season     a real team as it was: the 1995-96 Bulls with that year's players, by minutes played
//   decade     a franchise's best of one decade: the 1980s Celtics (one season per player)
//   college    a college's NBA alumni: Duke, UCLA, Kentucky
//   franchise  a current franchise's all-time roster (the original 30)
//   themed     the challenge library's rosters: Ringless Legends, The Undrafted, The Snipers; and the what-ifs,
//              a real team with the player it passed over in the draft (WHAT_IFS)
//
// A team needs MIN_ROSTER players to enter. Rosters are starters PG..C, then bench in rotation order.

import { ABOUT, CHALLENGES } from "./challenges";
import { generate } from "./optimizer";
import { RULE_SETS } from "./matchup";
import { describe, describeRoster, surname, type RuleSet } from "./rules";
import { POSITIONS, decadeOf, type Stint, type Universe } from "./types";

export const LEAGUE_VERSION = 4; // 4: seeded and ordered by simulated strength (lib/power.ts); 3: the Daily Cup over a pool of teams
export const LEAGUE_ROSTER_SIZE = 12;
export const MIN_ROSTER = 10;
/** Day 0 starts at this instant: 02:00 UTC is 9 pm Eastern standard time (10 pm in summer). A new cup starts every 24 hours. */
export const LEAGUE_EPOCH = "2026-12-07T02:00:00Z";
/** How many real single-season teams are kept (the strongest by roster rating). */
export const SEASON_TEAMS = 400;

export type TeamKind = "season" | "decade" | "college" | "franchise" | "themed";

export interface LeagueTeam {
  id: string; // "S:1996:CHI", "D:BOS:1980", "C:Duke", "F:BOS", "T:ringless"
  kind: TeamKind;
  name: string; // "1995–96 Chicago Bulls"
  /** what the team is called in a sentence after "the": "’96 Bulls", "1980s Celtics", "Duke alumni" */
  short: string;
  c1: string;
  c2: string;
  /** the RULE_SETS era home games are played under: the era of the starters' median season */
  homeEra: string;
  /** the roster on paper: starter overall plus bench (see rate()); for a real season team, set from its real net rating (lib/anchor.ts) */
  rating: number;
  /**
   * How good the team is by results (lib/power.ts): its average margin against the rest of the pool on neutral
   * terms, in points over an average real team. What the Ladder is ordered by and a cup is seeded by. Absent on a
   * Lab roster, which is estimated from its rating.
   */
  power?: number;
  /** the rest of what those games showed */
  sim?: SimRecord;
  roster: string[]; // stint ids
  /** the franchise a season, decade or franchise team belongs to */
  fr?: string;
  /**
   * A real season team's anchor, in FG%: how much better (or worse) the team really was than its players' ratings
   * add up to in the simulation. Fitted by lib/anchor.ts to the team's real net rating; absent for every other kind.
   */
  edge?: number;
  /** what a real season team really did: its record, its net rating (points per 100 possessions) and whether it made the playoffs. Observed. */
  real?: RealSeason;
  /** what a themed team is, in a line: its rules, or the draft it rewrites */
  about?: string;
  /** a roster built in the Lab: never in pool.json */
  guest?: boolean;
}

/**
 * A real team's season as it happened (Basketball-Reference's team summary). Observed. The first four fields are
 * always there; the rest came later to the record and are absent for the oldest seasons.
 */
export interface RealSeason {
  w: number;
  l: number;
  net: number;
  playoffs: boolean;
  /** how many teams the league had, which every rank below is out of */
  teams?: number;
  /** points per 100 possessions scored and allowed, possessions per 48 minutes, and average margin */
  ortg?: number;
  drtg?: number;
  pace?: number;
  mov?: number;
  age?: number;
  arena?: string;
  /** the four factors at each end, as rates: shooting (eFG%), turnovers per 100 plays, rebounding share, free throws made per shot */
  efg?: number; tov?: number; orb?: number; ft?: number;
  oefg?: number; otov?: number; drb?: number; oft?: number;
  /** threes as a share of its shots, and the league's that season */
  x3par?: number;
  lg3par?: number;
  /** where it stood in the league that season, 1 being best for the team (for pace, fastest); a key is missing where the number is */
  rank?: Partial<Record<"wins" | "net" | "off" | "def" | "pace" | "efg" | "tov" | "orb" | "ft" | "oefg" | "otov" | "drb" | "oft" | "x3par", number>>;
  /** its regular season game by game (data/raw/Games.csv); absent where the game file does not reach or does not agree with the record */
  games?: SeasonGames;
  /** its playoff series in order; absent if it played none or the game file does not reach that spring */
  series?: PlayoffSeries[];
}

/** One game from a team's side: the day, the opponent's name, the score and whether it was at home. */
export interface GameNote { date: string; opp: string; pf: number; pa: number; home: boolean }
/** Records are [won, lost]. Observed. */
export interface SeasonGames {
  /** at home and away; absent before 1975, when many games were on neutral courts the file does not mark */
  home?: [number, number];
  road?: [number, number];
  /** games decided by three points or fewer */
  close: [number, number];
  /** against teams that finished above .500 */
  winning: [number, number];
  /** its first twenty games */
  start: [number, number];
  /** longest runs of wins and of defeats */
  streakW: number;
  streakL: number;
  /** widest win and heaviest defeat */
  best: GameNote;
  worst?: GameNote;
}
export interface PlayoffSeries {
  opp: string;
  w: number;
  l: number;
  /** the last two rounds are named; earlier ones are not (byes make their number uncertain) */
  round?: "finals" | "semis";
}

/** A team's measured games in summary (lib/power.ts). Simulated. */
export interface SimRecord {
  /** its record in them (a pool built before they were counted has none) */
  w?: number;
  l?: number;
  /** the share of them it won */
  win: number;
  /** points a game, for and against */
  pf: number;
  pa: number;
  /**
   * its offense and its defense: points per 100 possessions beside the average game under the same rules, so a team
   * from a slow era is not read as unable to score. For `def`, lower is better.
   */
  off: number;
  def: number;
  /** threes as a share of its field-goal attempts, and assists per made basket */
  tpr: number;
  ast: number;
  /** points its own era's rules are worth to it against teams of other eras; null when it met too few of them */
  home: number | null;
}

export interface LeagueDef {
  version: number;
  dataVersion: string;
  epoch: string;
  teams: LeagueTeam[];
  /** how many games were simulated to build the pool: fitting the anchors (lib/anchor.ts) and measuring strength (lib/power.ts) */
  sims?: { anchor: number; power: number };
}

export function eraForSeason(season: number): string {
  // season = end year (1979-80 -> 1980), matching the rule sets' labeled spans
  if (season < 1980) return "pre3";
  if (season < 1995) return "handcheck";
  if (season < 2005) return "iso";
  return "freedom";
}

/** Team strength: average starter overall, plus a quarter weight on the next five. */
export function rate(roster: Stint[]): number {
  const v = (s: Stint) => s.A.ovr ?? 60;
  const st = roster.slice(0, 5).reduce((t, s) => t + v(s), 0) / 5;
  const bench = roster.slice(5, 10);
  const bn = bench.reduce((t, s) => t + v(s), 0) / Math.max(1, bench.length);
  return Math.round((st * 0.75 + bn * 0.25) * 100) / 100;
}

export const homeEraOf = (roster: Stint[]) => {
  const seasons = roster.slice(0, 5).map((s) => s.season).sort((a, b) => a - b);
  const era = eraForSeason(seasons[Math.floor(seasons.length / 2)] ?? 2020);
  if (!RULE_SETS.some((r) => r.id === era)) throw new Error(`unknown era ${era}`);
  return era;
};

/** "Chicago Bulls" -> "Bulls"; "Portland Trail Blazers" -> "Trail Blazers" */
const nick = (name: string) => (name.endsWith("Trail Blazers") ? "Trail Blazers" : name.split(" ").slice(-1)[0]);

// Colors for teams with no franchise (colleges, themed rosters): fixed pairs that read on the paper background.
const PALETTE: [string, string][] = [
  ["#1f4e79", "#c9a227"], ["#7a1f2b", "#d9d2c0"], ["#1e5c3a", "#e0b84c"], ["#3b2a6b", "#c9c2e0"], ["#8a4b12", "#1c1c1c"],
  ["#0f5a66", "#e6d5a8"], ["#5a1846", "#e3b23c"], ["#2d3a8c", "#e05a2b"], ["#234d20", "#c8d5b9"], ["#6b2d0f", "#f0c987"],
  ["#14213d", "#fca311"], ["#4a4e69", "#c9ada7"], ["#7b2d26", "#f2e8cf"], ["#005f73", "#ee9b00"], ["#3d405b", "#e07a5f"],
];
function hashColor(id: string): [string, string] {
  let h = 0x811c9dc5;
  for (const ch of id) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193);
  }
  return PALETTE[(h >>> 0) % PALETTE.length];
}

/**
 * A real team's rotation: the twelve who played most. The starters are the five who started the most games, where
 * games started were recorded for the whole rotation (from 1981-82); before that, the five who played most. They are
 * placed PG..C by listed position where possible, and the bench follows in order of minutes.
 */
export function seasonRoster(stints: Stint[]): Stint[] {
  const minutes = (s: Stint) => (s.mpg ?? 0) * (s.g ?? 0);
  const byMinutes = [...stints].sort((a, b) => minutes(b) - minutes(a) || (a.id < b.id ? -1 : 1)).slice(0, LEAGUE_ROSTER_SIZE);
  if (byMinutes.length < 5) return byMinutes;
  const started = byMinutes.every((s) => s.gs != null)
    ? [...byMinutes].sort((a, b) => b.gs! - a.gs! || minutes(b) - minutes(a) || (a.id < b.id ? -1 : 1)).slice(0, 5)
    : byMinutes.slice(0, 5);
  const twelve = [...started, ...byMinutes.filter((s) => !started.includes(s))];
  // starters: each in his listed position if it is free
  const slots: (Stint | null)[] = [null, null, null, null, null];
  const loose: Stint[] = [];
  for (const s of twelve.slice(0, 5)) {
    const i = s.pos ? POSITIONS.indexOf(s.pos) : -1;
    if (i >= 0 && !slots[i]) slots[i] = s;
    else loose.push(s);
  }
  // whoever is left takes the open slot nearest his listed position
  for (const s of loose) {
    const want = s.pos ? POSITIONS.indexOf(s.pos) : 2;
    const open = slots.map((x, i) => (x ? -1 : i)).filter((i) => i >= 0).sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b);
    slots[open[0]] = s;
  }
  return [...(slots as Stint[]), ...twelve.slice(5)];
}

/**
 * The what-ifs: a real team in the season after a draft, with the man it passed over in place of the man it took.
 * [season, franchise, the player passed over, the player taken]. Checked against the draft record when built.
 */
export const WHAT_IFS: [number, string, string, string][] = [
  [1973, "POR", "mcadobo01", "martila01"], // LaRue Martin first; Bob McAdoo second
  [1985, "POR", "jordami01", "bowiesa01"], // Sam Bowie second; Michael Jordan third
  [1999, "LAC", "cartevi01", "olowomi01"], // Michael Olowokandi first; Vince Carter fifth
  [2002, "WAS", "gasolpa01", "brownkw01"], // Kwame Brown first; Pau Gasol third
  [2004, "DET", "wadedw01", "milicda01"], // Darko Miličić second; Dwyane Wade fifth. The Pistons won the title anyway
  [2007, "CHO", "roybr01", "morriad01"], // Adam Morrison third; Brandon Roy sixth
  [2008, "POR", "duranke01", "odengr01"], // Greg Oden first; Kevin Durant second
  [2010, "MEM", "hardeja01", "thabeha01"], // Hasheem Thabeet second; James Harden third
  [2010, "MIN", "curryst01", "flynnjo01"], // Jonny Flynn sixth; Stephen Curry seventh
  [2014, "CLE", "antetgi01", "bennean01"], // Anthony Bennett first; Giannis Antetokounmpo fifteenth
  [2018, "PHI", "tatumja01", "fultzma01"], // Markelle Fultz first; Jayson Tatum third
  [2019, "SAC", "doncilu01", "baglema01"], // Marvin Bagley second; Luka Dončić third
];
const ORDINAL = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth"];

const OPEN: RuleSet = { candidate: [], roster: [{ kind: "uniquePlayer" }], prefer: [] };

export function buildLeagueDef(U: Universe, dataVersion: string): LeagueDef {
  const teams: LeagueTeam[] = [];
  const make = (id: string, kind: TeamKind, name: string, short: string, colors: [string, string], roster: Stint[], fr?: string, about?: string) => {
    if (roster.length < MIN_ROSTER) return;
    teams.push({ id, kind, name, short, c1: colors[0], c2: colors[1], homeEra: homeEraOf(roster), rating: rate(roster), roster: roster.map((s) => s.id), ...(fr ? { fr } : {}), ...(about ? { about } : {}) });
  };
  const built = (rules: RuleSet) => generate({ rules, objective: "greatness", size: LEAGUE_ROSTER_SIZE }, U).roster;
  const frColors = (fr: string): [string, string] => {
    const f = U.franchiseById.get(fr);
    return f ? [f.c1, f.c2] : hashColor(fr);
  };

  // franchise: the original 30 all-time rosters
  const active = [...U.franchises].filter((f) => f.conf === "East" || f.conf === "West").sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const f of active)
    make(`F:${f.id}`, "franchise", `All-Time ${f.name}`, `All-Time ${nick(f.name)}`, [f.c1, f.c2], built({ ...OPEN, candidate: [{ kind: "franchise", ids: [f.id] }] }), f.id);
  if (teams.length !== 30) throw new Error(`expected 30 active franchises, found ${teams.length}`);

  // season: real teams, the strongest SEASON_TEAMS by rating
  const bySeason = new Map<string, Stint[]>();
  for (const s of U.stints) (bySeason.get(`${s.season}:${s.fr}`) ?? bySeason.set(`${s.season}:${s.fr}`, []).get(`${s.season}:${s.fr}`)!).push(s);
  const seasons = [...bySeason.entries()]
    .map(([key, stints]) => ({ key, roster: seasonRoster(stints) }))
    .filter((x) => x.roster.length >= MIN_ROSTER)
    .map((x) => ({ ...x, rating: rate(x.roster) }))
    .sort((a, b) => b.rating - a.rating || (a.key < b.key ? -1 : 1))
    .slice(0, SEASON_TEAMS);
  for (const { key, roster } of seasons) {
    const [season, fr] = [Number(key.split(":")[0]), key.split(":")[1]];
    const teamName = roster[0].teamName;
    make(`S:${season}:${fr}`, "season", `${season - 1}–${String(season).slice(2)} ${teamName}`, `’${String(season).slice(2)} ${nick(teamName)}`, frColors(fr), roster, fr);
  }

  // decade: each franchise's best of each decade it played in
  const decades = new Set<string>();
  for (const s of U.stints) decades.add(`${s.fr}:${decadeOf(s.season)}`);
  for (const key of [...decades].sort()) {
    const [fr, dec] = [key.split(":")[0], Number(key.split(":")[1])];
    const roster = built({ ...OPEN, candidate: [{ kind: "franchise", ids: [fr] }, { kind: "decades", values: [dec] }] });
    if (roster.length < MIN_ROSTER) continue;
    // the name the franchise went by for most of that roster
    const names = new Map<string, number>();
    for (const s of roster) names.set(s.teamName, (names.get(s.teamName) ?? 0) + 1);
    const teamName = [...names].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
    make(`D:${fr}:${dec}`, "decade", `${dec}s ${teamName}`, `${dec}s ${nick(teamName)}`, frColors(fr), roster, fr);
  }

  // college: every college with enough NBA alumni
  const colleges = new Map<string, number>();
  for (const p of U.players.values()) for (const c of p.colleges) colleges.set(c, (colleges.get(c) ?? 0) + 1);
  for (const college of [...colleges].filter(([, n]) => n >= MIN_ROSTER).map(([c]) => c).sort())
    make(`C:${college}`, "college", `${college} alumni`, `${college} alumni`, hashColor(`C:${college}`), built({ ...OPEN, candidate: [{ kind: "college", any: [college] }] }));

  // themed: the challenge library (its franchise challenges are the franchise teams above)
  for (const c of CHALLENGES.filter((x) => x.status === "ready" && x.category !== "Franchise history")) {
    const about = ABOUT[c.id] ?? [...c.rules.candidate.map((r) => describe(r, U)), ...c.rules.roster.filter((r) => r.kind !== "uniquePlayer").map((r) => describeRoster(r, U))].join(" · ");
    make(`T:${c.id}`, "themed", c.title, c.title.replace(/^The /, ""), hashColor(`T:${c.id}`), generate({ rules: c.rules, objective: c.objective, size: LEAGUE_ROSTER_SIZE }, U).roster, undefined, about || undefined);
  }

  // the what-ifs: the real rotation, without the man the team drafted and with the man it passed over as he was that season
  for (const [season, fr, inId, outId] of WHAT_IFS) {
    const got = U.players.get(inId), took = U.players.get(outId);
    const abbrs = U.franchiseById.get(fr)?.abbrs ?? [];
    if (!got?.draft || !took?.draft || got.draft.year !== season - 1 || took.draft.year !== season - 1 || !abbrs.includes(took.draft.team) || !(took.draft.pick! < got.draft.pick!))
      throw new Error(`what-if ${season} ${fr}: the draft record does not bear it out`);
    const his = (U.stintsByPlayer.get(inId) ?? []).filter((s) => s.season === season).sort((a, b) => (b.mpg ?? 0) * (b.g ?? 0) - (a.mpg ?? 0) * (a.g ?? 0))[0];
    const club = (bySeason.get(`${season}:${fr}`) ?? []).filter((s) => s.pid !== outId && s.pid !== inId);
    if (!his || club.length + 1 < MIN_ROSTER) throw new Error(`what-if ${season} ${fr}: no such season to rewrite`);
    const teamName = club[0].teamName;
    const roster = seasonRoster([...club, his]);
    if (!roster.includes(his)) throw new Error(`what-if ${season} ${fr}: ${got.name} does not make the rotation`);
    const years = `${season - 1}–${String(season).slice(2)}`;
    make(`W:${season}:${fr}:${inId}`, "themed", `${years} ${teamName} with ${got.name}`, `’${String(season).slice(2)} ${nick(teamName)} with ${surname(got.name)}`, frColors(fr), roster, fr,
      `What if: the ${years} ${nick(teamName)} had they drafted ${got.name}, the ${ORDINAL[got.draft.pick!] ?? `${got.draft.pick}th`} pick of ${season - 1}, and not ${took.name}, the ${ORDINAL[took.draft.pick!]}. He plays as he did as a rookie`);
  }

  // two teams must not answer to one short name (Charlotte's and New Orleans's 2000s Hornets): both take their full names
  const shorts = new Map<string, number>();
  for (const t of teams) shorts.set(t.short, (shorts.get(t.short) ?? 0) + 1);
  for (const t of teams) if (shorts.get(t.short)! > 1) t.short = t.name;
  if (new Set(teams.map((t) => t.id)).size !== teams.length) throw new Error("duplicate team ids in the pool");
  return { version: LEAGUE_VERSION, dataVersion, epoch: LEAGUE_EPOCH, teams };
}

/** Short fingerprint of the universe file, so the pool notices when the data underneath it changes. */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
