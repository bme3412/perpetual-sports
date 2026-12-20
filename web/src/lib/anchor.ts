// Anchoring real season teams to how good they really were.
//
// The simulation builds a team from its players' ratings alone, so it cannot know that the 1995-96 Bulls won 72
// games: to it they are five good players. For the 400 real single-season teams there is a record to hold it to.
// Each gets an `edge`, a small FG% adjustment (half on its own shots, half off its opponents'), fitted so that
// the team's average simulated margin against the other season teams equals its real net rating, relative to
// the average of those teams. Net rating is points per 100 possessions and is used as points per game.
//
// The edge is the part of a real team's results its players' individual ratings do not explain: fit, coaching,
// depth, health. Teams that never played together (all-time, decade, college, themed, Lab rosters) have none.
// Calculated, by simulation, at export time (scripts/export-league.ts); deterministic.

import type { LeagueDef, LeagueTeam } from "./leagueDef";
import { RULE_SETS } from "./matchup";
import { hashSeed, rng, simulateGame } from "./sim";
import type { Stint, Universe } from "./types";

/** points of margin a point of roster rating is worth, among teams with no anchor (measured on the pool) */
const POINTS_PER_RATING = 0.83;
const ROUNDS = 4;
const GAMES = 500; // per team per round: the margin's standard error is about 0.6 points
const MAX_EDGE = 0.06;

/** Games simulated to fit `teams` anchors: one measurement before the first step and one after each round. */
export const anchorGames = (teams: number) => teams * GAMES * (ROUNDS + 1);

export interface AnchorReport { anchored: number; unmatched: string[]; rmsBefore: number; rmsAfter: number; slope: number }

/** `real`: team id ("S:1996:CHI") -> real net rating. Sets `edge` on every season team it covers, in place. */
export function anchorSeasonTeams(def: LeagueDef, U: Universe, real: Map<string, number>): AnchorReport {
  const season = def.teams.filter((t) => t.kind === "season");
  const teams = season.filter((t) => real.has(t.id));
  const rosters = new Map(teams.map((t) => [t.id, t.roster.map((id) => U.stintById.get(id)).filter((s): s is Stint => !!s)]));
  const rules = new Map(RULE_SETS.map((r) => [r.id, r]));
  const meanReal = teams.reduce((t, x) => t + real.get(x.id)!, 0) / teams.length;
  const target = new Map(teams.map((t) => [t.id, real.get(t.id)! - meanReal]));
  const edge = new Map(teams.map((t) => [t.id, 0]));

  /** every team's average margin against random others, home and away alternately, under the current edges */
  const measure = (round: number) => {
    const out = new Map<string, number>();
    for (const t of teams) {
      const r = rng(hashSeed("anchor", round, t.id));
      let sum = 0;
      for (let g = 0; g < GAMES; g++) {
        let opp: LeagueTeam;
        do opp = teams[Math.floor(r() * teams.length)]; while (opp.id === t.id);
        const atHome = g % 2 === 0;
        const [h, a] = atHome ? [t, opp] : [opp, t];
        const res = simulateGame(rosters.get(h.id)!, rosters.get(a.id)!, rules.get(h.homeEra)!, hashSeed("anchor", round, t.id, g), [edge.get(h.id)!, edge.get(a.id)!]);
        sum += (res.scoreA - res.scoreB) * (atHome ? 1 : -1);
      }
      out.set(t.id, sum / GAMES);
    }
    return out;
  };
  const rms = (m: Map<string, number>) => Math.sqrt(teams.reduce((t, x) => t + (m.get(x.id)! - target.get(x.id)!) ** 2, 0) / teams.length);

  let slope = 190; // points of margin per unit of edge; re-estimated from the first step
  let before = 0;
  let prev = measure(0);
  before = rms(prev);
  for (let round = 1; round <= ROUNDS; round++) {
    const step = new Map(teams.map((t) => [t.id, (target.get(t.id)! - prev.get(t.id)!) / slope]));
    for (const t of teams) edge.set(t.id, Math.max(-MAX_EDGE, Math.min(MAX_EDGE, edge.get(t.id)! + step.get(t.id)!)));
    const now = measure(round);
    if (round === 1) {
      // how much margin the step really bought: regress the change in margin on the step taken
      let num = 0, den = 0;
      for (const t of teams) {
        num += step.get(t.id)! * (now.get(t.id)! - prev.get(t.id)!);
        den += step.get(t.id)! ** 2;
      }
      if (den > 0 && num / den > 60) slope = num / den;
    }
    prev = now;
  }
  // The rating seeds the cup and orders the Ladder, so it must agree with the anchor: a season team's rating is
  // the season teams' average roster rating, moved by its real net rating at the usual points per rating point.
  const meanRating = teams.reduce((t, x) => t + x.rating, 0) / teams.length;
  for (const t of teams) {
    t.edge = Math.round(edge.get(t.id)! * 1e4) / 1e4;
    t.rating = Math.round((meanRating + target.get(t.id)! / POINTS_PER_RATING) * 100) / 100;
  }
  return { anchored: teams.length, unmatched: season.filter((t) => !real.has(t.id)).map((t) => t.id), rmsBefore: before, rmsAfter: rms(prev), slope };
}
