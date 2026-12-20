// The Ladder: this browser's own team, climbing the pool. The pool teams in order of strength are the rungs;
// the viewer's team holds one position among them and everyone below it shifts down one. There is no
// server, so the team, its rung and its history live in localStorage (lib/useLadder.ts) and nobody else
// sees them.
//
//   scheduled games  SCHEDULED_PER_DAY a day, on the clock, played whether or not anyone is watching.
//                    The opponent is drawn from the rungs near the team, either side. Beat a team above:
//                    take its rung. Lose to a team below: fall to its rung. The expected results move the
//                    team one rung: up for beating a team below, down for losing to a team above. The two
//                    halves mirror each other, so a team comes to rest where it wins as often as it loses.
//   called games     CALLS_PER_DAY a day, against a chosen team above, played at once on its court.
//                    Win: take its rung. Lose: fall as many rungs as the win would have gained, so
//                    calling out a team only pays if the team can really beat it.
//
// How far a game can reach scales with the team's rank, so the bottom of the ladder is climbed quickly and
// the top slowly. Everything here is a pure function of (league, state, clock): settling twice, or in two
// tabs, gives the same state.

import { DAY_MS, GUEST_ID, dayStart, exhibition, powerOf, withGuest, type Game, type League } from "./league";
import type { LeagueDef, LeagueTeam } from "./leagueDef";
import { rosterFromShare } from "./resolveSlots";
import { hashSeed, rng, type BoxLine } from "./sim";

export const LADDER_VERSION = 1;
export const SCHEDULED_PER_DAY = 3;
export const CALLS_PER_DAY = 2;
/** How long a scheduled game is live for. */
export const LIVE_MS = 8 * 60_000;
/** Scheduled games that ended longer ago than this are not played: the team was idle. */
export const CATCH_UP_MS = 7 * DAY_MS;
/** A scheduled opponent is within this share of the team's rank, either side (at least MIN_REACH rungs). */
export const NEAR_REACH = 0.15;
export const MIN_REACH = 5;
/** The three teams on offer for a called game: this share of the team's rank above it. */
export const CALL_REACH: { label: string; share: number }[] = [
  { label: "Next up", share: 0.02 },
  { label: "A stretch", share: 0.1 },
  { label: "A reach", share: 0.2 },
];
const LOG_MAX = 200;
const SLOT_MS = DAY_MS / SCHEDULED_PER_DAY;

export interface LadderEntry {
  id: string; // "l-<slot>" scheduled, "c-<seed>" called
  kind: "scheduled" | "called";
  /** final whistle, ms since the Unix epoch */
  t: number;
  opp: string;
  /** the viewer's team was at home */
  home: boolean;
  seed: number;
  /** index into LadderState.rosters: the roster that played */
  roster: number;
  us: number;
  them: number;
  won: boolean;
  /** rank before and after (1 = top) */
  from: number;
  to: number;
  /** the team records this game set (never the team's first game, which sets them all) */
  rec?: RecordKey[];
}

// ---------------------------------------------------------------- the record book
// The log is capped and keeps no box scores, so the team's records are kept as it plays: single-game bests
// for a player and for the team, the longest winning run, and every player's totals in the team's games.
export type PlayerStat = "pts" | "reb" | "ast" | "tpm";
export type TeamStat = "team" | "margin" | "upset";
export type RecordKey = PlayerStat | TeamStat;
export const PLAYER_STATS: PlayerStat[] = ["pts", "reb", "ast", "tpm"];
export const RECORD_LABEL: Record<RecordKey, string> = {
  pts: "Points in a game", reb: "Rebounds in a game", ast: "Assists in a game", tpm: "Threes in a game",
  team: "Team points in a game", margin: "Biggest win", upset: "Biggest upset",
};
export interface Mark {
  v: number;
  /** stint id, for a player's record */
  who?: string;
  /** the log entry it was set in */
  game: string;
  t: number;
  opp: string;
}
export interface Book {
  marks: Partial<Record<RecordKey, Mark>>;
  /** longest winning run */
  longest: number;
  /** by stint id: games, points, rebounds, assists, threes */
  careers: Record<string, [number, number, number, number, number]>;
}
const EMPTY_BOOK: Book = { marks: {}, longest: 0, careers: {} };
export const bookOf = (s: LadderState): Book => s.book ?? EMPTY_BOOK;

/** The book after one more game. `gap` is how many rungs above the beaten team stood (0 if it was below, or the game was lost). */
function record(book: Book, e: LadderEntry, box: BoxLine[], gap: number): { book: Book; set: RecordKey[] } {
  const marks = { ...book.marks };
  const set: RecordKey[] = [];
  const offer = (k: RecordKey, v: number, who?: string) => {
    if (v <= 0 || v <= (marks[k]?.v ?? 0)) return;
    marks[k] = { v, ...(who ? { who } : {}), game: e.id, t: e.t, opp: e.opp };
    if (!set.includes(k)) set.push(k);
  };
  const careers = { ...book.careers };
  for (const b of box) {
    if (b.min <= 0) continue;
    for (const k of PLAYER_STATS) offer(k, b[k], b.id);
    const c = careers[b.id] ?? [0, 0, 0, 0, 0];
    careers[b.id] = [c[0] + 1, c[1] + b.pts, c[2] + b.reb, c[3] + b.ast, c[4] + b.tpm];
  }
  offer("team", e.us);
  if (e.won) offer("margin", e.us - e.them);
  offer("upset", gap);
  return { book: { marks, longest: book.longest, careers }, set };
}

