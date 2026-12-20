// The running call of a game (components/stage.tsx): the plays as lines of commentary, newest first, each with
// the man in the play, and a second line when there is something to say: a run, a lead change, a player heating
// up, a quarter ending, or a scorer passing a round number, set against what he really averaged that season.
// And the box score as it stands part-way through a game (components/livebox.tsx).
//
// Both are pure functions of the play log and of how many plays have landed, so a live game reads the same for
// everyone, and nothing looks ahead: a line is written from what has happened up to it.

import { featured } from "./feature";
import { gameSeconds, nickname, type Game, type League } from "./league";
import type { Timeline } from "./pace";
import { lineupsOf, type Change } from "./sim";
import { clockText, lastName, playLine } from "./story";
import { seasonLabel } from "./types";

export interface CallLine {
  /** index into result.plays */
  k: number;
  side: 0 | 1;
  pid: string;
  name: string;
  clock: string;
  /** away–home, the order of the score bug */
  score: string;
  text: string;
  /** the score after a basket: "Pistons by 13." */
  state: string;
  key: "lead" | "tie" | null;
  /** the commentator's second line, or "" */
  say: string;
  big: boolean;
  /** makes in a row with this basket, when that is enough to be heating up; otherwise 0 */
  hot: number;
}

const MILESTONES = [20, 30, 40, 50, 60];
/** In a cut replay plays land several a second: the call keeps the ones a card would have had, this far apart. */
const CUT_GAP_MS = 1100;

const cache = new WeakMap<Game, { key: string; lines: CallLine[] }>();

/**
 * The latest `max` lines once `n` plays have landed, newest first. `every` is a game at watching pace (live, or
 * a replay slowed to it), where every play gets a line; otherwise only the featured plays and the moments do.
 */
export function callLines(L: League, g: Game, tl: Timeline, n: number, every: boolean, max = 7): CallLine[] {
  const key = `${n}:${every}:${max}`;
  const hit = cache.get(g);
  if (hit?.key === key) return hit.lines;
  const plays = g.result.plays;
  const total = gameSeconds(g);
  const moment = new Map(tl.moments.map((m) => [m.play, m]));
  const keep = every ? null : new Set(featured(L, g, tl, CUT_GAP_MS));
  const pts = new Map<string, number>();
  const streak = new Map<string, number>();
  const out: CallLine[] = [];
  for (let k = 0; k < n && k < plays.length; k++) {
    const p = plays[k];
    const who = `${p.side}:${p.by}`;
    const before = pts.get(who) ?? 0;
    pts.set(who, before + p.pts);
    if (p.kind === "two" || p.kind === "three") streak.set(who, (streak.get(who) ?? 0) + 1);
    else if (p.kind === "miss2" || p.kind === "miss3") streak.delete(who);
    const m = moment.get(k);
    if (keep && !keep.has(k) && !m) continue;
    const s = L.U.stintById.get(p.by);
    if (!s) continue;
    const line = playLine(L, g, p, k > 0 ? plays[k - 1].home - plays[k - 1].away : 0);
    // early on the lead changes with every basket: it is only worth marking once the game has taken shape
    const key = p.t > 1440 ? line.key : null;
    const round = MILESTONES.find((x) => before < x && before + p.pts >= x);
    const says: string[] = [];
    // the first play of a stint carries who came on for it
    if (every && k > 0 && p.seg !== plays[k - 1].seg) { const subs = subsLine(L, g, p.seg); if (subs) says.push(subs); }
    if (m) says.push(`${m.title}. ${m.sub}.`);
    if (round) says.push(`That is ${before + p.pts} for ${lastName(s.player.name)}.${s.ppg != null ? ` He averaged ${s.ppg.toFixed(1)} in ${seasonLabel(s.season)}.` : ""}`);
    out.push({
      k, side: p.side, pid: s.pid, name: s.player.name,
      clock: clockText(Math.min(p.t, total - 0.001), total),
      score: `${p.away}–${p.home}`,
      text: line.text, state: line.state, key,
      say: says.join(" "),
      big: p.pts > 0 && (!!m || !!round || key != null),
      hot: (p.kind === "two" || p.kind === "three") && (streak.get(who) ?? 0) >= HOT_FROM ? streak.get(who)! : 0,
    });
    if (out.length > max) out.shift();
  }
  const lines = out.reverse();
  cache.set(g, { key, lines });
  return lines;
}

// ---------------------------------------------------------------- substitutions
const WHY: Record<Change["why"], string> = { fouls: "", rest: "", rout: "with the game out of reach", close: "to close it out" };
/** The changes made for stint `seg`, in a sentence a team: "Kukoč in for Longley, who has 3 fouls." */
function subsLine(L: League, g: Game, seg: number): string {
  const name = (id: string) => lastName(L.U.stintById.get(id)?.player.name ?? "");
  const out: string[] = [];
  for (const side of [0, 1] as const) {
    const cs = g.result.changes.filter((c) => c.seg === seg && c.side === side);
    if (!cs.length) continue;
    const team = nickname(L, side === 0 ? g.home : g.away);
    if (cs.length >= 4) { out.push(cs[0].why === "rout" ? `The ${team} empty their bench.` : cs[0].why === "close" ? `The ${team} starters are back to close it out.` : `A new five for the ${team}.`); continue; }
    const parts = cs.slice(0, 3).map((c) => `${name(c.in)} for ${name(c.out)}${c.why === "fouls" ? `, who has ${c.fouls} fouls` : ""}`);
    const why = cs.every((c) => c.why === cs[0].why) ? WHY[cs[0].why] : "";
    out.push(`${team}: ${parts.join("; ")}${why ? ` ${why}` : ""}.`);
  }
  return out.join(" ");
}

