// How a game is paced when it plays back: fast through the routine, slow when it matters, and a held beat
// before a shot that could decide it. The map is a pure function of the game, so a live game slows down at
// the same moments for everyone watching.

import { gameSeconds, type Game } from "./league";
import type { League } from "./league";
import { REGULATION_SECONDS, type Play } from "./sim";
import { moments, type Moment } from "./moments";
import { story } from "./story";

/** Playback time for one game second at normal speed. A routine game runs about a minute. */
const MS_PER_SECOND = 60_000 / REGULATION_SECONDS;
const MIN_MS = 40_000;
const MAX_MS = 150_000;
/** The beat held before a shot that could tie or win a close game late, in ms. */
const HOLD_MS = 1400;
/** A short pause after a lead change or a tie, in ms. */
const BEAT_MS = 320;
/** The pause on a moment (lib/moments.ts), and how long its banner stays up, in ms. */
const MOMENT_MS = 900;
const BANNER_MS = 1900;

/** A moment placed in playback time: its banner shows from `ms` until `until`. */
export interface Placed extends Moment { ms: number; until: number }

export interface Timeline {
  /** how long the whole playback takes, ms */
  total: number;
  /** [playback ms, game second], ascending in both: playback time is interpolated between them */
  points: [number, number][];
  /** playback ms at which each play in result.plays lands */
  playMs: number[];
  /** stretches where the clock is frozen on a shot in the air: the index into result.plays */
  holds: { from: number; to: number; play: number }[];
  moments: Placed[];
}

const leftInPeriod = (t: number) => (t <= REGULATION_SECONDS ? 720 - ((t - 0.001) % 720) : 300 - ((t - REGULATION_SECONDS - 0.001) % 300));
const isShot = (p: Play) => p.kind === "two" || p.kind === "three" || p.kind === "miss2" || p.kind === "miss3";

const cache = new WeakMap<Game, Timeline>();

export function timeline(L: League, g: Game): Timeline {
  const hit = cache.get(g);
  if (hit) return hit;
  const plays = g.result.plays;
  const total = gameSeconds(g);
  const st = story(L, g);
  const dramatic = st.kind === "run" || st.kind === "comeback" || st.kind === "late";
  /** how much slower than normal the stretch ending at game second `t` plays, with the margin as it stood */
  const rate = (t: number, margin: number) => {
    const m = Math.abs(margin);
    const closing = t > REGULATION_SECONDS - 720; // fourth quarter and overtime
    if (closing && leftInPeriod(t) <= 120 && m <= 6) return 5;
    if (closing && leftInPeriod(t) <= 300 && m <= 8) return 2.5;
    if (dramatic && t >= st.span[0] && t <= st.span[1]) return 1.8;
    if (t >= 1440 && m >= 20) return 0.45;
    if (t >= 1440 && m >= 14) return 0.7;
    if (t < 720) return 0.8;
    return 1;
  };
  const points: [number, number][] = [[0, 0]];
  const holds: Timeline["holds"] = [];
  const playMs: number[] = [];
  const placed: Placed[] = [];
  const byPlay = new Map<number, Moment[]>();
  for (const m of moments(L, g)) byPlay.set(m.play, [...(byPlay.get(m.play) ?? []), m]);
  let ms = 0, prevT = 0, margin = 0;
  plays.forEach((p, k) => {
    ms += Math.max(0, p.t - prevT) * rate(p.t, margin) * MS_PER_SECOND;
    // the shot is up: freeze just before it lands
    if (isShot(p) && p.t > REGULATION_SECONDS - 720 && leftInPeriod(p.t) <= 60 && Math.abs(margin) <= 3) {
      points.push([ms, p.t - 0.5]);
      holds.push({ from: ms, to: ms + HOLD_MS, play: k });
      ms += HOLD_MS;
      points.push([ms, p.t - 0.5]);
    }
    points.push([ms, p.t]);
    playMs.push(ms);
    const after = p.home - p.away;
    if (p.pts > 0 && (after === 0 || Math.sign(after) !== Math.sign(margin))) {
      ms += BEAT_MS; // let a lead change or a tie register
      points.push([ms, p.t]);
    }
    // a moment: the banner goes up as the play lands, and the clock waits a beat under it
    for (const m of byPlay.get(k) ?? []) {
      placed.push({ ...m, ms, until: ms + BANNER_MS });
      ms += MOMENT_MS;
      points.push([ms, p.t]);
    }
    margin = after;
    prevT = p.t;
  });
  ms += Math.max(0, total - prevT) * MS_PER_SECOND + 600;
  points.push([ms, total]);
  // keep every game inside a watchable length
  const scale = ms < MIN_MS ? MIN_MS / ms : ms > MAX_MS ? MAX_MS / ms : 1;
  const out: Timeline = {
    total: ms * scale,
    points: points.map(([a, b]) => [a * scale, b]),
    playMs: playMs.map((m) => m * scale),
    holds: holds.map((h) => ({ from: h.from * scale, to: h.to * scale, play: h.play })),
    moments: placed.map((m) => ({ ...m, ms: m.ms * scale, until: m.until * scale })),
  };
  cache.set(g, out);
  return out;
}

/** Where the game is `ms` into its playback: the game second, and the play being held on, if any. */
export function at(tl: Timeline, ms: number): { t: number; hold: number | null } {
  const pts = tl.points;
  if (ms <= 0) return { t: 0, hold: null };
  if (ms >= tl.total) return { t: pts[pts.length - 1][1], hold: null };
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid][0] <= ms) lo = mid;
    else hi = mid;
  }
  const [m0, t0] = pts[lo], [m1, t1] = pts[hi];
  const t = m1 === m0 ? t1 : t0 + ((ms - m0) / (m1 - m0)) * (t1 - t0);
  const hold = tl.holds.find((h) => ms >= h.from && ms < h.to);
  return { t, hold: hold ? hold.play : null };
}

/** The moment whose banner is up `ms` into the playback, if one is: the latest to have started. */
export function momentAt(tl: Timeline, ms: number): Placed | null {
  let out: Placed | null = null;
  for (const m of tl.moments) {
    if (m.ms > ms) break;
    if (ms < m.until) out = m;
  }
  return out;
}

/** The playback position at which game second `t` is first reached: the inverse of at(), for seeking. */
export function msAt(tl: Timeline, t: number): number {
  const pts = tl.points;
  if (t <= 0) return 0;
  if (t >= pts[pts.length - 1][1]) return tl.total;
  let lo = 0, hi = pts.length - 1; // pts[lo].t < t <= pts[hi].t
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid][1] < t) lo = mid;
    else hi = mid;
  }
  const [m0, t0] = pts[lo], [m1, t1] = pts[hi];
  return t1 === t0 ? m1 : m0 + ((t - t0) / (t1 - t0)) * (m1 - m0);
}

/** Playback position of a live game at `now`: the same for everyone watching. */
export const liveMs = (tl: Timeline, g: Game, now: number) => Math.max(0, Math.min(1, (now - g.tip) / (g.end - g.tip))) * tl.total;
/** Game second a live game has reached at `now`, on the paced clock. */
export const liveSecond = (L: League, g: Game, now: number) => {
  const tl = timeline(L, g);
  return at(tl, liveMs(tl, g, now)).t;
};
