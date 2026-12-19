// Where the ten players and the ball are drawn at any instant of a game's playback. This is illustration, not
// simulation: the engine records who shot, from what range, who passed and who rebounded, but not where anyone
// stood. Positions are made up by rule from the play log and seeded by the game and the play, so the same game
// always moves the same way, on every screen.
//
// sceneAt() is a pure function of the playback position. Nothing is carried from frame to frame, so seeking,
// pausing, a live game joined halfway and a highlights reel that cuts between plays all need no special case.
//
// Each play gets the stretch of playback between the play before it and its own landing:
//   transition  everyone runs to the end the offence attacks (skipped after an offensive rebound)
//   set         the offence stands in its formation, each defender between his man and the rim
//   action      the pass, the shooter stepping to his spot, the shot; the rebounder closes on the rim
// A period's first play gets only the stretch from the start of that period: once the last play of a quarter has
// landed nobody moves until the next quarter begins, so the players stop when the clock does.
// The action is timed in real milliseconds, so it looks the same whether the game is live, replayed or
// replayed fast; a play with too little time for that is one glide from where everyone was to where they end.

import type { Game } from "./league";
import { msAt, type Timeline } from "./pace";
import { HOOP, shotSpots } from "./shots";
import { OT_SECONDS, REGULATION_SECONDS, hashSeed, rng } from "./sim";
import type { Stint } from "./types";

/** Court units: 94 ft by 50 ft, ten to the foot. The away team attacks the left basket and the home team the right,
 *  so each side's baskets fall under its own name on the scoreboard (away is listed on the left). */
export const COURT_W = 940;
export const COURT_H = 500;
export interface Pt { x: number; y: number }

/** Where the five stand on offence, PG to C, in half-court units (lib/shots.ts: 500 wide, basket at the top). */
const FORMATION: [number, number][] = [[250, 348], [84, 262], [416, 262], [362, 104], [138, 104]];
/** Free throws: the shooter's four team-mates, then the five defenders, in the order they are placed. */
const FT_LINE: [number, number] = [250, 196];
const FT_OFFENCE: [number, number][] = [[352, 128], [148, 128], [392, 344], [108, 344]];
const FT_DEFENCE: [number, number][] = [[148, 84], [352, 84], [148, 172], [300, 312], [200, 312]];
/** How far out from the rim a defender stands, as a share of his man's distance; closer on a shot. */
const GUARD = 0.74;
const CONTEST = 0.87;
/** Real ms: the longest an action takes, the longest run up the floor, and below what a play is one glide. */
const ACTION_MS = 2400;
const TRANSITION_MS = 1800;
const RESET_MS = 700;
const GLIDE_UNDER_MS = 900;
/** How late each slot leaves on the break, as a share of the stagger: guards first, the centre last. */
const STAGGER = [0, 0.25, 0.3, 0.7, 1];

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ease = (v: number) => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const lerp = (a: Pt, b: Pt, f: number): Pt => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
const inside = (p: Pt): Pt => ({ x: Math.max(14, Math.min(COURT_W - 14, p.x)), y: Math.max(14, Math.min(COURT_H - 14, p.y)) });

/** A half-court point, for the team on `side` (0 = home, attacking right; 1 = away, attacking left), on the full court. */
export const toFull = (side: number, hx: number, hy: number): Pt => (side === 0 ? { x: COURT_W - hy, y: hx } : { x: hy, y: COURT_H - hx });
/** The rim the team on `side` shoots at. */
export const rimOf = (side: number): Pt => toFull(side, HOOP.x, HOOP.y);
/** A marker's index: the home five are 0-4, the away five 5-9, each PG to C. */
export const marker = (side: number, slot: number) => side * 5 + slot;

type Kind = "shot" | "ft" | "tov";
interface Beat {
  side: 0 | 1;
  seg: number;
  /** the game second the play lands at */
  t: number;
  kind: Kind;
  /** markers: who ends the play, who has the ball before it, who rebounds it, who takes it away */
  by: number;
  handler: number;
  /** who brings the ball up: the five's point man, or whoever already has it after an offensive rebound */
  carry: number;
  reb: number;
  steal: number;
  made: boolean;
  /** the same team still has the ball at the same end: an offensive rebound */
  sameEnd: boolean;
  set: Pt[];
  fin: Pt[];
}
export interface Choreo { beats: Beat[]; tip: Pt[] }