export interface LadderState {
  v: number;
  name: string;
  /** every roster the team has played with or holds now, as share strings */
  rosters: string[];
  cur: number;
  /** how many pool teams stand above this one: rank - 1 */
  pos: number;
  w: number;
  l: number;
  /** current run: positive wins, negative losses */
  streak: number;
  /** best rank held */
  best: number;
  /** the next scheduled slot to be played */
  next: number;
  calls: { day: number; used: number };
  log: LadderEntry[];
  /** absent in a team stored before the record book existed */
  book?: Book;
}

const isInt = (v: unknown): v is number => Number.isInteger(v);
export const isLadderState = (v: unknown): v is LadderState | null => {
  if (v === null) return true;
  const s = v as LadderState;
  return (
    !!s && typeof s === "object" && s.v === LADDER_VERSION && typeof s.name === "string" &&
    Array.isArray(s.rosters) && s.rosters.every((x) => typeof x === "string") && isInt(s.cur) && s.cur >= 0 && s.cur < s.rosters.length &&
    isInt(s.pos) && s.pos >= 0 && isInt(s.w) && isInt(s.l) && isInt(s.streak) && isInt(s.best) && isInt(s.next) &&
    !!s.calls && isInt(s.calls.day) && isInt(s.calls.used) &&
    Array.isArray(s.log) && s.log.every((e) => !!e && typeof e.id === "string" && typeof e.opp === "string" && isInt(e.seed) && isInt(e.roster)) &&
    (s.book === undefined || (!!s.book && typeof s.book.marks === "object" && !!s.book.marks && isInt(s.book.longest) && typeof s.book.careers === "object" && !!s.book.careers))
  );
};

// ---------------------------------------------------------------- rungs
/** The pool as rungs, best first: by strength as the simulation plays it out on neutral terms (lib/power.ts). */
export const ladderOrder = (L: League): LeagueTeam[] =>
  L.teams.filter((t) => !t.guest).sort((a, b) => powerOf(L, b) - powerOf(L, a) || (a.id < b.id ? -1 : 1));
/** The rank of the pool team at index `i` when the viewer's team is at `pos` (no team: pass Infinity). */
export const rankOfIndex = (i: number, pos: number) => (i < pos ? i + 1 : i + 2);
export const rankOf = (s: LadderState) => s.pos + 1;

// ---------------------------------------------------------------- clock
/** Scheduled slots are numbered from the league epoch; each cup day has SCHEDULED_PER_DAY, evenly spaced. */
export const slotTip = (def: LeagueDef, k: number) => dayStart(def, Math.floor(k / SCHEDULED_PER_DAY)) + ((k % SCHEDULED_PER_DAY) + 0.5) * SLOT_MS;
export const slotEnd = (def: LeagueDef, k: number) => slotTip(def, k) + LIVE_MS;
/** The first slot that tips off after `t`. */
export function slotAfter(def: LeagueDef, t: number): number {
  let k = Math.max(0, Math.floor((t - Date.parse(def.epoch)) / SLOT_MS - 0.5));
  while (slotTip(def, k) <= t) k++;
  return k;
}

// ---------------------------------------------------------------- the team
export function newTeam(def: LeagueDef, rungs: number, share: string, name: string, now: number): LadderState {
  return {
    v: LADDER_VERSION, name, rosters: [share], cur: 0, pos: rungs, w: 0, l: 0, streak: 0, best: rungs + 1,
    next: slotAfter(def, now), calls: { day: -1, used: 0 }, log: [],
  };
}
/** The same team with another roster: rank and record are kept. */
export function withRoster(s: LadderState, share: string, name: string): LadderState {
  const at = s.rosters.indexOf(share);
  return at >= 0 ? { ...s, name, cur: at } : { ...s, name, rosters: [...s.rosters, share], cur: s.rosters.length };
}
/** The league with the viewer's team in it, as it is now. Null if the roster no longer resolves to five players. */
export function ladderLeague(base: League, s: LadderState, roster = s.cur): League | null {
  const own = rosterFromShare(base.U, s.rosters[roster] ?? null);
  return own && own.roster.length >= 5 ? withGuest(base, s.name, own.roster, s.name) : null;
}

// ---------------------------------------------------------------- games
interface Played { g: Game; idx: number; seed: number; home: boolean }
const rosterKey = (GL: League) => hashSeed(...GL.rosters.get(GUEST_ID)!.map((p) => p.id));

