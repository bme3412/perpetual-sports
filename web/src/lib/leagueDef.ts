// The All-Time League's teams: every current franchise fields its all-time roster (one season per player,
// historical greatness, the same recipe as the Franchise Royalty challenges). Built at export time by
// scripts/export-league.ts into public/data/league.json, because generating 30 rosters in the browser is slow.

import { generate } from "./optimizer";
import { RULE_SETS } from "./matchup";
import type { Universe } from "./types";

export const LEAGUE_VERSION = 1;
export const LEAGUE_ROSTER_SIZE = 12;
/** Season 1, game day 0 tips off at this instant (UTC). */
export const LEAGUE_EPOCH = "2026-12-01T00:00:00Z"; // a week before launch, so the league opens mid-season
export const GAME_DAYS_PER_DAY = 4;

export interface LeagueTeam {
  id: string; // franchise id
  name: string;
  conf: "East" | "West";
  div: string;
  c1: string;
  c2: string;
  /** the RULE_SETS era home games are played under: the era of the starters' median season */
  homeEra: string;
  roster: string[]; // stint ids: starters PG..C, then bench in rotation order
}

export interface LeagueDef {
  version: number;
  dataVersion: string;
  epoch: string;
  gameDaysPerDay: number;
  teams: LeagueTeam[];
}

export function eraForSeason(season: number): string {
  // season = end year (1979-80 -> 1980), matching the rule sets' labelled spans
  if (season < 1980) return "pre3";
  if (season < 1995) return "handcheck";
  if (season < 2005) return "iso";
  return "freedom";
}

export function buildLeagueDef(U: Universe, dataVersion: string): LeagueDef {
  const teams: LeagueTeam[] = [...U.franchises]
    .filter((f) => f.conf === "East" || f.conf === "West")
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((f) => {
      const res = generate(
        { rules: { candidate: [{ kind: "franchise", ids: [f.id] }], roster: [{ kind: "uniquePlayer" }], prefer: [] }, objective: "greatness", size: LEAGUE_ROSTER_SIZE },
        U,
      );
      const seasons = res.roster.slice(0, 5).map((s) => s.season).sort((a, b) => a - b);
      const homeEra = eraForSeason(seasons[Math.floor(seasons.length / 2)] ?? 2020);
      if (!RULE_SETS.some((r) => r.id === homeEra)) throw new Error(`unknown era ${homeEra}`);
      return {
        id: f.id, name: f.name, conf: f.conf as "East" | "West", div: f.div ?? "", c1: f.c1, c2: f.c2, homeEra,
        roster: res.roster.map((s) => s.id),
      };
    });
  if (teams.length !== 30) throw new Error(`expected 30 active franchises, found ${teams.length}`);
  return { version: LEAGUE_VERSION, dataVersion, epoch: LEAGUE_EPOCH, gameDaysPerDay: GAME_DAYS_PER_DAY, teams };
}

/** Short fingerprint of the universe file, so the league notices when the data underneath it changes. */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
