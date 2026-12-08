// Headless engine checks. Exit code 1 on any failure.
//   1. every ready challenge, at every roster size, yields a fully compliant roster or a non-empty diagnosis
//   2. generation is deterministic
//   3. composed challenges work (or are diagnosed)
//   4. data integrity: franchise rosters never carry awards earned with another franchise
//   5. challenge semantics: each challenge's stated criterion holds on its default roster
//   6. credibility anchors: headline franchise rosters start the players any fan would expect
//   7. the All-Time League: league.json current, valid schedules, one champion, deterministic results
import { readFileSync } from "node:fs";
import { hydrate } from "../src/lib/data";
import { CHALLENGES, challengeById, compose } from "../src/lib/challenges";
import { generate, rosterCompliance, explain, type GenerateInput } from "../src/lib/optimizer";
import { decadeOf } from "../src/lib/types";
import type { Stint } from "../src/lib/types";
import { buildLeagueDef, fingerprint, type LeagueDef } from "../src/lib/leagueDef";
import { latestResults, makeLeague, rankConference, regularSchedule, seasonState, SEASON_DAYS } from "../src/lib/league";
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

// 7. the All-Time League: league.json is current, schedules are valid, playoffs crown one champion,
//    and results are deterministic
{
  const text = readFileSync(new URL("../public/data/universe.json", import.meta.url), "utf8");
  const def = JSON.parse(readFileSync(new URL("../public/data/league.json", import.meta.url), "utf8")) as LeagueDef;
  const fresh = buildLeagueDef(U, fingerprint(text));
  if (JSON.stringify(fresh) !== JSON.stringify(def)) fail("league.json is stale: run `npx tsx scripts/export-league.ts`");
  const L = makeLeague(def, U);
  for (const t of def.teams) if (L.rosters.get(t.id)!.length !== t.roster.length) fail(`league ${t.id}: roster ids missing from the data`);
  for (const season of [1, 2]) {
    const days = regularSchedule(L, season);
    const games = new Map<string, number>(), homes = new Map<string, number>();
    days.forEach((day, d) => {
      const seen = new Set<string>();
      for (const g of day) {
        for (const id of [g.home, g.away]) {
          if (seen.has(id)) fail(`league s${season} day ${d}: ${id} plays twice`);
          seen.add(id);
          games.set(id, (games.get(id) ?? 0) + 1);
        }
        homes.set(g.home, (homes.get(g.home) ?? 0) + 1);
      }
      if (seen.size !== 30) fail(`league s${season} day ${d}: ${seen.size} teams play, expected 30`);
    });
    for (const t of def.teams)
      if (games.get(t.id) !== 82 || homes.get(t.id) !== 41) fail(`league s${season} ${t.id}: ${games.get(t.id)} games, ${homes.get(t.id)} at home`);
  }
  const full = seasonState(L, 1, SEASON_DAYS);
  const finals = full.series.filter((s) => s.round === 3);
  if (full.series.length !== 15 || finals.length !== 1 || !full.champion) fail(`league playoffs: ${full.series.length} series, champion ${full.champion}`);
  for (const s of full.series) if (Math.max(...s.wins) !== 4 || s.games.length !== s.wins[0] + s.wins[1]) fail(`league series ${s.id}: ${s.wins.join("-")}`);
  const a = seasonState(makeLeague(def, U), 2, 40).days.flat().map((g) => `${g.homeScore}-${g.awayScore}`).join();
  const b = seasonState(makeLeague(def, U), 2, 40).days.flat().map((g) => `${g.homeScore}-${g.awayScore}`).join();
  if (a !== b) fail("league results are not deterministic");
  if (!latestResults(full).length) fail("league: no latest results after the Finals (empty off-days must be skipped)");
  const champ = def.teams.find((t) => t.id === full.champion);
  const top = rankConference(L, full.records, "East")[0];
  console.log(`league: season 1 champion ${champ?.name ?? "—"} · East #1 ${top.id} ${top.w}-${top.l}`);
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

console.log(failures ? `\n${failures} failure(s)` : "\nall checks passed");
process.exit(failures ? 1 : 0);
