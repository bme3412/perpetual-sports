// The written recap and the full box score of a simulated game, both read from its play-by-play (GameResult.plays):
// team totals, offensive rebounds, second-chance points, points off turnovers, bench points, plus-minus, runs and
// leads. Nothing here changes or re-runs the game; it only counts what the simulator recorded.

import { nickname, type Game, type League } from "./league";
import { RULE_SETS } from "./matchup";
import { REGULATION_SECONDS, lineupsOf, type BoxLine } from "./sim";
import { lastName, periodOf, story, timeLeft } from "./story";
import { seasonLabel } from "./types";

export interface PlayerLine extends BoxLine { oreb: number; pm: number | null; starter: boolean }
export interface TeamStats {
  id: string;
  pts: number;
  fgm: number; fga: number; tpm: number; tpa: number; ftm: number; fta: number;
  reb: number; oreb: number; ast: number; tov: number;
  second: number; offTov: number; bench: number;
  bigLead: number; bestRun: number;
  lines: PlayerLine[];
  /** roster players the rotation never used */
  dnp: string[];
}
export interface GameStats { home: TeamStats; away: TeamStats; leadChanges: number; ties: number }

const cache = new WeakMap<Game, GameStats>();

export function gameStats(L: League, g: Game): GameStats {
  const hit = cache.get(g);
  if (hit) return hit;
  const R = g.result;
  const rosters = [L.rosters.get(g.home), L.rosters.get(g.away)] as const;
  const played = rosters[0] && rosters[1] ? lineupsOf(R, rosters[0], rosters[1]) : null;
  const fives = [played?.[0] ?? null, played?.[1] ?? null];
  const boxes = [R.boxA, R.boxB];
  const lines = boxes.map((box, k) => {
    const starters = new Set((rosters[k] ?? []).slice(0, 5).map((s) => s.id));
    return new Map(box.map((b) => [b.id, { ...b, oreb: 0, pm: fives[k] ? 0 : null, starter: starters.has(b.id) } as PlayerLine]));
  });
  // Possessions alternate, so a possession is a block of consecutive plays by one side. Points after an offensive
  // rebound in the block are second-chance points; points in a block after the other side's turnover are off it.
  const second = [0, 0], offTov = [0, 0];
  let cur = -1, prevTov = false, blockTov = false, secondLive = false;
  for (const p of R.plays) {
    const s = p.side;
    if (s !== cur) {
      prevTov = blockTov;
      blockTov = false;
      secondLive = false;
      cur = s;
    }
    if (p.pts > 0) {
      if (secondLive) second[s] += p.pts;
      if (prevTov) offTov[s] += p.pts;
      // plus-minus: everyone on the floor for this rotation segment
      for (const k of [0, 1] as const) {
        const five = fives[k]?.[p.seg];
        if (!five) continue;
        for (const st of five) {
          const l = lines[k].get(st.id);
          if (l && l.pm != null) l.pm += k === s ? p.pts : -p.pts;
        }
      }
    }
    if (p.oreb && p.reb) {
      const l = lines[s].get(p.reb);
      if (l) l.oreb++;
      secondLive = true;
    }
    if (p.kind === "tov") blockTov = true;
  }

  // leads, runs and lead changes from the scoring log
  let leadChanges = 0, ties = 0, leader = 0;
  const bigLead = [0, 0], bestRun = [0, 0];
  let runSide = -1, run = 0;
  for (const e of R.events) {
    const m = e.home - e.away;
    if (m === 0) ties++;
    else {
      const sg = Math.sign(m);
      if (leader !== 0 && sg !== leader) leadChanges++;
      leader = sg;
    }
    bigLead[0] = Math.max(bigLead[0], m);
    bigLead[1] = Math.max(bigLead[1], -m);
    if (e.side === runSide) run += e.pts;
    else { runSide = e.side; run = e.pts; }
    bestRun[e.side] = Math.max(bestRun[e.side], run);
  }

  const team = (k: 0 | 1): TeamStats => {
    const ls = [...lines[k].values()];
    const sum = (f: (l: PlayerLine) => number) => ls.reduce((t, l) => t + f(l), 0);
    const used = new Set(ls.map((l) => l.id));
    return {
      id: k === 0 ? g.home : g.away,
      pts: k === 0 ? g.homeScore : g.awayScore,
      fgm: sum((l) => l.fgm), fga: sum((l) => l.fga), tpm: sum((l) => l.tpm), tpa: sum((l) => l.tpa),
      ftm: sum((l) => l.ftm), fta: sum((l) => l.fta), reb: sum((l) => l.reb), oreb: sum((l) => l.oreb),
      ast: sum((l) => l.ast), tov: sum((l) => l.tov),
      second: second[k], offTov: offTov[k], bench: sum((l) => (l.starter ? 0 : l.pts)),
      bigLead: bigLead[k], bestRun: bestRun[k],
      lines: ls,
      dnp: (rosters[k] ?? []).filter((s) => !used.has(s.id)).map((s) => s.id),
    };
  };
  const out = { home: team(0), away: team(1), leadChanges, ties };
  cache.set(g, out);
  return out;
}

