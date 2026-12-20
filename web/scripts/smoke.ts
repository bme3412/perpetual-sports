// Headless engine checks. Exit code 1 on any failure.
//   1. every ready challenge, at every roster size, yields a fully compliant roster or a non-empty diagnosis
//   2. generation is deterministic
//   3. composed challenges work (or are diagnosed)
//   4. data integrity: franchise rosters never carry awards earned with another franchise
//   5. challenge semantics: each challenge's stated criterion holds on its default roster
//   6. credibility anchors: headline franchise rosters start the players any fan would expect
//   7. the Daily Cup: pool.json current, valid fields, brackets and timetables, play logs, stories, pacing, determinism,
//      box scores (points and plus-minus add up), recaps and game stories (no broken text), team scouting reports
//   8. share links
//   9. the Ladder: settling is deterministic and idempotent, rungs stay in range, the allowance holds, climb report
import { existsSync, readFileSync } from "node:fs";
import { hydrate } from "../src/lib/data";
import { CHALLENGES, challengeById, compose } from "../src/lib/challenges";
import { generate, rosterCompliance, explain, type GenerateInput } from "../src/lib/optimizer";
import { decadeOf } from "../src/lib/types";
import type { Stint } from "../src/lib/types";
import { MIN_ROSTER, fingerprint, type LeagueDef } from "../src/lib/leagueDef";
import { DAY_MS, GUEST_ID, ROUNDS, SLOTS, cup, cupRecords, dayAt, entrants, exhibition, floor, gamesIn, gamesPlayed, makeLeague, matchupKnown, nickname, themeOf, wildcardCup, wildcardSlot, withGuest } from "../src/lib/league";
import {
  CALLS_PER_DAY, LIVE_MS, SCHEDULED_PER_DAY, bookOf, callGame, callOptions, callsLeft, isLadderState, ladderLeague, ladderOrder, liveGame, newTeam,
  replayGame, settle, slotAfter, slotEnd, slotTip, withRoster, type LadderState,
} from "../src/lib/ladder";
import { at, highlightAt, highlights, msAt, reelMs, timeline, watchScale } from "../src/lib/pace";
import { COURT_H, COURT_W, choreo, marker, rimOf, sceneAt, toFull } from "../src/lib/choreo";
import { lineupsOf } from "../src/lib/sim";
import { featured, featuredAt } from "../src/lib/feature";
import { callLines, liveBox } from "../src/lib/call";
import { buildIndex, search } from "../src/lib/search";
import { moments } from "../src/lib/moments";
import { callsText, settleCalls, type Calls } from "../src/lib/picks";
import { ARC_R, COURT_DEPTH, HOOP, shotSpots } from "../src/lib/shots";
import { winProb } from "../src/lib/winprob";
import { bestOfSeven } from "../src/lib/forecast";
import { story } from "../src/lib/story";
import { feature, gameStats, recap } from "../src/lib/recap";
import { scoutTeam } from "../src/lib/scout";
import { decodeRoster, encodeRoster } from "../src/lib/share";
import { isRuleSet } from "../src/lib/rules";

const U = hydrate(JSON.parse(readFileSync(new URL("../public/data/universe.json", import.meta.url), "utf8")));
const verbose = process.argv.includes("-v");
let failures = 0;
const fail = (msg: string) => {
  failures++;
  console.log("FAIL " + msg);
};
const names = (r: Stint[]) => r.map((s) => `${s.player.name} ${s.season}`).join(", ");

// ---- 1 + 2: every challenge × every size
const SIZES = [5, 8, 12, 15] as const;
const defaults = new Map<string, Stint[]>();
for (const c of CHALLENGES.filter((c) => c.status === "ready")) {
  const cells: string[] = [];
  for (const size of SIZES) {
    const input: GenerateInput = { rules: c.rules, objective: c.objective, size };
    const t0 = performance.now();
    const res = generate(input, U);
    const ms = performance.now() - t0;
    const comp = rosterCompliance(res.roster, c.rules, size, U);
    const compliant = comp.every((x) => x.ok);
    if (res.feasible !== compliant) fail(`${c.id}@${size}: feasible flag ${res.feasible} disagrees with compliance`);
    if (!res.feasible && !res.diagnosis?.issues.length) fail(`${c.id}@${size}: infeasible without a diagnosis`);
    if (size === c.size) {
      if (!res.feasible) fail(`${c.id}@${size} (default size) infeasible: ${res.diagnosis?.issues.join(" | ")}`);
      const again = generate(input, U).roster.map((s) => s.id).join();
      if (again !== res.roster.map((s) => s.id).join()) fail(`${c.id}: not deterministic`);
      defaults.set(c.id, res.roster);
    }
    cells.push(`${size}:${res.feasible ? "ok" : "--"} ${ms.toFixed(0)}ms`);
    if (verbose && !res.feasible) console.log(`     ${c.id}@${size}: ${res.diagnosis?.issues.join(" | ")}`);
  }
  console.log(`${c.title.padEnd(34)} ${cells.join("  ")}`);
}

// ---- 3: composition
const combos: [string, string, number][] = [
  ["draft-class-wars", "college-kings", 5],
  ["ringless", "defensive-fortress", 12],
  ["snipers", "young-kings", 8],
  ["franchise-bos", "forgotten-elite", 12],
  ["young-kings", "father-time", 12], // contradictory: must be diagnosed
  ["giants", "small-ball", 12], // contradictory: must be diagnosed
];
for (const [a, b, size] of combos) {
  const ca = challengeById(a)!, cb = challengeById(b)!;
  const rules = compose(ca.rules, cb.rules);
  const res = generate({ rules, objective: ca.objective, size }, U);
  const expectInfeasible = (a === "young-kings" && b === "father-time") || (a === "giants" && b === "small-ball");
  if (expectInfeasible) {
    const hasContradiction = res.diagnosis?.issues.some((x) => x.includes("exclude each other"));
    if (res.feasible || !hasContradiction) fail(`compose ${a}+${b}: contradiction not diagnosed`);
    else console.log(`compose ${a}+${b}: diagnosed: ${res.diagnosis!.issues[0]}`);
  } else if (!res.feasible) {
    fail(`compose ${a}+${b}@${size}: ${res.diagnosis?.issues.join(" | ")}`);
  } else {
    console.log(`compose ${a}+${b}@${size}: ok${res.group ? " group=" + res.group : ""} — ${names(res.roster.slice(0, 5))}`);
  }
}

// ---- 4: franchise integrity — no stint on a franchise roster shows awards from another team
for (const [id, roster] of defaults) {
  if (!id.startsWith("franchise-")) continue;
  for (const s of roster) {
    if (s.traded && (s.allStar || s.allNba || s.mvp || s.allDef || s.dpoy))
      fail(`${id}: ${s.player.name} ${s.season} ${s.team} carries a split-season award on a single stint`);
  }
}
const harden = U.stintById.get("hardeja01:2022:PHI");
if (harden?.allStar) fail("Harden 2021-22 PHI credited with his Brooklyn All-Star selection");