/** Scheduled slot `k` as it would be played from this state: the opponent depends on where the team stands. */
export function scheduledGame(GL: League, order: LeagueTeam[], s: LadderState, k: number): Played {
  const reach = Math.max(MIN_REACH, Math.ceil(rankOf(s) * NEAR_REACH));
  const lo = Math.max(0, s.pos - reach);
  const hi = Math.min(order.length - 1, s.pos + reach - 1);
  const idx = lo + Math.floor(rng(hashSeed("ladder-opp", GL.def.version, k, s.pos))() * (hi - lo + 1));
  const opp = order[idx].id;
  const home = k % 2 === 0;
  const seed = hashSeed("ladder", GL.def.version, GL.def.dataVersion, k, opp, rosterKey(GL));
  const tip = slotTip(GL.def, k);
  return { g: exhibition(GL, home ? GUEST_ID : opp, home ? opp : GUEST_ID, seed, { id: `l-${k}`, tip, end: tip + LIVE_MS }), idx, seed, home };
}

function apply(s: LadderState, rungs: number, kind: LadderEntry["kind"], p: Played): LadderState {
  const won = p.g.winner === GUEST_ID;
  const to =
    kind === "called" ? (won ? p.idx : Math.min(rungs, 2 * s.pos - p.idx))
    : won ? (p.idx < s.pos ? p.idx : Math.max(0, s.pos - 1))
    : p.idx >= s.pos ? p.idx + 1 : Math.min(rungs, s.pos + 1);
  const entry: LadderEntry = {
    id: p.g.id, kind, t: p.g.end, opp: p.home ? p.g.away : p.g.home, home: p.home, seed: p.seed, roster: s.cur,
    us: p.home ? p.g.homeScore : p.g.awayScore, them: p.home ? p.g.awayScore : p.g.homeScore, won, from: s.pos + 1, to: to + 1,
  };
  const streak = won ? Math.max(0, s.streak) + 1 : Math.min(0, s.streak) - 1;
  const { book, set } = record(bookOf(s), entry, p.home ? p.g.result.boxA : p.g.result.boxB, won ? Math.max(0, s.pos - p.idx) : 0);
  if (set.length && s.w + s.l > 0) entry.rec = set;
  return {
    ...s, pos: to, w: s.w + (won ? 1 : 0), l: s.l + (won ? 0 : 1), streak,
    best: Math.min(s.best, to + 1), log: [...s.log, entry].slice(-LOG_MAX),
    book: { ...book, longest: Math.max(book.longest, streak) },
  };
}

/** Play every scheduled game that has ended by `now`. Returns `s` itself when there is nothing to do. */
export function settle(GL: League, order: LeagueTeam[], s: LadderState, now: number): LadderState {
  const def = GL.def;
  const oldest = slotAfter(def, now - CATCH_UP_MS - LIVE_MS);
  if (s.next < oldest) s = { ...s, next: oldest };
  while (slotEnd(def, s.next) <= now) s = { ...apply(s, order.length, "scheduled", scheduledGame(GL, order, s, s.next)), next: s.next + 1 };
  return s;
}

/** The scheduled game on the floor at `now`, if one is (the state must be settled). */
export function liveGame(GL: League, order: LeagueTeam[], s: LadderState, now: number): Game | null {
  return slotTip(GL.def, s.next) <= now && now < slotEnd(GL.def, s.next) ? scheduledGame(GL, order, s, s.next).g : null;
}

export interface CallOption { label: string; idx: number; team: LeagueTeam; rank: number }
/** The teams above that can be called out now: none when the team is on the top rung. */
export function callOptions(order: LeagueTeam[], s: LadderState): CallOption[] {
  const out: CallOption[] = [];
  CALL_REACH.forEach(({ label, share }, i) => {
    const idx = Math.max(0, s.pos - Math.max(i + 1, Math.ceil(rankOf(s) * share)));
    if (idx < s.pos && !out.some((o) => o.idx === idx)) out.push({ label, idx, team: order[idx], rank: idx + 1 });
  });
  return out;
}
export const callsLeft = (s: LadderState, day: number) => CALLS_PER_DAY - (s.calls.day === day ? s.calls.used : 0);

/** Play a called game now, away to the pool team at `idx`. Null if the day's allowance is spent or the team is not above. */
export function callGame(GL: League, order: LeagueTeam[], s: LadderState, idx: number, seed: number, now: number, day: number): LadderState | null {
  if (callsLeft(s, day) <= 0 || idx < 0 || idx >= s.pos) return null;
  const g = exhibition(GL, order[idx].id, GUEST_ID, seed, { id: `c-${seed.toString(36)}`, tip: now - LIVE_MS, end: now });
  return { ...apply(s, order.length, "called", { g, idx, seed, home: false }), calls: { day, used: CALLS_PER_DAY - callsLeft(s, day) + 1 } };
}

/** A past game again, with the roster that played it. Null if that roster no longer resolves. */
export function replayGame(base: League, s: LadderState, e: LadderEntry): { GL: League; g: Game } | null {
  const GL = ladderLeague(base, s, e.roster);
  if (!GL || !GL.teamById.has(e.opp)) return null;
  return { GL, g: exhibition(GL, e.home ? GUEST_ID : e.opp, e.home ? e.opp : GUEST_ID, e.seed, { id: e.id, tip: e.t - LIVE_MS, end: e.t }) };
}