// ---------------------------------------------------------------- who is hot
/** Makes in a row before a player counts as heating up (the first of lib/moments.ts HOT_AT). */
export const HOT_FROM = 3;
const hotCache = new WeakMap<Game, { n: number; hot: Map<string, number> }>();

/**
 * The players on a run of makes once `n` plays have landed, keyed `${side}:${stint id}`, with how many in a row.
 * A miss ends it; free throws and turnovers neither add to it nor end it.
 */
export function hotNow(g: Game, n: number): Map<string, number> {
  const hit = hotCache.get(g);
  if (hit?.n === n) return hit.hot;
  const streak = new Map<string, number>();
  const plays = g.result.plays;
  for (let k = 0; k < n && k < plays.length; k++) {
    const p = plays[k], key = `${p.side}:${p.by}`;
    if (p.kind === "two" || p.kind === "three") streak.set(key, (streak.get(key) ?? 0) + 1);
    else if (p.kind === "miss2" || p.kind === "miss3") streak.delete(key);
  }
  const hot = new Map([...streak].filter(([, v]) => v >= HOT_FROM));
  hotCache.set(g, { n, hot });
  return hot;
}

// ---------------------------------------------------------------- the box score so far
export interface LiveLine {
  id: string;
  pts: number; fgm: number; fga: number; tpm: number; tpa: number; ftm: number; fta: number;
  reb: number; ast: number; tov: number; pm: number;
  /** on the floor now */
  on: boolean;
  starter: boolean;
}
export interface LiveTeam { id: string; name: string; pts: number; lines: LiveLine[] }
export interface LiveBox { home: LiveTeam; away: LiveTeam; /** who scored last, as `${side}:${stint id}` */ last: string | null }

const boxCache = new WeakMap<Game, { n: number; box: LiveBox }>();

/** Both teams' lines once `n` plays have landed. Only players who have been on the floor are listed. */
export function liveBox(L: League, g: Game, n: number): LiveBox {
  const hit = boxCache.get(g);
  if (hit?.n === n) return hit.box;
  const plays = g.result.plays;
  const ids = [g.home, g.away];
  const rosters = ids.map((id) => L.rosters.get(id) ?? []);
  const fives = lineupsOf(g.result, rosters[0], rosters[1]);
  const seg = plays.length ? plays[Math.min(n, plays.length - 1)].seg : 0;
  const blank = (id: string, side: number): LiveLine => ({
    id, pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, reb: 0, ast: 0, tov: 0, pm: 0,
    on: fives[side][seg]?.some((s) => s.id === id) ?? false,
    starter: rosters[side].slice(0, 5).some((s) => s.id === id),
  });
  const lines = [new Map<string, LiveLine>(), new Map<string, LiveLine>()];
  const get = (side: number, id: string) => {
    let l = lines[side].get(id);
    if (!l) lines[side].set(id, (l = blank(id, side)));
    return l;
  };
  // everyone who has been in a five so far has a line, scored or not
  for (const side of [0, 1]) for (let q = 0; q <= seg; q++) for (const s of fives[side][q] ?? []) get(side, s.id);
  let last: string | null = null;
  for (let k = 0; k < n && k < plays.length; k++) {
    const p = plays[k];
    const l = get(p.side, p.by);
    l.pts += p.pts;
    if (p.kind === "two" || p.kind === "three") { l.fgm++; l.fga++; }
    if (p.kind === "miss2" || p.kind === "miss3") l.fga++;
    if (p.kind === "three") { l.tpm++; l.tpa++; }
    if (p.kind === "miss3") l.tpa++;
    if (p.kind === "ft") { l.fta += 2; l.ftm += p.pts; }
    if (p.kind === "tov") l.tov++;
    if (p.ast) get(p.side, p.ast).ast++;
    if (p.reb) get(p.oreb ? p.side : 1 - p.side, p.reb).reb++;
    if (p.pts > 0) {
      last = `${p.side}:${p.by}`;
      for (const side of [0, 1]) for (const s of fives[side][p.seg] ?? []) get(side, s.id).pm += side === p.side ? p.pts : -p.pts;
    }
  }
  const team = (side: number): LiveTeam => {
    const order = new Map(rosters[side].map((s, i) => [s.id, i]));
    const ls = [...lines[side].values()].sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99));
    return { id: ids[side], name: nickname(L, ids[side]), pts: ls.reduce((t, l) => t + l.pts, 0), lines: ls };
  };
  const box = { home: team(0), away: team(1), last };
  boxCache.set(g, { n, box });
  return box;
}
