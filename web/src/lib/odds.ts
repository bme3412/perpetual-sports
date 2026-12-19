// Every team's chance in a cup: of winning it, and of getting as far as each round.
//
// A cup is a fixed bracket, so the chances can be worked out exactly, round by round: a team reaches the next
// round by reaching this one and beating whoever comes out of the other half of its match, each possible opponent
// weighted by its own chance of being there. Ties already decided at `now` are taken as they went.
//
// What it rests on is the chance one team beats another in a tie, which is one game on the higher seed's court.
// That is not simulated pairing by pairing
// (a field has thousands of possible pairings): it is read off the two teams' measured strengths (lib/power.ts).
// A single game's margin strays about 12 points from what the strengths say, and the host is worth about 2;
// those two numbers reproduce how often the stronger team has won cup games at every size of gap. An estimate
// from an unvalidated model, like every forecast here.

import { ROUNDS, entrants, teamPower, type League, type Tournament } from "./league";

/** A best-of-seven, as a way of saying what a gap in strength means: the stronger side hosts games one, two, five and seven. */
const SERIES_HOSTS = [0, 0, 1, 1, 0, 1, 0];
const SERIES_WINS = 4;

const GAME_SD = 12;
const HOME_POINTS = 2;

/** Standard normal CDF. */
function phi(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}

/** The chance the host wins one game, given its strength in points over the visitor. */
export const gameChance = (gap: number): number => phi((gap + HOME_POINTS) / GAME_SD);

/** The chance a team would win a best-of-seven with home advantage, given its strength in points over the other. Cup ties are single games: this is used to describe a team's strength (lib/scout.ts). */
export function seriesChance(gap: number): number {
  const pHome = phi((gap + HOME_POINTS) / GAME_SD), pAway = phi((gap - HOME_POINTS) / GAME_SD);
  // the chance of standing at (a, b) wins after a + b games
  let state = new Map<string, number>([["0,0", 1]]);
  let won = 0;
  for (let n = 0; n < SERIES_HOSTS.length; n++) {
    const p = SERIES_HOSTS[n] === 0 ? pHome : pAway;
    const next = new Map<string, number>();
    for (const [key, v] of state) {
      const [a, b] = key.split(",").map(Number);
      if (a + 1 === SERIES_WINS) won += v * p;
      else next.set(`${a + 1},${b}`, (next.get(`${a + 1},${b}`) ?? 0) + v * p);
      if (b + 1 < SERIES_WINS) next.set(`${a},${b + 1}`, (next.get(`${a},${b + 1}`) ?? 0) + v * (1 - p));
    }
    state = next;
  }
  return won;
}

/** The chance `a` beats `b` in a cup tie of `T`: one game, on the court of the higher seed of the two. */
export function tieChance(L: League, T: Tournament, a: string, b: string): number {
  const hi = (T.seedOf.get(a) ?? 999) < (T.seedOf.get(b) ?? 999) ? a : b;
  const p = gameChance(teamPower(L, hi) - teamPower(L, hi === a ? b : a));
  return hi === a ? p : 1 - p;
}

export interface CupOdds {
  /** the chance of winning the cup */
  title: number;
  /** the chance of winning its tie in each round, so of reaching the next: reach[ROUNDS - 1] is the title */
  reach: number[];
}

/** Every team in the field: its chances from where the cup stands at `now`. */
export function cupOdds(L: League, T: Tournament, now: number): Map<string, CupOdds> {
  const out = new Map<string, CupOdds>(T.seeds.map((id) => [id, { title: 0, reach: new Array(ROUNDS).fill(0) }]));
  // who can come out of each match of the round before, and how likely: starts as the seeding itself
  let prev: Map<string, number>[] = [];
  for (let r = 0; r < ROUNDS; r++) {
    const matches = T.rounds[r].length;
    const cur: Map<string, number>[] = [];
    for (let m = 0; m < matches; m++) {
      const g = T.rounds[r][m];
      let sides: [Map<string, number>, Map<string, number>];
      if (r === 0) {
        const [a, b] = entrants(T, 0, m, now);
        sides = [new Map(a ? [[a, 1]] : []), new Map(b ? [[b, 1]] : [])];
      } else sides = [prev[2 * m], prev[2 * m + 1]];
      const through = new Map<string, number>();
      if (g && g.end <= now) through.set(g.winner, 1); // decided
      else if (!sides[0].size || !sides[1].size) for (const [id, p] of sides[0].size ? sides[0] : sides[1]) through.set(id, p); // a bye
      else {
        for (const [mine, theirs] of [[sides[0], sides[1]], [sides[1], sides[0]]] as const) {
          for (const [id, p] of mine) {
            let win = 0;
            for (const [opp, q] of theirs) win += q * tieChance(L, T, id, opp);
            through.set(id, p * win);
          }
        }
      }
      for (const [id, p] of through) out.get(id)!.reach[r] = p;
      cur.push(through);
    }
    prev = cur;
  }
  for (const o of out.values()) o.title = o.reach[ROUNDS - 1];
  return out;
}

/** A chance as it is printed: "12%", "under 1%", and nothing more exact than the model deserves. */
export const oddsText = (p: number) => (p <= 0 ? "–" : p < 0.01 ? "under 1%" : p > 0.99 && p < 1 ? "over 99%" : `${Math.round(p * 100)}%`);