// ---- 5: challenge semantics on the default rosters
const sem: Record<string, (r: Stint[]) => string | null> = {
  specialists: (r) => {
    const core = ["sco", "sho", "pla", "reb", "def", "rim"] as const;
    const bad = r.filter((s) => {
      const v = core.map((k) => s.A[k] ?? 0);
      return v.filter((x) => x >= 85).length !== 1 || v.some((x) => x < 85 && x > 70);
    });
    return bad.length ? `multi-skill players: ${names(bad)}` : null;
  },
  "sixth-men": (r) => (r.every((s) => s.smoy) ? null : `non-6MOY seasons: ${names(r.filter((s) => !s.smoy))}`),
  "twin-towers": (r) => (r.slice(0, 5).filter((s) => s.pos === "C").length >= 2 ? null : "fewer than two starting centers"),
  "generational-five": (r) => (new Set(r.map((s) => decadeOf(s.season))).size === 5 ? null : "decades repeat"),
  "small-ball": (r) => (r.every((s) => (s.player.ht ?? 99) <= 78) ? null : "someone 6'7\" or taller"),
  giants: (r) => (r.every((s) => (s.player.ht ?? 0) >= 84) ? null : "someone under 7'0\""),
  ringless: (r) => (r.every((s) => s.player.rings === 0) ? null : `ring winners: ${names(r.filter((s) => s.player.rings))}`),
  undrafted: (r) => (r.every((s) => s.player.undrafted === true) ? null : "unverified undrafted status"),
  "last-dance": (r) => (r.every((s) => s.player.careerStatus === "retired" && s.player.finalSeason === s.season) ? null : "non-final season"),
  "east-vs-west-east": (r) => (r.every((s) => s.conf === "East") ? null : "a West stint"),
};
for (const [id, check] of Object.entries(sem)) {
  const r = defaults.get(id);
  if (!r) {
    fail(`semantic check: no default roster for ${id}`);
    continue;
  }
  const msg = check(r);
  if (msg) fail(`semantics ${id}: ${msg}`);
}

// explanation sanity
const bos = challengeById("franchise-bos")!;
const input: GenerateInput = { rules: bos.rules, objective: bos.objective, size: bos.size };
const res = generate(input, U);
const ex = explain(res.roster, res, input, U, 3, 0);
if (ex.length !== 1 || ex[0].rank === 0) fail("explain(only=0) did not return a ranked explanation");
else console.log(`explain BOS[0]: ${ex[0].reason}`);

// 6. credibility anchors: the headline franchise rosters must pass a fan's sniff test. These guard the
//    greatness formula (pipeline/build.py) against sinking pre-1974 greats whose defense the box score missed.
const starters = (id: string) => {
  const r = defaults.get(id) ?? [];
  return new Set(r.slice(0, 5).map((s) => s.player.name));
};
const rosterIdx = (id: string, name: string) => (defaults.get(id) ?? []).findIndex((s) => s.player.name === name);
const anchors: [string, string[]][] = [
  ["franchise-bos", ["Bill Russell", "Larry Bird", "Bob Cousy"]],
  ["franchise-lal", ["Kareem Abdul-Jabbar", "Magic Johnson", "Shaquille O'Neal"]],
  ["franchise-chi", ["Michael Jordan"]],
  ["franchise-phi", ["Wilt Chamberlain"]],
];
for (const [id, names] of anchors) {
  const st = starters(id);
  for (const n of names) if (!st.has(n)) fail(`anchor ${id}: ${n} is not a starter (starters: ${[...st].join(", ")})`);
}
const it = rosterIdx("franchise-bos", "Isaiah Thomas");
const cousy = rosterIdx("franchise-bos", "Bob Cousy");
if (cousy < 0 || (it >= 0 && it < cousy)) fail("anchor franchise-bos: Isaiah Thomas ranks ahead of Bob Cousy");
console.log(`anchors: BOS starters ${[...starters("franchise-bos")].join(", ")} · LAL starters ${[...starters("franchise-lal")].join(", ")}`);