const pct = (m: number, a: number) => (a ? Math.round((m / a) * 100) : 0);
const NUM = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${NUM[n] ?? n} times`);
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const poss = (team: string) => (team.endsWith("s") ? `${team}'` : `${team}'s`);
const QN = ["first", "second", "third", "fourth"];

/** The written recap, paragraph by paragraph. The first is the game's turning point (lib/story.ts). */
export function recap(L: League, g: Game): string[] {
  const st = story(L, g);
  const S = gameStats(L, g);
  const homeWon = g.winner === g.home;
  const w = homeWon ? S.home : S.away, l = homeWon ? S.away : S.home;
  const W = nickname(L, g.winner), Lo = nickname(L, g.loser);
  const name = (id: string) => L.U.stintById.get(id)!.player.name;
  const last = (id: string) => name(id).split(" ").slice(-1)[0];
  const era = RULE_SETS.find((r) => r.id === g.era);
  const ot = g.result.overtimes ? ` in ${g.result.overtimes === 1 ? "overtime" : `${NUM[g.result.overtimes]} overtimes`}` : "";
  const out: string[] = [];

  // 1. the result and the turning point
  out.push(
    `The ${W} beat the ${Lo} ${w.pts}–${l.pts}${ot} ${homeWon ? "at home" : "on the road"}, under ${era ? era.label.toLowerCase() : "its"} rules. ` + st.sentences[0],
  );

  // 2. how it went, quarter by quarter
  const [qh, qa] = g.result.quarters;
  const cum = (q: number) => [qh.slice(0, q + 1).reduce((a, b) => a + b, 0), qa.slice(0, q + 1).reduce((a, b) => a + b, 0)];
  // after one, at the half, after three: the leader named once, then "still" or the other team taking over
  let prev = "";
  const at = (q: number, when: string) => {
    const [h, a] = cum(q);
    if (h === a) { prev = ""; return `it was tied at ${h} ${when}`; }
    const who = nickname(L, h > a ? g.home : g.away);
    const score = `${Math.max(h, a)}–${Math.min(h, a)}`;
    const text = who === prev ? `they still led ${score} ${when}` : prev ? `the ${who} had gone ahead ${score} ${when}` : `the ${who} led ${score} ${when}`;
    prev = who;
    return text;
  };
  const best = [0, 1, 2, 3].map((q) => ({ q, d: (qh[q] - qa[q]) * (homeWon ? 1 : -1) })).sort((a, b) => b.d - a.d)[0];
  const q1 = at(0, "after the first quarter"), q2 = at(1, "at the half"), q3 = at(2, "after three");
  const flow = `${q1[0].toUpperCase()}${q1.slice(1)}; ${q2}, and ${q3}.` +
    (best.d >= 6 ? ` The ${QN[best.q]} quarter did the most for the ${W}: ${homeWon ? qh[best.q] : qa[best.q]}–${homeWon ? qa[best.q] : qh[best.q]}.` : "") +
    (S.leadChanges >= 2 ? ` The lead changed hands ${times(S.leadChanges)}${S.ties >= 2 ? ` and the game was tied ${times(S.ties)}` : ""}.`
      : l.bigLead >= 6 ? ` The ${Lo} led by as many as ${l.bigLead}.` : w.bigLead >= 12 ? ` The ${W} led by as many as ${w.bigLead}.` : "") +
    (w.bestRun >= 10 ? ` Their biggest run was ${w.bestRun} straight points.` : "");
  out.push(flow);

  // 3. why: the team numbers that separated them, largest first in points
  const factors: { v: number; good: string; bad: string }[] = [
    {
      v: w.second - l.second,
      good: `The ${W} won the glass ${w.reb}–${l.reb}, ${w.oreb} of theirs on the offensive end, and outscored the ${Lo} ${w.second}–${l.second} on second chances.`,
      bad: `The ${Lo} won the glass ${l.reb}–${w.reb} and had the better of the second chances, ${l.second}–${w.second}.`,
    },
    {
      v: w.tpm - l.tpm,
      good: `They made ${w.tpm} threes to the ${poss(Lo)} ${l.tpm}, ${w.tpm}-of-${w.tpa} (${pct(w.tpm, w.tpa)}%) against ${l.tpm}-of-${l.tpa} (${pct(l.tpm, l.tpa)}%).`,
      bad: `The ${Lo} made more threes, ${l.tpm} to ${w.tpm}.`,
    },
    {
      v: w.offTov - l.offTov,
      good: w.tov <= l.tov
        ? `They turned it over ${w.tov} times to the ${poss(Lo)} ${l.tov}, and scored ${w.offTov}–${l.offTov} off turnovers.`
        : `They made more of the turnovers there were: ${w.offTov}–${l.offTov} in points off them, though they gave the ball away more, ${w.tov} times to ${l.tov}.`,
      bad: `The ${Lo} won the turnover battle, ${w.tov} to ${l.tov}, and scored ${l.offTov}–${w.offTov} off them.`,
    },
    {
      v: w.ftm - l.ftm,
      good: `They made ${w.ftm} free throws to the ${poss(Lo)} ${l.ftm}.`,
      bad: `The ${Lo} made ${l.ftm} free throws to ${w.ftm}.`,
    },
    {
      v: (w.bench - l.bench) * 0.6,
      good: `Their bench outscored the ${poss(Lo)} ${w.bench}–${l.bench}.`,
      bad: `The ${poss(Lo)} bench outscored theirs ${l.bench}–${w.bench}.`,
    },
    {
      v: ((w.fgm / Math.max(1, w.fga)) - (l.fgm / Math.max(1, l.fga))) * 60,
      good: `They shot ${pct(w.fgm, w.fga)}% from the field to ${pct(l.fgm, l.fga)}%.`,
      bad: `The ${Lo} shot better, ${pct(l.fgm, l.fga)}% to ${pct(w.fgm, w.fga)}%.`,
    },
  ].filter((f) => !(g.era === "pre3" && f.good.includes("threes")));
  const pos = factors.filter((f) => f.v >= 3).sort((a, b) => b.v - a.v).slice(0, 2).map((f) => f.good);
  const neg = factors.filter((f) => f.v <= -4).sort((a, b) => a.v - b.v)[0];
  if (pos.length || neg) {
    out.push(
      (pos.length ? `Where it was won: ${pos.join(" ").replace(/^The /, "the ")}` : `No single number decided it.`) +
      (neg ? ` ${neg.bad} It was not enough.` : ""),
    );
  }

  // 4. who played well, on both sides
  const lineOf = (b: PlayerLine) => {
    const s = L.U.stintById.get(b.id)!;
    const extras = [b.reb >= 8 ? `${b.reb} rebounds` : "", b.ast >= 6 ? `${b.ast} assists` : ""].filter(Boolean);
    const dd = [b.pts, b.reb, b.ast].filter((v) => v >= 10).length;
    return `${s.player.name} (${seasonLabel(s.season)}) had ${list([`${b.pts} points`, ...extras])} on ${b.fgm}-of-${b.fga} shooting` +
      (b.tpm >= 3 ? `, ${b.tpm} of them threes` : "") + (dd === 3 ? ", a triple-double" : dd === 2 ? ", a double-double" : "");
  };
  const ranked = (t: TeamStats) => [...t.lines].sort((a, b) => b.pts + 0.7 * (b.reb + b.ast) - (a.pts + 0.7 * (a.reb + a.ast)));
  const wr = ranked(w), lr = ranked(l);
  const wPara = [`${lineOf(wr[0])} for the ${W}.`];
  if (wr[1] && (wr[1].pts >= 15 || wr[1].reb >= 10 || wr[1].ast >= 8)) wPara.push(`${lineOf(wr[1])}.`);
  const sixth = w.lines.filter((b) => !b.starter).sort((a, b) => b.pts - a.pts)[0];
  if (sixth && sixth.pts >= 12) wPara.push(`Off the bench, ${name(sixth.id)} scored ${sixth.pts} in ${sixth.min} minutes.`);
  const cold = lr.find((b) => b.fga >= 14 && b.fgm / b.fga < 0.38);
  const lPara = `For the ${Lo}, ${lineOf(lr[0]).replace(/ \(\d{4}–\d{2}\)/, "")}` +
    (lr[1] && lr[1].pts >= 12 ? `, and ${last(lr[1].id)} added ${lr[1].pts}` : "") + "." +
    (cold ? ` ${name(cold.id)} needed ${cold.fga} shots for his ${cold.pts}.` : "");
  out.push(wPara.join(" ") + " " + lPara);

  // 5. how the minutes went, where it matters: a rested star or a bench that swung it
  const plus = [...w.lines].sort((a, b) => (b.pm ?? 0) - (a.pm ?? 0))[0];
  if (plus && plus.pm != null && plus.pm >= 12) {
    out.push(`The ${W} were +${plus.pm} in the ${plus.min} minutes ${name(plus.id)} played` +
      (plus.starter ? "." : `, the best mark on the team, from a reserve.`) +
      (w.dnp.length ? ` ${list(w.dnp.map(last))} did not play.` : ""));
  }
  if (g.result.overtimes === 0 && Math.abs(g.homeScore - g.awayScore) <= 3 && st.kind !== "late") {
    const lastScore = [...g.result.events].reverse().find((e) => e.t <= REGULATION_SECONDS);
    if (lastScore) out.push(`The last points of the game were ${name(lastScore.by)}'s, with ${Math.max(0, Math.round((REGULATION_SECONDS - lastScore.t)))} seconds left.`);
  }
  return out;
}

