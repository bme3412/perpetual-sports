// Where each shot is drawn on the court. This is illustration, not simulation: the engine records who shot,
// from which slot of the five and whether it was a two or a three, but not where anyone stood. A spot is
// placed from the shooter's slot and the kind of shot, seeded by the game and the play, so the same game
// always draws the same chart.

import type { Game } from "./league";
import { hashSeed, rng } from "./sim";

/** Court units, as components/Court.tsx draws it: 500 wide, basket at the top. */
export const HOOP = { x: 250, y: 52 };
export const ARC_R = 237.5;
/** how much of the half court the replay shows, top to bottom */
export const COURT_DEPTH = 400;

export interface Spot { x: number; y: number; made: boolean; three: boolean; side: 0 | 1 }

/** Where each slot (PG, SG, SF, PF, C) tends to shoot from: degrees off the line from the rim to half court, right positive. */
const SLOT_ANGLE = [0, -48, 48, 76, -76];
const rad = (d: number) => (d * Math.PI) / 180;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const cache = new WeakMap<Game, (Spot | null)[]>();

/** One entry per play: a spot for every shot from the field, null for free throws and turnovers. */
export function shotSpots(g: Game): (Spot | null)[] {
  const hit = cache.get(g);
  if (hit) return hit;
  const out = g.result.plays.map((p, k): Spot | null => {
    if (p.kind === "ft" || p.kind === "tov") return null;
    const r = rng(hashSeed("shot", g.id, k));
    const three = p.kind === "three" || p.kind === "miss3";
    const made = p.pts > 0;
    const base = SLOT_ANGLE[p.slot] ?? 0;
    let x: number, y: number;
    if (three) {
      const a = clamp(base + (r() - 0.5) * 40, -88, 88);
      if (Math.abs(a) > 66) {
        // the corner: outside the straight part of the line
        x = a < 0 ? 8 + r() * 16 : 492 - r() * 16;
        y = 18 + r() * 115;
      } else {
        const d = ARC_R + 9 + r() * 34;
        x = HOOP.x + d * Math.sin(rad(a));
        y = HOOP.y + d * Math.cos(rad(a));
      }
    } else {
      const big = p.slot >= 3;
      const a = clamp((big ? base * 0.6 : base) + (r() - 0.5) * (big ? 100 : 70), -86, 86);
      const d = big ? 8 + r() ** 1.6 * 150 : 18 + r() ** 0.8 * 200;
      x = clamp(HOOP.x + d * Math.sin(rad(a)), 40, 460);
      y = HOOP.y + d * Math.cos(rad(a));
    }
    return { x: clamp(x, 8, 492), y: clamp(y, 14, COURT_DEPTH - 8), made, three, side: p.side };
  });
  cache.set(g, out);
  return out;
}