const cache = new WeakMap<Game, Choreo>();

/**
 * The slot of the man who brings the ball up for a five: its best playmaker among the guards, or among the wings
 * when it has no guard, and only among the big men when it has nothing else. A centre does not dribble it up.
 */
function pointMan(five: Stint[]): number {
  const pla = (s: Stint) => s.A.pla ?? 50;
  for (const group of [["PG", "SG"], ["SF"], ["PF", "C"]]) {
    const at = five.map((s, i) => ({ s, i })).filter(({ s }) => (s.pos ? group.includes(s.pos) : group[0] === "SF")).sort((a, b) => pla(b.s) - pla(a.s))[0];
    if (at) return at.i;
  }
  return 0;
}

/** `lineups`: rotation() of the home and the away roster, as components/floor.tsx already has them. */
export function choreo(g: Game, lineups: [Stint[][], Stint[][]]): Choreo {
  const hit = cache.get(g);
  if (hit) return hit;
  const spots = shotSpots(g);
  const plays = g.result.plays;
  const slotOf = (side: number, seg: number, id: string | undefined, fallback: number) => {
    const i = id ? lineups[side][seg].findIndex((s) => s.id === id) : -1;
    return i < 0 ? fallback : i;
  };
  const beats = plays.map((p, k): Beat => {
    const r = rng(hashSeed("choreo", g.id, k));
    const off = p.side, def = (1 - off) as 0 | 1;
    const rim = rimOf(off);
    const guard = (man: Pt, share: number) => inside({ x: rim.x + (man.x - rim.x) * share, y: rim.y + (man.y - rim.y) * share });
    const kind: Kind = p.kind === "ft" ? "ft" : p.kind === "tov" ? "tov" : "shot";
    const by = marker(off, p.slot);
    const set: Pt[] = new Array(10);
    for (let s = 0; s < 5; s++) {
      set[marker(off, s)] = inside(toFull(off, FORMATION[s][0] + (r() - 0.5) * 46, FORMATION[s][1] + (r() - 0.5) * 46));
      set[marker(def, s)] = guard(set[marker(off, s)], GUARD);
    }
    if (kind === "ft") {
      // everyone walks to the lane: the shooter on the line, the bigs nearest the rim
      set[by] = toFull(off, FT_LINE[0], FT_LINE[1]);
      [4, 3, 2, 1, 0].filter((s) => s !== p.slot).forEach((s, i) => { set[marker(off, s)] = toFull(off, FT_OFFENCE[i][0], FT_OFFENCE[i][1]); });
      [4, 3, 2, 1, 0].forEach((s, i) => { set[marker(def, s)] = toFull(off, FT_DEFENCE[i][0], FT_DEFENCE[i][1]); });
    }
    const fin = set.slice();
    const spot = spots[k];
    if (kind === "shot" && spot) {
      fin[by] = inside(toFull(off, spot.x, spot.y));
      fin[marker(def, p.slot)] = guard(fin[by], CONTEST);
    }
    let reb = -1;
    if (p.reb) {
      const side = p.oreb ? off : def;
      reb = marker(side, slotOf(side, p.seg, p.reb, 4));
      // a shooter who gets his own miss stays on his shot until it lands; the ball comes back out to him
      const at = inside(toFull(off, HOOP.x + (r() - 0.5) * 96, HOOP.y + 26 + r() * 44));
      if (reb !== by) fin[reb] = at;
    }
    let steal = -1;
    if (kind === "tov") {
      steal = marker(def, p.slot);
      fin[steal] = lerp(fin[steal], fin[by], 0.72);
    }
    const handler = kind === "shot" && p.ast ? marker(off, slotOf(off, p.seg, p.ast, p.slot)) : by;
    const prev = k > 0 ? plays[k - 1] : null;
    const sameEnd = !!prev && prev.side === off;
    const carry = sameEnd ? handler : marker(off, pointMan(lineups[off][p.seg]));
    return { side: off, seg: p.seg, t: p.t, kind, by, carry, handler, reb, steal, made: p.pts > 0, sameEnd, set, fin };
  });
  // the tip: both fives around the centre circle, each on the half it defends
  const tip: Pt[] = new Array(10);
  for (let s = 0; s < 5; s++) {
    const across = COURT_H / 2 + [0, -120, 120, 62, -62][s];
    const back = [150, 110, 110, 46, 14][s];
    tip[marker(0, s)] = { x: COURT_W / 2 - back, y: across };
    tip[marker(1, s)] = { x: COURT_W / 2 + back, y: COURT_H - across };
  }
  const out = { beats, tip };
  cache.set(g, out);
  return out;
}