// 7. the Daily Cup: pool.json matches the data, every day's field and bracket is a valid knockout on a timetable
//    with no dead air, each game's logs add up, every game has a story and a pacing map, results are deterministic
{
  const text = readFileSync(new URL("../public/data/universe.json", import.meta.url), "utf8");
  const def = JSON.parse(readFileSync(new URL("../public/data/pool.json", import.meta.url), "utf8")) as LeagueDef;
  if (def.dataVersion !== fingerprint(text)) fail("pool.json is stale: run `npx tsx scripts/export-league.ts`");
  const L = makeLeague(def, U);
  if (new Set(def.teams.map((t) => t.id)).size !== def.teams.length) fail("pool: duplicate team ids");
  if (new Set(def.teams.map((t) => t.short)).size !== def.teams.length) fail("pool: two teams share a short name");
  for (const t of def.teams) {
    if (L.rosters.get(t.id)!.length !== t.roster.length) fail(`pool ${t.id}: roster ids missing from the data`);
    if (t.roster.length < MIN_ROSTER) fail(`pool ${t.id}: only ${t.roster.length} players`);
    if (!t.short || !t.name || !/^#[0-9a-f]{6}$/i.test(t.c1)) fail(`pool ${t.id}: bad name or color`);
    if (t.kind === "themed" && !t.about) fail(`pool ${t.id}: a themed team with no line on what it is`);
  }
  // artwork: every entry is a team in the pool, and every picture it names is on disk
  {
    const artFile = new URL("../public/data/art.json", import.meta.url);
    if (existsSync(artFile)) {
      const art = JSON.parse(readFileSync(artFile, "utf8")) as { teams: Record<string, { hero?: string; closing?: string }> };
      for (const [id, a] of Object.entries(art.teams)) {
        if (!L.teamById.get(id)?.real) fail(`art.json ${id}: not a real team in the pool`);
        for (const p of [a.hero, a.closing]) if (p && !existsSync(new URL(`../public${p}`, import.meta.url))) fail(`art.json ${id}: ${p} is missing`);
      }
    }
  }
  const kinds: Record<string, number> = {};
  const angles: Record<string, number> = {};
  /** generated prose must never show a missing value */
  const broken = (text: string) => /undefined|NaN|null|\bInfinity\b|\[object/.test(text);
  const lengths: number[] = [];
  const reels: number[] = [];
  const cards: number[] = [];
  let momentCount = 0;
  let holds = 0, upsets = 0, played = 0;
  const DAYS = 14;
  for (let day = 0; day < DAYS; day++) {
    const T = cup(L, day);
    const tag = `cup ${day} (${T.theme.id})`;
    const n = T.seeds.length;
    if (new Set(T.seeds).size !== n || n < 64 || n > SLOTS) fail(`${tag}: field of ${n} (${new Set(T.seeds).size} distinct)`);
    if (T.theme.kind && T.seeds.some((id) => L.teamById.get(id)!.kind !== T.theme.kind)) fail(`${tag}: a team of the wrong kind is in the field`);
    if (T.theme.id === "open") {
      for (let d = day - 6; d < day; d++) if (!T.seeds.includes(cup(L, d).champion)) fail(`${tag}: the champion of day ${d} is missing`);
      if (def.teams.filter((t) => t.kind === "franchise").some((t) => !T.seeds.includes(t.id))) fail(`${tag}: an all-time franchise is missing`);
    }
    if (T.games.length !== n - 1) fail(`${tag}: ${T.games.length} games for ${n} teams`);
    if (gamesIn(def, day) !== T.games.length) fail(`${tag}: the tally expects ${gamesIn(def, day)} games, the cup has ${T.games.length}`);
    // the running tally is the finished games of every cup so far, at any moment of the day
    for (const at of [T.start, T.start + 1, T.games[0].end - 1, T.games[0].end, T.start + 0.4321 * DAY_MS, T.games[T.games.length - 1].end, T.start + DAY_MS - 1]) {
      let want = 0;
      for (let d = 0; d <= day; d++) want += cup(L, d).games.filter((g) => g.end <= at).length;
      if (gamesPlayed(def, at) !== want) fail(`${tag}: the tally reads ${gamesPlayed(def, at)} at ${new Date(at).toISOString()}, ${want} games have finished`);
    }
    const losers = new Set(T.games.map((g) => g.loser));
    if (losers.size !== n - 1 || losers.has(T.champion)) fail(`${tag}: ${losers.size} eliminated teams, champion ${T.champion}`);
    if (T.games[0].tip !== T.start || T.games[T.games.length - 1].end > T.start + DAY_MS || T.games[T.games.length - 1].round !== ROUNDS - 1) fail(`${tag}: the day does not open with a tip-off and close with the final`);
    T.games.forEach((g, i) => {
      // a tie is one game on the higher seed's court
      if (g.homeSeed >= g.awaySeed) fail(`${g.id}: the lower seed is at home`);
      if (i > 0 && (g.tip < T.games[i - 1].end || Math.abs(g.tip - T.games[i - 1].tip - T.slot) > 2)) fail(`${g.id}: tip-offs are not evenly spaced`);
      if (g.end - g.tip < 5 * 60_000 || g.end - g.tip > 15 * 60_000) fail(`${g.id}: live for ${Math.round((g.end - g.tip) / 60_000)} minutes`);
      // nothing about a game is known before its feeders finish, and everything once they have
      if (g.round > 0 && T.rounds[g.round - 1][2 * g.match] && T.rounds[g.round - 1][2 * g.match + 1] && matchupKnown(T, g, T.start)) fail(`${g.id}: matchup known before the cup starts`);
      const [a, b] = entrants(T, g.round, g.match, g.tip);
      if (new Set([a, b]).size !== 2 || !a || !b || ![a, b].includes(g.home) || ![a, b].includes(g.away)) fail(`${g.id}: entrants at tip-off are ${a} and ${b}`);
      const ev = g.result.events;
      const last = ev[ev.length - 1];
      if (!last || last.home !== g.homeScore || last.away !== g.awayScore) fail(`${g.id}: scoring log ends ${last?.home}-${last?.away}, score is ${g.homeScore}-${g.awayScore}`);
      // the full play log: every play in order, adding up to the score and to the box score's shots
      const plays = g.result.plays;
      let ph = 0, pa = 0, shots = 0;
      plays.forEach((q, k) => {
        if (q.side === 0) ph += q.pts; else pa += q.pts;
        if (q.home !== ph || q.away !== pa) fail(`${g.id}: play log running score wrong at ${k}`);
        if (k > 0 && q.t < plays[k - 1].t) fail(`${g.id}: plays out of order at ${k}`);
        if (q.kind !== "ft" && q.kind !== "tov") shots++;
        if (q.seg < 0 || q.seg >= g.result.fives[0].length || q.slot < 0 || q.slot > 4) fail(`${g.id}: play ${k} has seg ${q.seg}, slot ${q.slot}`);
      });
      const fga = [...g.result.boxA, ...g.result.boxB].reduce((t, x) => t + x.fga, 0);
      if (ph !== g.homeScore || pa !== g.awayScore || shots !== fga) fail(`${g.id}: play log gives ${ph}-${pa} on ${shots} shots, box score ${g.homeScore}-${g.awayScore} on ${fga}`);
      // the box score page: players' points add up to the score, and in regulation the five on the floor share every
      // point, so a side's plus-minus sums to five times its margin (overtime is played by the closing five, unscored)
      const S = gameStats(L, g);
      for (const [t, own, opp] of [[S.home, g.homeScore, g.awayScore], [S.away, g.awayScore, g.homeScore]] as const) {
        const pts = t.lines.reduce((a, x) => a + x.pts, 0);
        if (pts !== own) fail(`${g.id}: box score points ${pts}, score ${own}`);
        const pm = t.lines.reduce((a, x) => a + (x.pm ?? 0), 0);
        if (!g.result.overtimes && pm !== 5 * (own - opp)) fail(`${g.id}: plus-minus sums to ${pm}, margin ${own - opp}`);
        if (t.oreb > t.reb || t.second > own || t.bench > own || t.offTov > own) fail(`${g.id}: impossible team stats`);
        if (t.lines.length + t.dnp.length !== L.rosters.get(t.id)!.length) fail(`${g.id}: box score does not list the whole roster`);
      }
      const f = feature(L, g, true);
      angles[f.kicker] = (angles[f.kicker] ?? 0) + 1;
      if (f.stars.length !== 3 || f.callouts.length < 2 || f.paragraphs.length < 2) fail(`${g.id}: thin game story`);
      if (broken([...recap(L, g), f.headline, f.dek, ...f.paragraphs, ...f.callouts.map((c) => c.big + c.small)].join(" "))) fail(`${g.id}: broken text in the recap or game story`);
      // stories and pacing are checked on a sample: later rounds, and every eighth game of the first round
      if (g.round === 0 && g.match % 8) return;
      const tl = timeline(L, g);
      // the live box score at the final whistle is the final score, and part-way it is the score at that play
      const full = liveBox(L, g, plays.length), half = liveBox(L, g, plays.length >> 1);
      if (full.home.pts !== g.homeScore || full.away.pts !== g.awayScore) fail(`${g.id}: live box score ends ${full.away.pts}-${full.home.pts}, not the final`);
      const mid = plays[(plays.length >> 1) - 1];
      if (half.home.pts !== mid.home || half.away.pts !== mid.away) fail(`${g.id}: live box score is off the score at the half-way play`);
      if (full.home.lines.filter((l) => l.on).length !== 5 || half.away.lines.filter((l) => l.on).length !== 5) fail(`${g.id}: live box score does not have five on the floor`);
      // the running call: newest first, never more than asked for, and no broken text in it
      for (const every of [true, false]) {
        const call = callLines(L, g, tl, plays.length, every, 7);
        if (!call.length || call.length > 7 || call.some((l, i) => i > 0 && l.k >= call[i - 1].k)) fail(`${g.id}: the call is empty, too long or out of order`);
        if (broken(call.map((l) => `${l.text} ${l.state} ${l.say}`).join(" "))) fail(`${g.id}: broken text in the call`);
      }
      if (callLines(L, g, tl, 0, true).length) fail(`${g.id}: the call has lines before the first play`);
      if (tl.total < 39_000 || tl.total > 151_000) fail(`${g.id}: playback lasts ${Math.round(tl.total / 1000)}s`);
      tl.points.forEach(([m, sec], k) => {
        if (k > 0 && (m < tl.points[k - 1][0] || sec < tl.points[k - 1][1])) fail(`${g.id}: pacing goes backwards at ${k}`);
      });
      if (tl.playMs.length !== plays.length || tl.playMs.some((m, k) => k > 0 && m < tl.playMs[k - 1])) fail(`${g.id}: play times are not in order`);
      if (at(tl, tl.total).t !== 2880 + g.result.overtimes * 300 || at(tl, 0).t !== 0) fail(`${g.id}: pacing does not span the game`);
      // seeking: the playback position of a game second leads back to that second
      for (const sec of [1, 700, 1440.5, 2500, 2879]) {
        if (Math.abs(at(tl, msAt(tl, sec)).t - sec) > 0.01) fail(`${g.id}: seeking to ${sec}s lands on ${at(tl, msAt(tl, sec)).t}`);
      }
      // moments: in order, inside the game, a watchable number, and the same every time
      const ms = moments(L, g);
      if (ms.length < 3 || ms.length > 16) fail(`${g.id}: ${ms.length} moments`);
      ms.forEach((m, k) => {
        if (m.play < 0 || m.play >= plays.length || m.t < 0 || m.t > 2880 + g.result.overtimes * 300) fail(`${g.id}: moment ${k} is outside the game`);
        if (k > 0 && m.play < ms[k - 1].play) fail(`${g.id}: moments out of order at ${k}`);
        if (!m.title || /undefined|NaN|null/.test(m.title + m.sub)) fail(`${g.id}: bad moment: ${m.title} / ${m.sub}`);
      });
      if (tl.moments.length !== ms.length || tl.moments.some((m, k) => m.until <= m.ms || (k > 0 && m.ms < tl.moments[k - 1].ms))) fail(`${g.id}: moments are not placed in order`);
      // the shot chart: a spot for every shot from the field, on the right side of the three-point line
      const spots = shotSpots(g);
      if (spots.length !== plays.length || spots.filter(Boolean).length !== shots) fail(`${g.id}: ${spots.filter(Boolean).length} shot spots for ${shots} shots`);
      spots.forEach((sp, k) => {
        if (!sp) return;
        const q = plays[k];
        const d = Math.hypot(sp.x - HOOP.x, sp.y - HOOP.y);
        const outside = d > ARC_R || sp.x < 30 || sp.x > 470;
        if (sp.x < 0 || sp.x > 500 || sp.y < 0 || sp.y > COURT_DEPTH) fail(`${g.id}: shot ${k} is off the court`);
        if (sp.three !== (q.kind === "three" || q.kind === "miss3") || sp.made !== q.pts > 0 || sp.side !== q.side) fail(`${g.id}: shot ${k} does not match its play`);
        if (sp.three !== outside) fail(`${g.id}: shot ${k} is a ${sp.three ? "three inside" : "two outside"} the line (${Math.round(sp.x)}, ${Math.round(sp.y)})`);
      });
      // the court (lib/choreo.ts): ten players and a ball, always on the floor, the same every time; when a
      // shot lands its shooter is on its spot and the ball is at the rim he shoots at
      const fives = lineupsOf(g.result, L.rosters.get(g.home)!, L.rosters.get(g.away)!);
      const ch = choreo(g, fives);
      for (const scale of [watchScale(tl), watchScale(tl) / 4]) {
        for (let i = 0; i <= 60; i++) {
          const sc = sceneAt(ch, tl, (tl.total * i) / 60, scale);
          const off = [...sc.pos, ...(sc.ball.show ? [sc.ball] : [])].find((q) => !(q.x >= 0 && q.x <= COURT_W && q.y >= 0 && q.y <= COURT_H));
          if (sc.pos.length !== 10 || off) fail(`${g.id}: the court has someone off the floor ${Math.round((tl.total * i) / 60)}ms in`);
          if (!(sc.ball.h >= 0 && sc.ball.h <= 1.2)) fail(`${g.id}: the ball is at height ${sc.ball.h}`);
        }
      }
      if (JSON.stringify(sceneAt(ch, tl, tl.total / 3, 6)) !== JSON.stringify(sceneAt(choreo(g, fives), tl, tl.total / 3, 6))) fail(`${g.id}: the court is not the same twice`);
      for (let k = 3; k < plays.length; k += 17) {
        const q = plays[k], sp = spots[k];
        const sc = sceneAt(ch, tl, tl.playMs[k] - 0.001, watchScale(tl));
        if (sc.n > k || sc.seg !== q.seg) fail(`${g.id}: the court is on the wrong play at ${k}`);
        if (k > 0 && tl.playMs[k] === tl.playMs[k - 1]) continue;
        if (!sp) continue;
        const want = toFull(q.side, sp.x, sp.y), who = sc.pos[marker(q.side, q.slot)], rim = rimOf(q.side);
        if (Math.hypot(who.x - want.x, who.y - want.y) > 16) fail(`${g.id}: the shooter of play ${k} is ${Math.round(Math.hypot(who.x - want.x, who.y - want.y))} units from the shot`);
        if (Math.hypot(sc.ball.x - rim.x, sc.ball.y - rim.y) > 6) fail(`${g.id}: the ball of play ${k} is not at the rim as it lands`);
        if ((rim.x < COURT_W / 2) !== (q.side === 1)) fail(`${g.id}: play ${k} is at the wrong end`);
      }
      // the highlights reel: a few clips inside the game, in order, short enough for the break
      const clips = highlights(L, g), reel = reelMs(tl, clips, watchScale(tl));
      if (clips.length < 1 || clips.length > 5 || reel > 45_000) fail(`${g.id}: ${clips.length} highlight clips lasting ${Math.round(reel / 1000)}s`);
      clips.forEach((c, k) => {
        if (c.first < 0 || c.last >= plays.length || c.first > c.last || (k > 0 && c.last <= clips[k - 1].last)) fail(`${g.id}: highlight clip ${k} is out of place`);
        if (!c.title || /undefined|NaN|null/.test(c.title + c.sub)) fail(`${g.id}: bad highlight: ${c.title} / ${c.sub}`);
      });
      const first = highlightAt(tl, clips, 0, watchScale(tl)), end = highlightAt(tl, clips, reel - 1, watchScale(tl));
      if (!first || first.clip !== 0 || !end || end.clip !== clips.length - 1 || end.ms > tl.total || highlightAt(tl, clips, reel + 1, watchScale(tl))) fail(`${g.id}: the highlights reel does not run from its first clip to its last`);
      // the play cards (lib/feature.ts): scoring plays only, in order, far enough apart to read, the last basket among them
      for (const gap of [2000, 330]) {
        const feat = featured(L, g, tl, gap);
        const lastBasket = plays.reduce((m, q, k) => (q.pts > 0 ? k : m), -1);
        if (feat.length < 8 || feat[feat.length - 1] !== lastBasket) fail(`${g.id}: ${feat.length} play cards, ending on play ${feat[feat.length - 1]} of ${lastBasket}`);
        feat.forEach((k, i) => {
          if (plays[k].pts === 0) fail(`${g.id}: a play card for play ${k}, which did not score`);
          if (i > 0 && (k <= feat[i - 1] || tl.playMs[k] - tl.playMs[feat[i - 1]] < gap)) fail(`${g.id}: play cards ${i - 1} and ${i} are too close`);
        });
        if (featuredAt(feat, 0) !== -1 || featuredAt(feat, plays.length) !== lastBasket || featuredAt(feat, feat[0] + 1) !== feat[0] || featuredAt(feat, feat[0]) !== -1) fail(`${g.id}: the play card on show is wrong`);
        if (gap === 2000) cards.push(feat.length);
      }
      reels.push(reel / 1000);
      momentCount += ms.length;
      lengths.push(tl.total / 1000);
      holds += tl.holds.length;
      const st = story(L, g);
      if (!st.headline || st.sentences.length < 2 || /undefined|NaN|null/.test(st.headline + st.sentences.join(" "))) fail(`${g.id}: bad story: ${st.headline}`);
      if (st.span[0] < 0 || st.span[1] <= st.span[0]) fail(`${g.id}: bad turning-point span ${st.span}`);
      kinds[st.kind] = (kinds[st.kind] ?? 0) + 1;
    });
    played += T.games.length;
    upsets += T.games.filter((g) => g.winner === g.away).length;
    // no dead air: at any moment there is a live game, or the next one is under a third of a slot away
    for (let k = 0; k < 200; k++) {
      const now = T.start + ((k + 0.37) / 200) * DAY_MS;
      const f = floor(T, now);
      if (!f.live && (!f.next ? now < T.games[T.games.length - 1].end : f.next.tip - now > T.slot / 3)) fail(`${tag}: nothing on the floor ${Math.round((now - T.start) / 60_000)} minutes in`);
      if (f.live && (now < f.live.tip || now >= f.live.end)) fail(`${tag}: floor() reports a game live outside its window`);
    }
    if (dayAt(def, T.start) !== day || dayAt(def, T.start + DAY_MS - 1) !== day || themeOf(day).id !== T.theme.id) fail(`${tag}: the clock maps its day to another cup`);
  }
  const sig = (T: ReturnType<typeof cup>) => T.games.map((g) => `${g.id}:${g.home}-${g.away}:${g.homeScore}-${g.awayScore}:${g.result.events.length}`).join();
  if (sig(cup(makeLeague(def, U), 3)) !== sig(cup(L, 3))) fail("cup results are not deterministic");
  if (sig(cup(L, 0)) === sig(cup(L, 3))) fail("the same theme produced the same cup on two different days");
  // an exhibition: a guest roster (here one that shares players with its opponent) against a champion
  {
    const champ = cup(L, 0).champion;
    const guest = withGuest(L, "Smoke Test Five", L.rosters.get(champ)!.slice(0, 5));
    if (L.teams.length !== def.teams.length || guest.teams.length !== def.teams.length + 1) fail("withGuest must not change the league it was given");
    const a = exhibition(guest, champ, GUEST_ID, 7), b = exhibition(guest, champ, GUEST_ID, 7), c = exhibition(guest, champ, GUEST_ID, 8);
    if (a.homeScore !== b.homeScore || a.awayScore !== b.awayScore) fail("exhibition: the same seed gave two different games");
    if (a.result.events.length === c.result.events.length && a.homeScore === c.homeScore && a.awayScore === c.awayScore) fail("exhibition: a new seed gave the same game");
    const st = story(guest, a);
    if (nickname(guest, GUEST_ID) !== "Challengers" || /undefined|NaN|null/.test(st.headline + st.sentences.join(" "))) fail(`exhibition: bad story: ${st.headline}`);
    // the wildcard: the guest takes one seed's place, and only games on its path can differ from the shared cup
    // a cup computed from a league that has a guest in it is still the shared cup (day 20 is an Open Cup, not yet cached)
    if (cup(guest, 20).seeds.includes(GUEST_ID) || cup(L, 20).seeds.includes(GUEST_ID)) fail("wildcard: the guest leaked into the shared Open Cup");
    for (const seed of [null, 100]) {
      const shared = cup(L, 4);
      const W = wildcardCup(guest, 4, seed);
      if (W.seeds.filter((id) => id === GUEST_ID).length !== 1) fail("wildcard: the guest is in the field more than once");
      const at = W.wildcard!.seed;
      if (W.seeds[at - 1] !== GUEST_ID || W.games.length !== shared.games.length) fail(`wildcard: seed ${at} is ${W.seeds[at - 1]}, ${W.games.length} games`);
      const replaced = shared.seeds[at - 1];
      let onPath = 0;
      W.games.forEach((g, k) => {
        const s = shared.games[k];
        if (g.id !== s.id || g.tip !== s.tip || g.end !== s.end) fail(`wildcard: game ${g.id} moved`);
        const mine = g.home === GUEST_ID || g.away === GUEST_ID;
        if (mine) onPath++;
        // a game differs only if the wildcard, or the team it replaced, is in it or fed it
        if (!mine && s.home !== replaced && s.away !== replaced && (g.home !== s.home || g.away !== s.away) && onPath === 0) fail(`wildcard: ${g.id} changed off the wildcard's path`);
      });
      if (onPath < 1) fail("wildcard: the guest never plays");
    }
    const slot = wildcardSlot(L, cup(L, 4).start + 3_600_000);
    if (slot.day !== 4 || !slot.seed) fail("wildcard: an entry an hour into the day should go into today's cup");
    if (wildcardSlot(L, cup(L, 4).start + 20 * 3_600_000).day !== 5) fail("wildcard: a late entry should go into tomorrow's cup");
  }
  const champs = Array.from({ length: DAYS }, (_, i) => `${cup(L, i).theme.id === "open" ? "OPEN " : ""}${nickname(L, cup(L, i).champion)} (${cup(L, i).seedOf.get(cup(L, i).champion)})`);
  console.log(`cups: ${played} games in ${DAYS} days · lower seed won ${((100 * upsets) / played).toFixed(0)}% · champions (seed): ${champs.join(" · ")}`);
  lengths.sort((x, y) => x - y);
  reels.sort((x, y) => x - y);
  cards.sort((x, y) => x - y);
  console.log(`play cards in a cut replay: ${cards[0]} fewest · ${cards[cards.length >> 1]} median · ${cards[cards.length - 1]} most`);
  console.log(`highlights: ${Math.round(reels[0])}s shortest reel · ${Math.round(reels[reels.length >> 1])}s median · ${Math.round(reels[reels.length - 1])}s longest`);
  console.log(`playback: ${Math.round(lengths[0])}s shortest · ${Math.round(lengths[lengths.length >> 1])}s median · ${Math.round(lengths[lengths.length - 1])}s longest · ${(holds / lengths.length).toFixed(1)} held shots a game`);
  console.log(`moments: ${(momentCount / lengths.length).toFixed(1)} a game`);
  // win probability: even at the tip between equals, rising with the margin, settled at the end
  if (Math.abs(winProb(0, 2880, 0) - 0.5) > 1e-6) fail(`win probability: equal teams at tip-off are ${winProb(0, 2880, 0)}`);
  if (winProb(10, 0, 0) !== 1 || winProb(-1, 0, 5) !== 0 || winProb(0, 0, 5) !== 0.5) fail("win probability: a finished game is not settled");
  for (let m = -30; m < 30; m++) if (winProb(m + 1, 600, 2) <= winProb(m, 600, 2) && winProb(m, 600, 2) < 1) fail(`win probability: not rising with the margin at ${m}`);
  if (!(winProb(0, 2880, 15) > 0.85 && winProb(0, 2880, -15) < 0.15)) fail("win probability: the forecast margin does not move the tip-off estimate");
  // from tip-off the live number must be the forecast: a 6-point favorite with a 12-point spread is phi(0.5)
  if (Math.abs(winProb(0, 2880, 6, 12) - 0.6915) > 1e-3) fail(`win probability: tip-off does not reproduce the forecast (${winProb(0, 2880, 6, 12)})`);
  if (Math.abs(bestOfSeven(0.5) - 0.5) > 1e-9 || !(bestOfSeven(0.6) > 0.7 && bestOfSeven(0.6) < 0.72)) fail("forecast: best-of-seven arithmetic");
  console.log(`stories: ${Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join(" · ")}`);
  console.log(`game story angles: ${Object.entries(angles).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ")}`);

  // team scouting reports: every ladder team, ranks in range, the rotation fills 240 minutes, no broken text
  const order = ladderOrder(L);
  // every pool team has a measured strength, and the rungs are in that order
  if (def.teams.some((t) => !Number.isFinite(t.power) || !t.sim || !(t.sim.win >= 0 && t.sim.win <= 1) || !Number.isFinite(t.sim.off) || !Number.isFinite(t.sim.def))) fail("pool: a team has no measured strength; rerun scripts/export-league.ts");
  if (order.some((t, i) => i > 0 && t.power! > order[i - 1].power!)) fail("ladder: the rungs are not in order of strength");
  // strength reads against an average real team: the real teams' numbers sit level with their real net ratings
  const realTeams = def.teams.filter((t) => t.kind === "season" && t.real);
  if (Math.abs(realTeams.reduce((s, t) => s + (t.power! - t.real!.net), 0) / realTeams.length) > 0.15) fail("pool: strength is not set level with the real teams' net ratings");
  for (const t of order) {
    const sc = scoutTeam(L, order, t.id);
    // the report as a page (components/scoutsheet.tsx): complete, and no broken text in any line of it
    const sh = sc.sheet;
    const lines = [sh.subtitle, sh.headline, ...sh.lead, ...sh.sections.flatMap((s) => [s.title, s.body]), ...sh.glance.flatMap((g) => [g.title, g.sub]), sh.takeaways.strength, sh.takeaways.question, sh.takeaways.risk, sh.love.note, sh.series, sh.verdict ?? sc.verdict];
    if (sh.glance.length !== 3 || sh.sections.length < 3 || sh.love.five.length !== 5 || sh.look.names.length !== 5 || sh.look.to.some((i) => i === sh.look.from)) fail(`scout ${t.id}: the sheet is incomplete`);
    if (lines.some((x) => !x || broken(x) || /undefined|NaN|null| {2}/.test(x))) fail(`scout ${t.id}: broken text on the sheet: ${lines.find((x) => !x || broken(x) || /undefined|NaN|null| {2}/.test(x))}`);
    // a real team is written up from its season: its record leads
    if (t.real && !sh.lead[0].includes(`${t.real.w}–${t.real.l}`)) fail(`scout ${t.id}: a real team's report does not open on its record`);
    if (sc.dims.some((d) => d.rank < 1 || d.rank > order.length)) fail(`scout ${t.id}: a rank out of range`);
    const mins = sc.rotation.reduce((a, r) => a + r.min, 0);
    if (mins !== 240) fail(`scout ${t.id}: the rotation plays ${mins} minutes`);
    const shots = sc.rotation.reduce((a, r) => a + r.shots, 0);
    if (Math.abs(shots - 1) > 1e-6) fail(`scout ${t.id}: shot shares add to ${shots}`);
    if (!sc.strengths.length || !sc.beat.length) fail(`scout ${t.id}: no strengths or no way to beat it`);
    if (broken([sc.verdict, ...sc.strengths, ...sc.weaknesses, ...sc.beat].join(" "))) fail(`scout ${t.id}: broken text`);
  }
  console.log(`scouting: ${order.length} teams`);
}

// 8. share links: every challenge's rules survive the round trip; malformed rules are rejected, not crashed on
{
  for (const c of CHALLENGES) if (!isRuleSet(c.rules)) fail(`share: ${c.id} rules fail isRuleSet`);
  const base = { v: 1 as const, c: null, o: "overall" as const, n: 5, ids: [] as string[] };
  const ok = decodeRoster(encodeRoster({ ...base, r: challengeById("franchise-bos")!.rules, name: "All-Time Knicks" }));
  if (!ok || ok.name !== "All-Time Knicks") fail("share: valid link did not decode");
  const bad = [{ candidate: [{ kind: "anyOf" }], roster: [], prefer: [] }, { candidate: [{ kind: "not" }], roster: [], prefer: [] },
    { candidate: [], roster: [{ kind: "minWith", n: 2 }], prefer: [] }, { candidate: [], roster: [], prefer: [{ weight: 5 }] },
    { candidate: [{ kind: "stat", stat: "nope" }], roster: [], prefer: [] }];
  for (const r of bad) if (decodeRoster(encodeRoster({ ...base, r } as never))) fail(`share: malformed rules accepted: ${JSON.stringify(r)}`);
}

// 9. the Ladder: this browser's team among the pool (lib/ladder.ts)
{
  const def = JSON.parse(readFileSync(new URL("../public/data/pool.json", import.meta.url), "utf8")) as LeagueDef;
  const L = makeLeague(def, U);
  const order = ladderOrder(L);
  const N = order.length;
  const t0 = Date.parse(def.epoch) + 3 * DAY_MS + 3_600_000;
  const shareOf = (ids: string[], name: string) =>
    encodeRoster({ v: 1, c: null, o: "greatness", n: 12, ids, name, r: { candidate: [], roster: [{ kind: "uniquePlayer" }], prefer: [] } });
  const allTime = shareOf(generate({ rules: { candidate: [], roster: [{ kind: "uniquePlayer" }], prefer: [] }, objective: "greatness", size: 12 }, U).roster.map((s) => s.id), "All-Time Twelve");
  // the middle rung's roster as a Lab team. A Lab roster has no anchor (lib/anchor.ts), so the rung is taken from the
  // nearest team that has none either: a real team's own players, without its anchor, are not as good as its rung.
  const midAt = [...order.keys()].filter((i) => order[i].edge == null).sort((a, b) => Math.abs(a - (N >> 1)) - Math.abs(b - (N >> 1)))[0];
  const middling = shareOf(order[midAt].roster, "Middling");
  // the strongest twelve the Lab can build is the one picked for overall rating: the engine plays on ratings, not on
  // greatness, and the greatness twelve is only about level with the tenth rung
  const strongest = shareOf(generate({ rules: { candidate: [], roster: [{ kind: "uniquePlayer" }], prefer: [] }, objective: "overall", size: 12 }, U).roster.map((s) => s.id), "Strongest Twelve");

  // search (lib/search.ts): the team meant comes first, every word is accounted for, small slips are forgiven
  {
    const ix = buildIndex(order, (id) => L.rosters.get(id)!.map((p) => p.player.name));
    const top = (q: string) => search(ix, q)[0]?.id;
    const all = (q: string) => search(ix, q);
    for (const [q, want] of [["96 bulls", "S:1996:CHI"], ["1996 bulls", "S:1996:CHI"], ["’96 Bulls", "S:1996:CHI"], ["80s celtics", "D:BOS:1980"], ["all time lakers", "F:LAL"], ["duke", "C:Duke"], ["celtcs 08", "S:2008:BOS"], ["sixers 83", "S:1983:PHI"]] as const) {
      if (def.teams.some((t) => t.id === want) && top(q) !== want) fail(`search: "${q}" gives ${top(q)}, not ${want}`);
    }
    if (all("96 bulls").length !== 1) fail(`search: "96 bulls" finds ${all("96 bulls").length} teams`);
    if (all("").length || all("zzzzqq").length || all("bulls zzzzqq").length) fail("search: something was found for nothing");
    const mj = all("michael jordan");
    if (!mj.length || mj.slice(0, 5).some((h) => !h.who.includes("Michael Jordan") || !L.rosters.get(h.id)!.some((p) => p.player.name === "Michael Jordan"))) fail("search: michael jordan does not lead with his teams");
    const magic = all("magic johnson")[0];
    if (!magic || !magic.who.includes("Magic Johnson")) fail(`search: "magic johnson" leads with ${magic?.id} (${magic?.who.join(", ")})`);
    if (all("jokic").length === 0 || all("JOKIĆ").length !== all("jokic").length) fail("search: accents or case change the result");
    const pair = all("jordan pippen");
    if (!pair.length || pair.some((h) => !["Jordan", "Pippen"].every((n) => L.rosters.get(h.id)!.some((p) => p.player.name.endsWith(n))))) fail("search: jordan pippen finds a team without both");
    const bulls = all("bulls");
    if (bulls.some((h, i) => i > 0 && h.score > bulls[i - 1].score)) fail("search: results are not best first");
    console.log(`search: "bulls" ${bulls.length} teams · "michael jordan" ${mj.length} · "96 bulls" → ${L.teamById.get(top("96 bulls")!)?.short}`);
  }

  // the timetable
  for (let k = 0; k < 40; k++) {
    if (slotTip(def, k + 1) - slotTip(def, k) !== DAY_MS / SCHEDULED_PER_DAY) fail(`ladder: slot ${k} is not evenly spaced`);
    if (slotAfter(def, slotTip(def, k)) !== k + 1 || slotAfter(def, slotTip(def, k) - 1) !== k) fail(`ladder: slotAfter is wrong around slot ${k}`);
  }

  /** `days` on the ladder, looked at every `step` ms; `calls` uses the daily allowance on the furthest team on offer. */
  const run = (share: string, name: string, days: number, step: number, calls: boolean) => {
    let s: LadderState = newTeam(def, N, share, name, t0);
    const GL = ladderLeague(L, s)!;
    const byDay: number[] = [];
    let seed = 1;
    for (let now = t0; now <= t0 + days * DAY_MS; now += step) {
      s = settle(GL, order, s, now);
      if (settle(GL, order, s, now) !== s) fail("ladder: settling twice changed the state");
      const day = dayAt(def, now);
      while (calls && !liveGame(GL, order, s, now) && callsLeft(s, day) > 0 && callOptions(order, s).length) {
        const opts = callOptions(order, s);
        const next = callGame(GL, order, s, opts[opts.length - 1].idx, seed++, now, day);
        if (!next) { fail("ladder: a call within the allowance was refused"); break; }
        s = next;
      }
      if (calls && callsLeft(s, day) === 0 && callOptions(order, s).length && callGame(GL, order, s, callOptions(order, s)[0].idx, seed, now, day)) fail("ladder: a call beyond the allowance was played");
      if (s.pos < 0 || s.pos > N || s.best > s.pos + 1) fail(`ladder: position ${s.pos} out of range (best ${s.best})`);
      byDay[Math.floor((now - t0) / DAY_MS)] = s.pos + 1;
    }
    return { s, GL, byDay };
  };

  const hourly = run(middling, "Middling", 6, 3_600_000, false);
  const once = settle(hourly.GL, order, newTeam(def, N, middling, "Middling", t0), t0 + 6 * DAY_MS);
  if (JSON.stringify(once) !== JSON.stringify(hourly.s)) fail("ladder: settling hour by hour and settling once disagree");
  if (hourly.s.w + hourly.s.l !== 6 * SCHEDULED_PER_DAY || hourly.s.log.length !== hourly.s.w + hourly.s.l) fail(`ladder: ${hourly.s.w + hourly.s.l} scheduled games in 6 days`);
  if (!isLadderState(JSON.parse(JSON.stringify(hourly.s))) || !isLadderState(null) || isLadderState({ ...hourly.s, v: 0 })) fail("ladder: the stored-state check is wrong");
  for (const e of hourly.s.log) {
    if (e.t !== slotEnd(def, Number(e.id.slice(2))) || (e.won ? e.to > e.from : e.to < e.from)) fail(`ladder: bad log entry ${e.id}`);
    const again = replayGame(L, hourly.s, e);
    if (!again || (e.home ? again.g.homeScore : again.g.awayScore) !== e.us || (again.g.winner === GUEST_ID) !== e.won || again.g.end - again.g.tip !== LIVE_MS) fail(`ladder: replay of ${e.id} differs from the log`);
  }
  // the record book agrees with the log, and the cup's record book only counts finished games
  {
    const { s } = hourly, book = bookOf(s);
    const max = (f: (e: (typeof s.log)[number]) => number) => Math.max(...s.log.map(f));
    if (book.marks.team?.v !== max((e) => e.us)) fail(`record book: team points ${book.marks.team?.v}, log says ${max((e) => e.us)}`);
    if ((book.marks.margin?.v ?? 0) !== Math.max(0, max((e) => (e.won ? e.us - e.them : 0)))) fail("record book: biggest win disagrees with the log");
    let run = 0, longest = 0;
    for (const e of s.log) longest = Math.max(longest, (run = e.won ? run + 1 : 0));
    if (book.longest !== longest) fail(`record book: longest run ${book.longest}, log says ${longest}`);
    const points = Object.values(book.careers).reduce((t, c) => t + c[1], 0);
    if (points !== s.log.reduce((t, e) => t + e.us, 0)) fail("record book: career points do not add up to the team's points");
    const top = book.marks.pts;
    if (!top?.who || !U.stintById.has(top.who) || !s.log.some((e) => e.id === top.game)) fail("record book: the scoring record points at nothing");
    if (s.log[0].rec || !s.log.some((e) => e.rec?.length)) fail("record book: the first game is flagged, or no later game ever set a record");
    const early = cupRecords(L, cup(L, 0).games[9].end), late = cupRecords(L, cup(L, 3).start);
    if (!early.pts || Number(early.pts.gameId.split("-")[2]) > 9 || early.pts.day !== 0) fail("cup records: a game that has not finished is in the book");
    for (const k of ["pts", "reb", "ast", "tpm", "team", "margin"] as const) if ((late[k]?.v ?? 0) < (early[k]?.v ?? 0)) fail(`cup records: ${k} went down`);
    console.log(`cup records after 3 days: ${late.pts!.v} pts by ${U.stintById.get(late.pts!.who!)!.player.name} · ${late.team!.v} team pts · +${late.margin!.v} · upset by ${late.upset?.v ?? 0} seeds`);
  }
  // a week away: only the last seven days are played
  const away = settle(hourly.GL, order, newTeam(def, N, middling, "Middling", t0), t0 + 30 * DAY_MS);
  if (away.w + away.l !== 7 * SCHEDULED_PER_DAY) fail(`ladder: ${away.w + away.l} games played after 30 days away`);
  // a new roster keeps the rank and record, and old games still replay with the roster that played them
  const swapped = withRoster(hourly.s, allTime, "All-Time Twelve");
  if (swapped.pos !== hourly.s.pos || swapped.w !== hourly.s.w || swapped.cur !== 1 || withRoster(swapped, middling, "Middling").cur !== 0) fail("ladder: changing roster lost the team's standing");
  const old = replayGame(L, swapped, swapped.log[0]);
  if (!old || (swapped.log[0].home ? old.g.homeScore : old.g.awayScore) !== swapped.log[0].us) fail("ladder: an old game replays with the wrong roster");

  const report = (label: string, r: ReturnType<typeof run>) =>
    console.log(`ladder ${label.padEnd(28)} ${r.s.w}-${r.s.l} · best ${r.s.best} · rank by day: ${r.byDay.filter((_, i) => i % 2 === 0).join(" ")}`);
  console.log(`ladder: ${N + 1} rungs · ${SCHEDULED_PER_DAY} scheduled and ${CALLS_PER_DAY} called games a day`);
  report("strongest twelve, scheduled", run(strongest, "Strongest Twelve", 20, 3_600_000, false));
  const best = run(strongest, "Strongest Twelve", 20, 3_600_000, true);
  report("strongest twelve, + calls", best);
  if (best.s.best > 10) fail(`ladder: the best possible roster only reached rank ${best.s.best} in 20 days`);
  // on scheduled games alone a pool team's own roster should come to rest near that team's rung
  // (the middle of the ladder is crowded: a hundred rungs is under two points, and one result can move a team that
  // far, so where it rests is read over a long stretch, not a few days)
  const mid = run(middling, "Middling", 80, 3_600_000, false);
  report("middling, scheduled", mid);
  const rest = mid.byDay.slice(-60).reduce((t, v) => t + v, 0) / 60;
  if (Math.abs(rest - midAt) > N * 0.3) fail(`ladder: a middling roster rests around rank ${Math.round(rest)} of ${N + 1}`);
  // always calling out the furthest team on offer is a gamble, and a middling roster should not profit from it
  const gambler = run(middling, "Middling", 20, 3_600_000, true);
  report("middling, + calls (reach)", gambler);
  if (gambler.s.best < 50) fail(`ladder: a middling roster gambled its way to rank ${gambler.s.best}`);
}

// 10. the pick record (lib/picks.ts): graded once, in order, only for games that are over and were watched
{
  const def = JSON.parse(readFileSync(new URL("../public/data/pool.json", import.meta.url), "utf8")) as LeagueDef;
  const L = makeLeague(def, U);
  const T = cup(L, 2);
  const [g0, g1, g2, g3] = T.games;
  const empty: Calls = { w: 0, l: 0, streak: 0, best: 0, done: [] };
  // right, right, wrong, and one for a team that is not in the game; the fourth game is not watched
  const picks = { [g0.id]: g0.winner, [g1.id]: g1.winner, [g2.id]: g2.loser, [g3.id]: g3.winner, "2-0-9999": "nobody", [T.games[5].id]: g0.winner };
  const watched = [g0.id, g1.id, g2.id, "2-0-9999", T.games[5].id];
  const early = settleCalls(L, empty, picks, watched, g1.end - 1);
  if (early.w !== 1 || early.l !== 0 || early.done.includes(g1.id)) fail(`picks: a game still on was graded (${early.w}-${early.l})`);
  const late = settleCalls(L, early, picks, watched, T.start + DAY_MS);
  if (late.w !== 2 || late.l !== 1 || late.streak !== -1 || late.best !== 2) fail(`picks: record ${late.w}-${late.l}, streak ${late.streak}, best ${late.best}`);
  if (late.done.includes(g3.id)) fail("picks: an unwatched game was graded");
  if (settleCalls(L, late, picks, watched, T.start + 2 * DAY_MS) !== late) fail("picks: settling twice changed the record");
  const all = settleCalls(L, empty, picks, [...watched, g3.id], T.start + DAY_MS);
  if (all.w !== 3 || all.l !== 1 || all.streak !== 1) fail(`picks: in order of play the record is 3-1 ending on a win, got ${all.w}-${all.l} streak ${all.streak}`);
  console.log(`picks: ${callsText(late)} after three graded games`);
}

console.log(failures ? `\n${failures} failure(s)` : "\nall checks passed");
process.exit(failures ? 1 : 0);
