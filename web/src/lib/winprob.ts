// A win probability for a game in progress, from the score, the time left and the forecast for that game
// (lib/forecast.ts: the engine run 400 times for this pairing on this court). The rest of the game is taken to be
// a random walk around the forecast margin, with the forecast's own spread. scripts/winprob-fit.ts checks that
// the percentages it states come true about that often.

import { REGULATION_SECONDS } from "./sim";

/** Spread of a final margin around its forecast, in points, when a caller has no forecast spread to give. */
export const SIGMA = 13;

/** Standard normal CDF (Abramowitz and Stegun 26.2.17: good to about 1e-7). */
function phi(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}

/**
 * How strongly a lead is pulled back, per game: the engine helps the trailing side (SIM_TUNING.rubber), so a
 * margin is not a plain random walk. Fitted by scripts/winprob-fit.ts; 0 would be no pull at all.
 */
export const REVERT = 0.6;

/**
 * The chance the home team wins, given its margin now, the game seconds left to play, and the forecast for the
 * whole game: its expected margin (`fullEdge`) and the spread of single games around that (`sigma`).
 * The margin is modelled as drifting toward the forecast while being pulled back toward level at rate `revert`
 * (an Ornstein-Uhlenbeck walk), scaled so that from tip-off it reproduces the forecast exactly.
 */
export function winProb(homeMargin: number, secondsLeft: number, fullEdge: number, sigma = SIGMA, revert = REVERT): number {
  if (secondsLeft <= 0) return homeMargin > 0 ? 1 : homeMargin < 0 ? 0 : 0.5;
  const f = secondsLeft / REGULATION_SECONDS;
  if (revert < 1e-6) return phi((homeMargin + fullEdge * f) / (sigma * Math.sqrt(f)));
  const keep = Math.exp(-revert * f); // the share of today's margin still standing at the end
  const mean = homeMargin * keep + (fullEdge * (1 - keep)) / (1 - Math.exp(-revert));
  const sd = sigma * Math.sqrt((1 - keep * keep) / (1 - Math.exp(-2 * revert)));
  return phi(mean / sd);
}