/** Both fives standing in their formation at the end they attack: the court before a game and after it. */
export function standing(): Pt[] {
  const out: Pt[] = new Array(10);
  for (const side of [0, 1]) for (let s = 0; s < 5; s++) out[marker(side, s)] = toFull(side, FORMATION[s][0], FORMATION[s][1]);
  return out;
}

export interface Scene {
  /** the ten markers */
  pos: Pt[];
  /** the ball: `h` is its height off the floor, 0 to 1 */
  ball: { x: number; y: number; h: number; show: boolean };
  /** which of the eight rotation segments is on the floor */
  seg: number;
  /** the marker the play is with: whoever has the ball, then the shooter. -1 once the game is over. */
  focus: number;
  /** plays landed so far */
  n: number;
}

/** How many plays have landed `ms` into the playback. */
export function landed(tl: Timeline, ms: number): number {
  const at = tl.playMs;
  let lo = 0, hi = at.length; // at[lo - 1] <= ms < at[hi]
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (at[mid] <= ms) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Which period game second `t` is in (a play on the horn belongs to the period it ends), and when that period starts. */
const periodIndex = (t: number) => (t <= REGULATION_SECONDS ? Math.max(0, Math.ceil(t / 720) - 1) : 4 + Math.max(0, Math.ceil((t - REGULATION_SECONDS) / OT_SECONDS) - 1));
const periodStart = (t: number) => { const p = periodIndex(t); return p < 4 ? p * 720 : REGULATION_SECONDS + (p - 4) * OT_SECONDS; };

const held = (p: Pt, toward: Pt, u: number) => {
  const d = Math.hypot(toward.x - p.x, toward.y - p.y) || 1;
  return { x: p.x + ((toward.x - p.x) / d) * 11, y: p.y + ((toward.y - p.y) / d) * 11, h: 0.05 + 0.1 * Math.abs(Math.sin(u / 150)), show: true };
};
const flight = (a: Pt, b: Pt, f: number, peak: number) => ({ ...lerp(a, b, f), h: 0.08 + Math.sin(Math.PI * clamp01(f)) * peak, show: true });

/**
 * The court `ms` into the playback of `g`. `scale` is real ms per playback ms (the live game's length over the
 * timeline's, or the inverse of a replay's rate): it decides how much of a play there is time to act out.
 */
export function sceneAt(ch: Choreo, tl: Timeline, ms: number, scale: number): Scene {
  const { beats } = ch;
  const n = landed(tl, ms);
  if (!beats.length) return { pos: ch.tip, ball: { x: COURT_W / 2, y: COURT_H / 2, h: 0, show: true }, seg: 0, focus: -1, n: 0 };
  if (n >= beats.length) {
    const last = beats[beats.length - 1];
    const rim = rimOf(last.side);
    return { pos: last.fin, ball: { x: rim.x, y: rim.y, h: 0, show: false }, seg: last.seg, focus: -1, n };
  }
  const b = beats[n], prev = n > 0 ? beats[n - 1] : null;
  // The first play of a period does not start until the period does. Between the last play of the one before
  // and the horn, and for as long as the clock then stands at 0:00, nobody moves: the game stops with the clock.
  const fresh = !!prev && periodIndex(prev.t) < periodIndex(b.t);
  const landedAt = n > 0 ? tl.playMs[n - 1] : 0;
  const from = fresh ? Math.min(tl.playMs[n], Math.max(landedAt, msAt(tl, periodStart(b.t) + 0.01))) : landedAt;
  if (prev && fresh && ms < from) {
    const rim = rimOf(prev.side);
    return { pos: prev.fin, ball: { x: rim.x, y: rim.y, h: 0, show: false }, seg: prev.seg, focus: -1, n };
  }
  const D = Math.max(1, (tl.playMs[n] - from) * scale);
  const u = Math.max(0, Math.min(D, (ms - from) * scale));
  const start = prev ? prev.fin : ch.tip;
  const glide = D < GLIDE_UNDER_MS;
  const A = glide ? D * 0.62 : Math.min(ACTION_MS, D * 0.5);
  const aS = D - A;
  const T = glide ? aS : Math.min(aS, b.sameEnd ? RESET_MS : TRANSITION_MS);
  const a = u < aS ? 0 : (u - aS) / A;

  const pos: Pt[] = new Array(10);
  for (let i = 0; i < 10; i++) {
    if (u < T) {
      const late = glide ? 0 : STAGGER[i % 5] * T * 0.25;
      pos[i] = lerp(start[i], b.set[i], ease((u - late) / (T * 0.75)));
    } else if (u < aS) pos[i] = b.set[i];
    else {
      const f = i === b.reb ? ease((a - 0.6) / 0.4) : i === b.steal ? ease((a - 0.4) / 0.6) : i === b.by ? ease((a - 0.06) / 0.5) : ease(a / 0.6);
      pos[i] = lerp(b.set[i], b.fin[i], f);
    }
  }

  const rim = rimOf(b.side);
  let ball: Scene["ball"];
  let focus = b.carry;
  if (u < aS) {
    // bringing it up: finish the play before, then get the ball to the man who carries it, and from him, late, to
    // whoever starts this play
    const reach = Math.max(1, T * 0.8);
    const handler = held(pos[b.carry], rim, u);
    const passAt = Math.max(reach, aS - Math.min(450, aS * 0.3));
    if (u >= reach) {
      const handed = b.carry !== b.handler && u >= passAt;
      ball = handed ? flight(pos[b.carry], held(pos[b.handler], rim, u), ease((u - passAt) / Math.max(1, aS - passAt)), 0.14) : handler;
      if (handed) focus = b.handler;
    }
    else if (!prev) ball = flight({ x: COURT_W / 2, y: COURT_H / 2 }, handler, ease(u / reach), 0.5);
    else if (fresh) ball = flight({ x: COURT_W / 2, y: 6 }, handler, ease(u / reach), 0.14); // a new period: inbounded from the side
    else if (prev.kind === "tov") ball = flight(pos[prev.steal], handler, ease(u / reach), 0.1);
    else {
      const was = rimOf(prev.side);
      const tail = Math.min(320, reach * 0.35);
      if (prev.reb >= 0) {
        ball = u < tail ? flight(was, pos[prev.reb], ease(u / tail), 0.3) : flight(pos[prev.reb], handler, ease((u - tail) / (reach - tail)), prev.reb === b.handler ? 0 : 0.18);
        if (u < tail) focus = prev.reb;
      } else if (u < tail) ball = { x: was.x, y: was.y, h: 0.3 * (1 - u / tail), show: u < tail * 0.7 }; // through the net
      else ball = flight(toFull(prev.side, HOOP.x + 60, 6), handler, ease((u - tail) / (reach - tail)), 0.14); // inbounded from the baseline
    }
  } else if (b.kind === "tov") {
    ball = a < 0.5 ? held(pos[b.by], rim, u) : flight(pos[b.by], pos[b.steal], ease((a - 0.5) / 0.5), 0.12);
    focus = a < 0.75 ? b.by : b.steal;
  } else if (b.kind === "ft") {
    // two free throws: up, back to the shooter, up again
    const shooter = held(pos[b.by], rim, u);
    ball = a < 0.14 ? shooter : a < 0.48 ? flight(pos[b.by], rim, (a - 0.14) / 0.34, 0.85) : a < 0.66 ? shooter : flight(pos[b.by], rim, (a - 0.66) / 0.34, 0.85);
    focus = b.by;
  } else {
    const passed = b.handler !== b.by;
    if (passed && a < 0.12) ball = held(pos[b.handler], rim, u);
    else if (passed && a < 0.42) ball = flight(pos[b.handler], pos[b.by], ease((a - 0.12) / 0.3), 0.16);
    else if (a < 0.62) ball = held(pos[b.by], rim, u);
    else ball = flight(pos[b.by], rim, (a - 0.62) / 0.38, 1);
    focus = !passed || a >= 0.3 ? b.by : b.handler;
  }
  return { pos, ball, seg: b.seg, focus, n };
}
