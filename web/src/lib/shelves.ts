// Shelves: the challenge library turned into something to browse. Every challenge already defines a pool of
// player-seasons (its candidate rules) and what to rank them by (its objective), so a shelf is that pool's best
// season per player, in order, each with one line saying why it is there (lib/cardStory.ts).

import { CHALLENGES, type Category, type Challenge } from "./challenges";
import { cardStory } from "./cardStory";
import { OBJECTIVES, scoreStint } from "./optimizer";
import { eligible } from "./rules";
import type { Stint, Universe } from "./types";

export interface ShelfCard {
  s: Stint;
  /** the shelf objective's score for this season: what the shelf is ordered by */
  score: number;
  line: string;
}

export interface Shelf {
  challenge: Challenge;
  cards: ShelfCard[];
  /** eligible player-seasons and players behind the shelf */
  seasons: number;
  players: number;
}

export const SHELF_SIZE = 14;

/** A challenge makes a shelf when its pool or its ranking is its own: one with neither would repeat "best overall". */
export const SHELF_CHALLENGES = CHALLENGES.filter(
  (c) => c.status === "ready" && (c.rules.candidate.length > 0 || c.objective !== "overall"),
);

export const FEATURED = "Featured";
export type ShelfGroup = typeof FEATURED | Category;

export const shelfChallenges = (group: ShelfGroup) =>
  SHELF_CHALLENGES.filter((c) => (group === FEATURED ? c.featured : c.category === group));

export function buildShelf(c: Challenge, U: Universe, n = SHELF_SIZE): Shelf {
  const obj = OBJECTIVES[c.objective];
  const best = new Map<string, { s: Stint; score: number }>(); // one card per player: his best eligible season
  let seasons = 0;
  for (const s of U.stints) {
    if (!eligible(s, c.rules.candidate, U)) continue;
    seasons++;
    const score = scoreStint(s, obj, c.rules, U);
    const b = best.get(s.pid);
    if (!b || score > b.score) best.set(s.pid, { s, score });
  }
  const cards = [...best.values()]
    .sort((a, b) => b.score - a.score || a.s.id.localeCompare(b.s.id))
    .slice(0, n)
    .map(({ s, score }) => ({ s, score, line: cardStory(s, c, U) }));
  return { challenge: c, cards, seasons, players: best.size };
}