// ---------------------------------------------------------------- the game story
// A newspaper treatment of one game: a headline and dek built from its best angle (an upset, a comeback, a late
// winner, a star's night, a strange line), three stars, three numbers worth a big type size, and a short recap
// that tells the game rather than listing it.

export interface Star { id: string; side: "w" | "l"; line: PlayerLine; note: string }
export interface Feature {
  kicker: string;
  headline: string;
  dek: string;
  paragraphs: string[];
  stars: Star[];
  callouts: { big: string; small: string }[];
  /** how big a story it is, for choosing a front page: upsets and comebacks first, routs last */
  weight: number;
}

const fcache = new WeakMap<Game, Feature>();

/** Hollinger's game score, without the steals, blocks and fouls the simulator does not record. */
const gameScore = (b: PlayerLine) => b.pts + 0.4 * b.fgm - 0.7 * b.fga - 0.4 * (b.fta - b.ftm) + 0.7 * b.oreb + 0.3 * (b.reb - b.oreb) + 0.7 * b.ast - b.tov;

/** "2020s Heat" -> "Heat", "’96 Bulls" -> "Bulls"; kept whole when the two teams would share the short name. */
function shortNames(L: League, g: Game): [string, string] {
  const strip = (s: string) => s.replace(/^(’\d\d|'\d\d|\d{4}s|\d{4}–\d\d)\s+/, "");
  const a = nickname(L, g.winner), b = nickname(L, g.loser);
  const sa = strip(a), sb = strip(b);
  return sa !== sb && sa !== a && sb !== b ? [sa, sb] : [a, b];
}

const NUMW = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
const word = (n: number) => NUMW[n] ?? String(n);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export function feature(L: League, g: Game, inCup: boolean): Feature {
  const hit = fcache.get(g);
  if (hit) return hit;
  const S = gameStats(L, g);
  const st = story(L, g);
  const homeWon = g.winner === g.home;
  const w = homeWon ? S.home : S.away, l = homeWon ? S.away : S.home;
  const [Ws, Ls] = shortNames(L, g);
  const Wf = nickname(L, g.winner), Lf = nickname(L, g.loser);
  const st0 = (id: string) => L.U.stintById.get(id)!;
  const name = (id: string) => st0(id).player.name;
  const last = (id: string) => lastName(name(id));
  const margin = w.pts - l.pts;
  const ot = g.result.overtimes;
  const wSeed = homeWon ? g.homeSeed : g.awaySeed, lSeed = homeWon ? g.awaySeed : g.homeSeed;
  const upset = inCup && wSeed - lSeed >= 24;
  const ev = g.result.events;

  // the deepest hole the winner climbed out of, and when
  let deficit = 0, iDef = -1;
  ev.forEach((e, i) => { const m = (e.home - e.away) * (homeWon ? 1 : -1); if (m < deficit) { deficit = m; iDef = i; } });
  const down = -deficit;
  const downWhen = iDef >= 0 ? periodOf(ev[iDef].t) : 0;
  const [qh, qa] = g.result.quarters;
  const q4 = [homeWon ? qh[3] : qa[3], homeWon ? qa[3] : qh[3]];
  const thru3 = [0, 1, 2].reduce((t, q) => t + (homeWon ? qh[q] - qa[q] : qa[q] - qh[q]), 0);

  // stars: the best three game scores, the winners' counted a little higher
  const all: Star[] = [
    ...w.lines.map((b) => ({ id: b.id, side: "w" as const, line: b, note: "" })),
    ...l.lines.map((b) => ({ id: b.id, side: "l" as const, line: b, note: "" })),
  ];
  const ranked = [...all].sort((a, b) => gameScore(b.line) + (b.side === "w" ? 3 : 0) - (gameScore(a.line) + (a.side === "w" ? 3 : 0)));
  const statLine = (b: PlayerLine) => {
    const parts = [`${b.pts} pts`];
    if (b.reb >= 7) parts.push(`${b.reb} reb`);
    if (b.ast >= 5) parts.push(`${b.ast} ast`);
    parts.push(`${b.fgm}-${b.fga} FG`);
    if (b.tpm >= 3) parts.push(`${b.tpm} 3PM`);
    return parts.join(", ");
  };
  const stars = ranked.slice(0, 3).map((s) => ({ ...s, note: statLine(s.line) }));

  // lines out of the ordinary, best first
  const odd: { v: number; text: string; id: string }[] = [];
  for (const s of all) {
    const b = s.line, n = name(s.id), team = s.side === "w" ? `the ${Ws}` : `the ${Ls}`;
    const dbl = [b.pts, b.reb, b.ast].filter((v) => v >= 10).length;
    if (dbl === 3) odd.push({ v: 9, id: s.id, text: `${n} had a triple-double for ${team}: ${b.pts} points, ${b.reb} rebounds and ${b.ast} assists.` });
    if (b.pts >= 40) odd.push({ v: 8 + b.pts / 20, id: s.id, text: `${n} scored ${b.pts} for ${team}, on ${b.fgm}-of-${b.fga} shooting.` });
    if (b.reb >= 20 && b.pts < 10) odd.push({ v: 5 + b.reb / 10, id: s.id, text: `${n} pulled down ${b.reb} rebounds, ${b.oreb} of them on the offensive end, and scored ${word(b.pts)}.` });
    else if (b.reb >= 20) odd.push({ v: 5 + b.reb / 10, id: s.id, text: `${n} had ${b.pts} points and ${b.reb} rebounds for ${team}.` });
    if (b.ast >= 15) odd.push({ v: 7, id: s.id, text: `${n} handed out ${b.ast} assists.` });
    if (b.tpm >= 7) odd.push({ v: 6 + b.tpm / 4, id: s.id, text: `${n} made ${b.tpm} threes${b.tpa - b.tpm >= 6 ? ` (on ${b.tpa} attempts)` : ""}.` });
    if (!b.starter && b.pts >= 14 && b.min <= 12) odd.push({ v: 6, id: s.id, text: `${n} scored ${b.pts} in ${b.min} minutes off the bench.` });
    if (b.fga >= 18 && b.fgm / b.fga < 0.34) odd.push({ v: 5, id: s.id, text: `${n} needed ${b.fga} shots for his ${b.pts}${s.side === "l" ? `, and the ${Ls} needed more from him` : ""}.` });
  }
  odd.sort((a, b) => b.v - a.v);

  // the same man on both benches, in different seasons
  const pidW = new Map(w.lines.map((b) => [st0(b.id).pid, b] as const));
  const twin = l.lines.map((b) => ({ lb: b, wb: pidW.get(st0(b.id).pid) })).find((x) => x.wb);

  // ---- the angle: what this game was
  let kicker: string, headline: string, dekLead: string, weight: number;
  const goWho = st.kind === "late" ? st.headline.split("'s ")[0] : null;
  if (upset && down >= 12) {
    kicker = "Upset · comeback";
    weight = 100 + (wSeed - lSeed) / 4 + down;
    headline = `No. ${wSeed} ${Ws} erase a ${down}-point hole and knock out No. ${lSeed} ${Ls}`;
    dekLead = `${cap(ordinalWord(downWhen))} quarter, down ${down}. Final, ${w.pts}–${l.pts}${ot ? " in overtime" : ""}.`;
  } else if (upset) {
    kicker = "Upset";
    weight = 60 + (wSeed - lSeed) / 4;
    headline = `No. ${wSeed} ${Ws} send No. ${lSeed} ${Ls} home, ${w.pts}–${l.pts}`;
    dekLead = margin >= 12 ? `It was not close.` : `The ${Ls} never found the lead back.`;
  } else if (down >= 15) {
    kicker = "Comeback";
    weight = 50 + down;
    headline = `${Ws} come back from ${down} down to beat the ${Ls}${ot ? " in overtime" : ""}`;
    dekLead = `Down ${down} in the ${ordinalWord(downWhen)} quarter; won ${w.pts}–${l.pts}.`;
  } else if (ot) {
    kicker = ot > 1 ? `${cap(word(ot))} overtimes` : "Overtime";
    weight = 45 + 10 * ot;
    headline = `${Ws} outlast the ${Ls} ${w.pts}–${l.pts} in ${ot > 1 ? `${word(ot)} overtimes` : "overtime"}`;
    dekLead = st.sentences[0].split(". ")[0] + ".";
  } else if (margin <= 3) {
    kicker = "Down to the wire";
    weight = 40 - margin;
    headline = goWho ? `${goWho}'s ${st.headline.split("'s ")[1]}` : `${Ws} hold off the ${Ls}, ${w.pts}–${l.pts}`;
    dekLead = `Final, ${w.pts}–${l.pts}.`;
  } else if (margin >= 20) {
    kicker = "Rout";
    weight = 15 + margin / 4;
    headline = `${Ws} run the ${Ls} off the floor, ${w.pts}–${l.pts}`;
    dekLead = `The lead reached ${w.bigLead}.`;
  } else if (odd.length && odd[0].v >= 8) {
    kicker = "Big night";
    weight = 30 + odd[0].v;
    headline = `${last(odd[0].id)}'s night: ${Ws} beat the ${Ls} ${w.pts}–${l.pts}`;
    dekLead = odd[0].text;
  } else {
    kicker = STORY_KIND[st.kind] ?? "Final";
    weight = 10;
    headline = `${Ws} beat the ${Ls} ${w.pts}–${l.pts}`;
    dekLead = st.headline + ".";
  }
  // the winners' best man; in the rare game whose three stars all lost, the best man on the floor
  const top = stars.find((s) => s.side === "w") ?? stars[0];
  // the oddity goes in the standfirst once: not again when it is already the lead, and not again in the recap below
  const oddInDek = !!odd[0] && odd[0].v >= 7 && (odd[0].id !== top.id || dekLead === odd[0].text);
  const dek = `${dekLead} ${name(top.id)} had ${top.line.pts}${top.line.fga ? ` on ${top.line.fgm}-of-${top.line.fga} shooting` : ""}${oddInDek && dekLead !== odd[0].text ? `; ${odd[0].text.replace(/\.$/, "")}` : ""}.`;

  // ---- the recap: the turn, the men who made it, the oddities, and the numbers that decided it
  const paras: string[] = [];
  if (down >= 10 && iDef >= 0) {
    const e = ev[iDef];
    paras.push(
      `The ${Lf} led ${Math.max(e.home, e.away)}–${Math.min(e.home, e.away)} with ${timeLeft(e.t)} left in the ${ordinalWord(periodOf(e.t))} quarter` +
      (thru3 < 0 ? ` and still led by ${-thru3} after three.` : ".") +
      (q4[0] - q4[1] >= 8 ? ` Then the ${Wf} scored ${q4[0]} points in the fourth quarter to the ${poss(Ls)} ${q4[1]}.` : ` The ${Wf} chipped away from there.`) +
      " " + st.sentences[0].split(". ").filter((x) => !/^The .* led /.test(x)).slice(0, 2).join(". ").replace(/\.?$/, "."),
    );
  } else {
    paras.push(`The ${Wf} beat the ${Lf} ${w.pts}–${l.pts}${ot ? ` in ${ot > 1 ? `${word(ot)} overtimes` : "overtime"}` : ""}. ${st.sentences[0]}`);
  }
  // the winners' two best, whether or not both made the stars
  const wStars = [...w.lines].sort((a, b) => gameScore(b) - gameScore(a)).slice(0, 2)
    .filter((b, i) => i === 0 || b.pts >= 15 || b.reb >= 10 || b.ast >= 8)
    .map((b) => ({ id: b.id, side: "w" as const, line: b, note: "" }));
  const used = new Set<string>();
  const sline = (s: Star) => {
    used.add(s.id);
    const b = s.line;
    return `${name(s.id)} (${seasonLabel(st0(s.id).season)}) had ${b.pts} points on ${b.fgm}-of-${b.fga} shooting` +
      (b.reb >= 8 ? `, ${b.reb} rebounds` : "") + (b.ast >= 6 ? `, ${b.ast} assists` : "") + (b.tpm >= 4 ? `, with ${b.tpm} threes` : "");
  };
  paras.push(
    wStars.map((s, i) => (i === 0 ? `${sline(s)} for the ${Ws}.` : `${sline(s)}.`)).join(" ") +
    (() => { const ls = stars.find((s) => s.side === "l") ?? { id: [...l.lines].sort((a, b) => b.pts - a.pts)[0].id, line: [...l.lines].sort((a, b) => b.pts - a.pts)[0], side: "l" as const, note: "" }; return ` For the ${Ls}, ${sline(ls)}.`; })(),
  );
  const extra = odd.filter((o, i) => !(i === 0 && oddInDek) && (!used.has(o.id) || o.v >= 7)).slice(0, 2).map((o) => o.text);
  if (twin?.wb) {
    const a = twin.wb, b = twin.lb;
    extra.push(`${st0(a.id).player.name} played on both sides: his ${seasonLabel(st0(a.id).season)} self had ${a.pts} points for the ${Ws}, his ${seasonLabel(st0(b.id).season)} self ${b.pts} for the ${Ls}.`);
  }
  if (extra.length) paras.push(extra.join(" "));
  const why = recap(L, g).find((p) => p.startsWith("Where it was won"));
  if (why) paras.push(why.replace(/^Where it was won: (\w)/, (_, c: string) => `The numbers that decided it: ${c.toLowerCase()}`));

  // full names once, then the short ones: "the 2020s Heat" becomes "the Heat" after its first mention
  if (Ws !== Wf || Ls !== Lf) {
    let seenW = false, seenL = false;
    for (let k = 0; k < paras.length; k++) {
      paras[k] = paras[k]
        .replaceAll(Wf, () => (seenW ? Ws : ((seenW = true), Wf)))
        .replaceAll(Lf, () => (seenL ? Ls : ((seenL = true), Lf)));
    }
  }

  // ---- three numbers in big type
  const callouts: { big: string; small: string }[] = [];
  if (down >= 10) callouts.push({ big: String(down), small: `Points the ${Ws} trailed by` });
  if (q4[0] - q4[1] >= 8) callouts.push({ big: `${q4[0]}–${q4[1]}`, small: "Fourth quarter" });
  if (upset) callouts.push({ big: `${wSeed} v ${lSeed}`, small: "The seeds" });
  if (odd[0]) {
    const b = all.find((s) => s.id === odd[0].id)!.line;
    callouts.push(b.reb >= 20 ? { big: String(b.reb), small: `Rebounds, ${last(odd[0].id)}` } : b.tpm >= 7 ? { big: String(b.tpm), small: `Threes, ${last(odd[0].id)}` } : b.ast >= 15 ? { big: String(b.ast), small: `Assists, ${last(odd[0].id)}` } : { big: String(b.pts), small: `Points, ${last(odd[0].id)}` });
  }
  if (S.leadChanges >= 4) callouts.push({ big: String(S.leadChanges), small: "Lead changes" });
  if (margin >= 20) callouts.push({ big: `+${margin}`, small: "Final margin" });
  callouts.push({ big: `${pct(w.fgm, w.fga)}%`, small: `${Ws} from the field` });
  // an ordinary game still gets three numbers: the top scorer, the glass, the margin
  const scorer = [...w.lines].sort((a, b) => b.pts - a.pts)[0];
  if (!callouts.some((c) => c.small.endsWith(`, ${last(scorer.id)}`))) callouts.push({ big: String(scorer.pts), small: `Points, ${last(scorer.id)}` });
  if (w.reb - l.reb >= 5) callouts.push({ big: `${w.reb}–${l.reb}`, small: "Rebounds" });
  if (margin < 20) callouts.push({ big: `+${margin}`, small: "Final margin" });

  const out: Feature = { kicker, headline, dek, paragraphs: paras, stars, callouts: callouts.slice(0, 3), weight };
  fcache.set(g, out);
  return out;
}

const ordinalWord = (p: number) => (p < 4 ? ["first", "second", "third", "fourth"][p] : "extra");
const STORY_KIND: Record<string, string> = { overtime: "Overtime", late: "Late winner", comeback: "Comeback", run: "The run", wire: "Wire to wire", quarter: "One quarter" };
