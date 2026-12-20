// What happened in a game, read from its scoring log (GameResult.events): the turning point, a short written
// account, and a caption for each play. Everything here is a pure function of the game, so the same game
// always tells the same story. Like the scores themselves, it describes an unvalidated exhibition simulation.

import { ROUNDS, ROUND_NAMES, entrants, nickname, type Game, type League, type Tournament } from "./league";
import { REGULATION_SECONDS, type BoxLine, type GameEvent, type Play } from "./sim";
import { seasonLabel } from "./types";

export type StoryKind = "overtime" | "late" | "comeback" | "run" | "wire" | "quarter";
export const STORY_LABEL: Record<StoryKind, string> = {
  overtime: "Overtime", late: "Late winner", comeback: "Comeback", run: "The run", wire: "Wire to wire", quarter: "One quarter",
};

export interface Story {
  kind: StoryKind;
  /** one line for the takeaway card */
  headline: string;
  /** the written account: turning point, the hero, the shape of the game */
  sentences: string[];
  /** the stretch of game time the turning point covers, for the flow line */
  span: [number, number];
  hero: { id: string; line: BoxLine };
  leadChanges: number;
  ties: number;
}

// ---------------------------------------------------------------- small helpers
const ORD = ["first", "second", "third", "fourth"];
const NUM = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const an = (n: number) => (/^(8|11|18)/.test(String(n)) ? "An" : "A");
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${NUM[n] ?? n} times`);
/** Period of a game second: 0-3 are quarters, 4+ are overtimes. */
export const periodOf = (t: number) => (t < REGULATION_SECONDS ? Math.min(3, Math.floor(t / 720)) : 4 + Math.floor((t - REGULATION_SECONDS) / 300));
const periodStart = (p: number) => (p < 4 ? p * 720 : REGULATION_SECONDS + (p - 4) * 300);
const periodEnd = (p: number) => (p < 4 ? (p + 1) * 720 : REGULATION_SECONDS + (p - 3) * 300);
/** "Q3" / "OT" / "2OT" */
export const periodShort = (p: number) => (p < 4 ? `Q${p + 1}` : p === 4 ? "OT" : `${p - 3}OT`);
const periodLong = (p: number) => (p < 4 ? `the ${ORD[p]} quarter` : p === 4 ? "overtime" : `the ${ORD[p - 4]} overtime`);
/** Time left in the period, "4:12". A play at the horn reads 0:01, never 0:00. */
export function timeLeft(t: number): string {
  const p = periodOf(Math.max(0, t - 0.001));
  const left = Math.max(1, Math.round(periodEnd(p) - t));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}
/** "Q3 4:12" for the scoreboard clock. */
export const clockText = (t: number, total: number) => (t >= total ? "Final" : `${periodShort(periodOf(t))} ${timeLeft(t)}`);
const SUFFIX = /^(jr\.?|sr\.?|ii|iii|iv)$/i;
export function lastName(full: string): string {
  const parts = full.split(" ").filter((p) => !SUFFIX.test(p));
  return parts.length > 1 ? parts.slice(1).join(" ") : full;
}
/**
 * A name for each player short enough to sit under a small portrait: the last name, with the first initial where
 * two on the roster share one ("K. Williams").
 */
export function shortNames(roster: { id: string; player: { name: string } }[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const s of roster) count.set(lastName(s.player.name), (count.get(lastName(s.player.name)) ?? 0) + 1);
  return new Map(roster.map((s) => {
    const l = lastName(s.player.name);
    return [s.id, (count.get(l) ?? 0) > 1 && l !== s.player.name ? `${s.player.name[0]}. ${l}` : l];
  }));
}
const hiLo = (a: number, b: number) => `${Math.max(a, b)}–${Math.min(a, b)}`;

// ---------------------------------------------------------------- captions
/** One play as a caption: "Magic finds Kareem. Lakers by 2." `prev` is the margin (home - away) before it.
 *  `state` is only given for plays that change the score. */
export function playLine(L: League, g: Game, e: Play, prev: number): { text: string; state: string; key: "lead" | "tie" | null } {
  const name = (id: string) => lastName(L.U.stintById.get(id)?.player.name ?? "");
  const s = name(e.by);
  const a = e.ast ? name(e.ast) : null;
  const board = e.reb ? (e.oreb ? ` ${name(e.reb)} keeps it alive.` : ` ${name(e.reb)} rebounds.`) : "";
  const text =
    e.kind === "three" ? (a ? `${a} finds ${s} for three.` : `${s} hits a three.`)
    : e.kind === "two" ? (a ? `${a} finds ${s}.` : `${s} scores.`)
    : e.kind === "miss3" ? `${s} misses a three.${board}`
    : e.kind === "miss2" ? `${s} misses.${board}`
    : e.kind === "tov" ? `${s} turns it over.`
    : e.pts === 2 ? `${s} makes both free throws.` : e.pts === 1 ? `${s} splits a pair of free throws.` : `${s} misses both free throws.`;
  if (e.pts === 0) return { text, state: "", key: null };
  const m = e.home - e.away;
  const state = m === 0 ? `Tied at ${e.home}.` : `${nickname(L, m > 0 ? g.home : g.away)} by ${Math.abs(m)}.`;
  const key = m === 0 ? "tie" : (prev !== 0 && Math.sign(prev) !== Math.sign(m)) || (prev === 0 && e.home + e.away > e.pts) ? "lead" : null;
  return { text, state, key };
}

// ---------------------------------------------------------------- analysis
interface Run { pf: number; pa: number; i: number; j: number; t0: number; t1: number }

/** The winner's best scoring run: most points for, with at most a couple of baskets against. */
function bestRun(ev: GameEvent[], side: 0 | 1): Run | null {
  let best: Run | null = null;
  for (let i = 0; i < ev.length; i++) {
    if (ev[i].side !== side) continue;
    let pf = 0, pa = 0;
    for (let j = i; j < ev.length; j++) {
      if (ev[j].side === side) {
        pf += ev[j].pts;
        if (!best || pf - 2 * pa > best.pf - 2 * best.pa) best = { pf, pa, i, j, t0: i > 0 ? ev[i - 1].t : 0, t1: ev[j].t };
      } else {
        pa += ev[j].pts;
        if (pa > 6) break;
      }
    }
  }
  return best;
}

const cache = new WeakMap<Game, Story>();

export function story(L: League, g: Game): Story {
  const hit = cache.get(g);
  if (hit) return hit;
  const ev = g.result.events;
  const homeWon = g.winner === g.home;
  const side: 0 | 1 = homeWon ? 0 : 1;
  const W = nickname(L, g.winner);
  const Lo = nickname(L, g.loser);
  const total = REGULATION_SECONDS + g.result.overtimes * 300;
  /** margin from the winner's side after event i (-1 = before the first basket) */
  const wm = (i: number) => (i < 0 ? 0 : (ev[i].home - ev[i].away) * (homeWon ? 1 : -1));
  const full = (id: string) => L.U.stintById.get(id)!.player.name;
  const shot = (e: GameEvent) => (e.kind === "three" ? "three" : e.kind === "two" ? "basket" : e.pts === 2 ? "two free throws" : "free throw");
  const scoreAt = (i: number) => (i < 0 ? "0–0" : hiLo(ev[i].home, ev[i].away));

  // the shape of the game
  let leadChanges = 0, ties = 0, leader = 0, maxLead = 0, maxDef = 0, iDef = -1, iGo = -1;
  ev.forEach((e, i) => {
    const m = wm(i);
    const sgn = Math.sign(m);
    if (sgn === 0) ties++;
    else {
      if (leader !== 0 && sgn !== leader) leadChanges++;
      leader = sgn;
    }
    if (m > maxLead) maxLead = m;
    if (m < maxDef) { maxDef = m; iDef = i; }
    if (m > 0 && wm(i - 1) <= 0) iGo = i; // the last time the winner went ahead: for good
  });
  const run = bestRun(ev, side);
  const runOk = !!run && run.pf >= 10 && run.pf - run.pa >= 9;

  // the hero: the winner's top scorer
  const wBox = homeWon ? g.result.boxA : g.result.boxB;
  const lBox = homeWon ? g.result.boxB : g.result.boxA;
  const top = (box: BoxLine[]) => [...box].sort((a, b) => b.pts - a.pts || b.reb + b.ast - (a.reb + a.ast))[0];
  const hero = top(wBox);
  const heroStint = L.U.stintById.get(hero.id)!;
  // the same player-season can be on both sides of an exhibition, so always match the side too
  const ptsIn = (id: string, from: number, to: number) => ev.filter((e) => e.side === side && e.by === id && e.t > from && e.t <= to).reduce((t, e) => t + e.pts, 0);
  const heroLate = ptsIn(hero.id, 2160, total);
  const heroLine =
    `${heroStint.player.name} (${seasonLabel(heroStint.season)}) had ` +
    list([`${hero.pts} points`, hero.reb >= 10 ? `${hero.reb} rebounds` : "", hero.ast >= 8 ? `${hero.ast} assists` : ""].filter(Boolean)) +
    ` for the ${W}` +
    (heroLate >= 10 ? `, ${heroLate} of the points ${g.result.overtimes ? "after the third quarter" : "in the fourth quarter"}` : "") + ".";
  const other = top(lBox);
  const otherLine = `${full(other.id)} had ${other.pts} for the ${Lo}.`;

  let kind: StoryKind, headline: string, lead: string, span: [number, number];
  const go = iGo >= 0 ? ev[iGo] : null;
  const lateGo = !!go && go.t >= REGULATION_SECONDS - 150 && !g.result.overtimes;

  if (g.result.overtimes) {
    kind = "overtime";
    const iReg = ev.findLastIndex((e) => e.t <= REGULATION_SECONDS);
    const tieScore = iReg >= 0 ? ev[iReg].home : 0;
    const tying = iReg >= 0 && wm(iReg) === 0 && ev[iReg].t >= REGULATION_SECONDS - 60 ? ev[iReg] : null;
    const qs = g.result.quarters;
    const otW = qs[homeWon ? 0 : 1].slice(4).reduce((t, v) => t + v, 0);
    const otL = qs[homeWon ? 1 : 0].slice(4).reduce((t, v) => t + v, 0);
    const otName = g.result.overtimes === 1 ? "overtime" : `${NUM[g.result.overtimes]} overtimes`;
    const closer = [...wBox].map((b) => ({ id: b.id, pts: ptsIn(b.id, REGULATION_SECONDS, total) })).sort((a, b) => b.pts - a.pts)[0];
    headline = `Tied at ${tieScore} after regulation, the ${W} take ${otName} ${otW}–${otL}`;
    lead =
      (tying
        ? `${full(tying.by)}'s ${shot(tying)} with ${timeLeft(tying.t)} left in regulation tied the game at ${tieScore} for the ${nickname(L, tying.side === 0 ? g.home : g.away)}.`
        : `Forty-eight minutes settled nothing: it was ${tieScore}–${tieScore} at the end of regulation.`) +
      ` The ${W} won ${otName} ${otW}–${otL}` + (closer.pts >= 4 ? `, with ${full(closer.id)} scoring ${closer.pts} of those points.` : ".");
    span = [REGULATION_SECONDS - 120, total];
  } else if (lateGo && go) {
    kind = "late";
    const before = iGo > 0 ? ev[iGo - 1] : null;
    const was = wm(iGo - 1) === 0 ? `It was tied at ${before?.home ?? 0}` : `The ${Lo} led ${scoreAt(iGo - 1)}`;
    headline = `${lastName(full(go.by))}'s ${shot(go)} with ${timeLeft(go.t)} left puts the ${W} ahead for good`;
    lead =
      `${was} with ${timeLeft(go.t)} to play when ${full(go.by)}${go.ast ? `, set up by ${full(go.ast)},` : ""} ` +
      `${go.kind === "three" ? "hit a three" : go.kind === "two" ? "scored" : go.pts === 2 ? "made two free throws" : "made a free throw"}. The ${W} did not trail again.` +
      (maxDef <= -10 ? ` They had been down ${-maxDef} in ${periodLong(periodOf(ev[iDef].t))}.` : "");
    span = [Math.max(0, go.t - 150), total];
  } else if (maxDef <= -15 || (maxDef <= -10 && ev[iDef].t >= 1440)) {
    kind = "comeback";
    const d = ev[iDef];
    const restW = (homeWon ? g.homeScore - d.home : g.awayScore - d.away);
    const restL = (homeWon ? g.awayScore - d.away : g.homeScore - d.home);
    headline = `Down ${-maxDef} in ${periodLong(periodOf(d.t))}, the ${W} outscore the ${Lo} ${restW}–${restL} the rest of the way`;
    lead =
      `The ${Lo} led ${scoreAt(iDef)} with ${timeLeft(d.t)} left in ${periodLong(periodOf(d.t))}. From there the ${W} outscored them ${restW}–${restL}` +
      (runOk && run && run.t0 >= d.t - 1 ? `, a ${run.pf}–${run.pa} run doing most of the damage` : "") +
      (go ? `, and went ahead for good on ${full(go.by)}'s ${shot(go)} with ${timeLeft(go.t)} left in ${periodLong(periodOf(go.t))}.` : ".");
    span = [d.t, go ? go.t : total];
  } else if (runOk && run && wm(run.i - 1) <= 8) {
    kind = "run";
    const p0 = periodOf(run.t0), p1 = periodOf(run.t1);
    const where = p0 === p1 ? `in ${periodLong(p0)}` : `across ${periodLong(p0).replace(" quarter", "")} and ${ORD[p1] ?? "final"} quarters`;
    const before = wm(run.i - 1);
    const was = before === 0 ? "a tied game" : Math.abs(before) <= 3 ? "a one-possession game" : before < 0 ? `a ${-before}-point deficit` : `a ${before}-point lead`;
    const scorers = new Map<string, number>();
    for (let k = run.i; k <= run.j; k++) if (ev[k].side === side) scorers.set(ev[k].by, (scorers.get(ev[k].by) ?? 0) + ev[k].pts);
    const [topId, topPts] = [...scorers].sort((a, b) => b[1] - a[1])[0];
    let closest = Infinity;
    for (let k = run.j + 1; k < ev.length; k++) closest = Math.min(closest, wm(k));
    headline = `${an(run.pf)} ${run.pf}–${run.pa} run ${where} turns ${was} into a ${W} win`;
    lead =
      `It was ${scoreAt(run.i - 1)} with ${timeLeft(run.t0)} left in ${periodLong(p0)} when the ${W} scored ${run.pa === 0 ? `the next ${run.pf}` : `${run.pf} of the next ${run.pf + run.pa}`} points` +
      (topPts >= 5 ? `, ${topPts} of them from ${full(topId)}.` : ".") +
      (closest !== Infinity && closest > 0 ? ` The ${Lo} got no closer than ${closest} after that.` : "");
    span = [run.t0, run.t1];
  } else if (ev.every((e, i) => e.t < 300 || wm(i) >= 0)) {
    kind = "wire";
    const never = maxDef === 0;
    const iHalf = ev.findLastIndex((e) => e.t <= 1440);
    let closest = Infinity;
    for (let k = iHalf + 1; k < ev.length; k++) closest = Math.min(closest, wm(k));
    headline = `The ${W} ${never ? "never trail" : "lead from the opening minutes"} and build the margin to ${maxLead}`;
    lead =
      `The ${W} ${never ? "never trailed" : "did not trail after the first five minutes"}. They led ${scoreAt(iHalf)} at the half` +
      (closest !== Infinity && closest > 0 ? `, and the ${Lo} got no closer than ${closest} in the second half.` : ` and by as many as ${maxLead}.`);
    span = [0, 720];
  } else {
    kind = "quarter";
    const qs = g.result.quarters;
    const diff = [0, 1, 2, 3].map((q) => (qs[homeWon ? 0 : 1][q] - qs[homeWon ? 1 : 0][q]));
    const q = diff.indexOf(Math.max(...diff));
    const a = qs[homeWon ? 0 : 1][q], b = qs[homeWon ? 1 : 0][q];
    const rest = Math.abs(g.homeScore - g.awayScore) - (a - b);
    headline = `The ${W} win the ${ORD[q]} quarter ${a}–${b}, and that is the game`;
    lead = `The ${W} took the ${ORD[q]} quarter ${a}–${b}. ` +
      (rest === 0 ? "The other three quarters were dead even." : rest < 0 ? `The ${Lo} won the other three by ${-rest} combined, which was not enough.` : `Over the other three quarters the teams were ${rest} ${rest === 1 ? "point" : "points"} apart.`);
    span = [periodStart(q), periodEnd(q)];
  }

  const shape =
    leadChanges >= 2 ? `The lead changed hands ${times(leadChanges)}${ties >= 2 ? ` and the score was tied ${times(ties)}` : ""}.`
    : maxDef <= -5 && kind !== "comeback" && kind !== "late" ? `The ${Lo} led by as many as ${-maxDef}.`
    : kind !== "wire" && maxLead >= 15 ? `The ${W} led by as many as ${maxLead}.`
    : "";
  const out: Story = { kind, headline, sentences: [lead, heroLine, shape, otherLine].filter(Boolean), span, hero: { id: hero.id, line: hero }, leadChanges, ties };
  cache.set(g, out);
  return out;
}

/** What the result means in the bracket, as known at `now`. */
export function stakes(L: League, T: Tournament, g: Game, now: number): string {
  const W = nickname(L, g.winner);
  const Lo = nickname(L, g.loser);
  const ws = T.seedOf.get(g.winner)!, ls = T.seedOf.get(g.loser)!;
  const upset = ws - ls >= 8 ? `An upset: the ${ws} seed beats the ${ls} seed. ` : "";
  if (g.round === ROUNDS - 1) return `${upset}The ${W} win ${T.theme.id === "open" ? "the Open Cup" : `the ${T.theme.title} cup`}.`;
  const [a, b] = entrants(T, g.round + 1, g.match >> 1, now);
  const opp = a === g.winner ? b : a;
  return `${upset}The ${W} advance to the ${ROUND_NAMES[g.round + 1].toLowerCase()}${opp ? ` against the ${nickname(L, opp)}` : ""}; the ${Lo}, seeded ${ls}, are out.`;
}
