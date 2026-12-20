// Build the Daily Cup's team pool (src/lib/leagueDef.ts) into public/data/pool.json.
// Run after pipeline/build.py, whenever the data, the roster engine or the simulation changes:  npx tsx scripts/export-league.ts  (about 6 minutes)
// scripts/smoke.ts fails if pool.json was built from different data.
import { readFileSync, writeFileSync } from "node:fs";
import { hydrate } from "../src/lib/data";
import { anchorGames, anchorSeasonTeams } from "../src/lib/anchor";
import { measurePower, powerGames } from "../src/lib/power";
import { buildLeagueDef, fingerprint, type GameNote, type LeagueDef, type PlayoffSeries, type RealSeason, type SeasonGames } from "../src/lib/leagueDef";

/**
 * What each real team's games were (data/raw/Games.csv: every game since 1946 with its score and a playoff
 * flag): its record at home and away, its streaks, its widest win and heaviest defeat, and its playoff series in
 * order. A team whose games in the file do not add up to its record is left without them.
 */
function addGameFacts(def: LeagueDef, franchiseOf: Map<string, string>, nameOf: Map<string, string>): { teams: number; skipped: string[] } {
  const lines = readFileSync(new URL("../../data/raw/Games.csv", import.meta.url), "utf8").trim().split(/\r?\n/);
  const head = lines[0].split(",");
  const at = (name: string) => head.indexOf(name);
  // the game file's codes differ from the record's for two franchises
  const ALIAS: Record<string, string> = { NOP: "NOH", CHO: "CHA" };
  const code = (season: string, abbr: string) => (franchiseOf.has(`${season}:${abbr}`) ? abbr : ALIAS[abbr] ?? abbr);
  interface G { date: string; opp: string; pf: number; pa: number; home: boolean; po: boolean; neutral: boolean }
  const bySide = new Map<string, G[]>();
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    const season = c[at("season")], pf = Number(c[at("score1")]), pa = Number(c[at("score2")]);
    if (!c[at("score1")] || !Number.isFinite(pf) || !Number.isFinite(pa)) continue;
    const key = `${season}:${code(season, c[at("team1")])}`;
    const g: G = { date: c[at("date")], opp: code(season, c[at("team2")]), pf, pa, home: c[at("is_home")] === "1" && c[at("neutral")] !== "1", po: c[at("playoff")] !== "", neutral: c[at("neutral")] === "1" };
    bySide.set(key, [...(bySide.get(key) ?? []), g]);
  }
  for (const gs of bySide.values()) gs.sort((a, b) => a.date.localeCompare(b.date));
  const record = (gs: G[]): [number, number] => [gs.filter((g) => g.pf > g.pa).length, gs.filter((g) => g.pf < g.pa).length];
  const regular = (key: string) => (bySide.get(key) ?? []).filter((g) => !g.po);
  // the last playoff game of each spring was in the Finals
  const lastDay = new Map<string, string>();
  for (const [key, gs] of bySide) for (const g of gs) if (g.po) { const s = key.split(":")[0]; if (g.date > (lastDay.get(s) ?? "")) lastDay.set(s, g.date); }
  const seriesOf = (key: string) => {
    const season = key.split(":")[0];
    const out: { opp: string; w: number; l: number; last: string }[] = [];
    for (const g of (bySide.get(key) ?? []).filter((x) => x.po)) {
      const cur = out[out.length - 1];
      if (cur && cur.opp === g.opp) { if (g.pf > g.pa) cur.w++; else cur.l++; cur.last = g.date; }
      else out.push({ opp: g.opp, w: g.pf > g.pa ? 1 : 0, l: g.pf > g.pa ? 0 : 1, last: g.date });
    }
    // since 2020 a single game before the first round is the play-in, not a series
    return out.filter((s) => !(Number(season) >= 2020 && s.w + s.l === 1));
  };
  const note = (season: string, g: G): GameNote => ({ date: g.date, opp: nameOf.get(`${season}:${g.opp}`) ?? g.opp, pf: g.pf, pa: g.pa, home: g.home });
  const byId = new Map(def.teams.map((t) => [t.id, t]));
  const skipped: string[] = [];
  let n = 0;
  for (const [key, fr] of franchiseOf) {
    const season = key.split(":")[0];
    const t = byId.get(`S:${season}:${fr}`);
    if (!t?.real) continue;
    delete t.real.games; delete t.real.series;
    let gs = regular(key);
    if (!gs.length) continue;
    // The file does not flag two kinds of game that are not in a team's record: play-in games (its last one or
    // two) and the final of the in-season cup (on a neutral court). Leave out whichever of those makes it add up.
    const extra = gs.length - (t.real.w + t.real.l);
    if (extra > 0 && extra <= 3) {
      const cand = [...new Set([...gs.slice(-2), ...gs.filter((g) => g.neutral)])];
      const fits = (drop: G[]) => { const [w, l] = record(gs.filter((g) => !drop.includes(g))); return w === t.real!.w && l === t.real!.l; };
      const pick = (from: G[], k: number): G[][] => (k === 0 ? [[]] : from.flatMap((g, i) => pick(from.slice(i + 1), k - 1).map((rest) => [g, ...rest])));
      const drop = pick(cand, extra).find(fits);
      if (drop) gs = gs.filter((g) => !drop.includes(g));
    }
    const [w, l] = record(gs);
    if (w !== t.real.w || l !== t.real.l) { skipped.push(`${key} ${w}-${l} in the file, ${t.real.w}-${t.real.l} on record`); continue; }
    let run = 0, streakW = 0, streakL = 0;
    for (const g of gs) { run = g.pf > g.pa ? (run > 0 ? run + 1 : 1) : (run < 0 ? run - 1 : -1); streakW = Math.max(streakW, run); streakL = Math.max(streakL, -run); }
    const winning = gs.filter((g) => { const [ow, ol] = record(regular(`${season}:${g.opp}`)); return ow > ol; });
    const byMargin = [...gs].sort((a, b) => (b.pf - b.pa) - (a.pf - a.pa));
    const games: SeasonGames = {
      ...(Number(season) >= 1975 ? { home: record(gs.filter((g) => g.home)), road: record(gs.filter((g) => !g.home)) } : {}),
      close: record(gs.filter((g) => Math.abs(g.pf - g.pa) <= 3)), winning: record(winning), start: record(gs.slice(0, 20)),
      streakW, streakL, best: note(season, byMargin[0]),
      ...(byMargin[byMargin.length - 1].pf < byMargin[byMargin.length - 1].pa ? { worst: note(season, byMargin[byMargin.length - 1]) } : {}),
    };
    t.real.games = games;
    const mine = seriesOf(key);
    if (mine.length) {
      const finals = (s: { last: string }, k: string) => { const all = seriesOf(k); return all.length > 0 && all[all.length - 1].last === s.last && s.last === lastDay.get(season); };
      t.real.series = mine.map((s, i): PlayoffSeries => {
        const isFinals = i === mine.length - 1 && s.last === lastDay.get(season);
        // the round before: the winner of this series went straight on to the Finals
        const winnerKey = s.w > s.l ? key : `${season}:${s.opp}`;
        const theirs = seriesOf(winnerKey);
        const at2 = theirs.findIndex((x) => x.last === s.last);
        const semis = !isFinals && at2 >= 0 && at2 === theirs.length - 2 && finals(theirs[theirs.length - 1], winnerKey);
        return { opp: nameOf.get(`${season}:${s.opp}`) ?? s.opp, w: s.w, l: s.l, ...(isFinals ? { round: "finals" as const } : semis ? { round: "semis" as const } : {}) };
      });
    }
    n++;
  }
  return { teams: n, skipped };
}

/**
 * What each real team's season looked like in the record (data/raw/Team Summaries.csv, as pipeline/fetch.py
 * downloads it): its ratings, pace and the four factors at each end, with where each stood in the league that
 * season. Added to the `real` a team already has. Scouting reports on real teams are written from these.
 */
function addSeasonFacts(def: LeagueDef, franchiseOf: Map<string, string>, nameOf: Map<string, string>): number {
  const text = readFileSync(new URL("../../data/raw/Team Summaries.csv", import.meta.url), "utf8");
  // a small CSV reader: arena names can carry a comma inside quotes
  const parse = (line: string) => {
    const out: string[] = [];
    let cur = "", q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === "," && !q) { out.push(cur); cur = ""; }
      else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const lines = text.trim().split(/\r?\n/);
  const head = parse(lines[0]);
  const col = (r: string[], name: string) => r[head.indexOf(name)] ?? "";
  const num = (r: string[], name: string) => { const v = col(r, name); const x = Number(v); return v === "" || v === "NA" || !Number.isFinite(x) ? null : x; };
  const rows = lines.slice(1).map(parse).filter((r) => (col(r, "lg") === "NBA" || col(r, "lg") === "BAA") && col(r, "team") !== "League Average");
  const average = new Map(lines.slice(1).map(parse).filter((r) => col(r, "team") === "League Average" && col(r, "lg") === "NBA").map((r) => [col(r, "season"), r]));
  const bySeason = new Map<string, string[][]>();
  for (const r of rows) bySeason.set(col(r, "season"), [...(bySeason.get(col(r, "season")) ?? []), r]);
  for (const r of rows) nameOf.set(`${col(r, "season")}:${col(r, "abbreviation")}`, col(r, "team").replace(/\*$/, ""));
  const byId = new Map(def.teams.map((t) => [t.id, t]));
  // for each rank: the column it is read from, and whether a higher number is better for the team
  const RANKS: [keyof NonNullable<RealSeason["rank"]>, string, boolean][] = [
    ["wins", "w", true], ["net", "n_rtg", true], ["off", "o_rtg", true], ["def", "d_rtg", false], ["pace", "pace", true],
    ["efg", "e_fg_percent", true], ["tov", "tov_percent", false], ["orb", "orb_percent", true], ["ft", "ft_fga", true],
    ["oefg", "opp_e_fg_percent", false], ["otov", "opp_tov_percent", true], ["drb", "drb_percent", true], ["oft", "opp_ft_fga", false], ["x3par", "x3p_ar", true],
  ];
  let n = 0;
  for (const [season, teams] of bySeason) {
    for (const r of teams) {
      const t = byId.get(`S:${season}:${franchiseOf.get(`${season}:${col(r, "abbreviation")}`)}`);
      if (!t?.real) continue;
      const rank: NonNullable<RealSeason["rank"]> = {};
      for (const [key, name, high] of RANKS) {
        const mine = num(r, name);
        if (mine == null) continue;
        rank[key] = 1 + teams.filter((o) => { const v = num(o, name); return v != null && (high ? v > mine : v < mine); }).length;
      }
      const opt = (name: string) => num(r, name) ?? undefined;
      Object.assign(t.real, {
        teams: teams.length, ortg: opt("o_rtg"), drtg: opt("d_rtg"), pace: opt("pace"), mov: opt("mov"), age: opt("age"), arena: col(r, "arena") || undefined,
        efg: opt("e_fg_percent"), tov: opt("tov_percent"), orb: opt("orb_percent"), ft: opt("ft_fga"),
        oefg: opt("opp_e_fg_percent"), otov: opt("opp_tov_percent"), drb: opt("drb_percent"), oft: opt("opp_ft_fga"),
        x3par: opt("x3p_ar"), lg3par: average.get(season) ? num(average.get(season)!, "x3p_ar") ?? undefined : undefined, rank,
      } satisfies Partial<RealSeason>);
      n++;
    }
  }
  return n;
}

/** How many games building this pool takes: a count, from the pool as it stands (the export is deterministic). */
const simsOf = (def: LeagueDef) => ({ anchor: anchorGames(def.teams.filter((t) => t.edge != null).length), power: powerGames(def.teams.length) });

const text = readFileSync(new URL("../public/data/universe.json", import.meta.url), "utf8");
const t0 = performance.now();
const U = hydrate(JSON.parse(text));
// `--facts`: only refresh the real teams' season facts in the pool that is already there (a second or two). Nothing
// that is simulated changes, so the anchors and the strengths, which take minutes to measure, are kept as they are.
const FACTS_ONLY = process.argv.includes("--facts");
const def: LeagueDef = FACTS_ONLY ? JSON.parse(readFileSync(new URL("../public/data/pool.json", import.meta.url), "utf8")) : buildLeagueDef(U, fingerprint(text));
if (FACTS_ONLY && def.dataVersion !== fingerprint(text)) throw new Error("pool.json was built from different data: run the full export");
if (FACTS_ONLY) {
  // names and the line on what a team is are words, not measurements: take them from the definitions as they stand
  const fresh = new Map(buildLeagueDef(U, def.dataVersion).teams.map((t) => [t.id, t]));
  for (const t of def.teams) {
    const f = fresh.get(t.id);
    if (!f || f.roster.join() !== t.roster.join()) throw new Error(`${t.id} is no longer the team in pool.json: run the full export`);
    t.name = f.name; t.short = f.short;
    if (f.about) t.about = f.about; else delete t.about;
  }
  if (fresh.size !== def.teams.length) throw new Error("the pool has gained or lost teams: run the full export");
}
// Anchor the real season teams to their real net rating (src/lib/anchor.ts). The ratings come from the pipeline's
// team export, written by the same build.py run as universe.json.
{
  const csv = readFileSync(new URL("../../data/export/team_season.csv", import.meta.url), "utf8").trim().split(/\r?\n/); // the pipeline writes CRLF
  const head = csv[0].split(",");
  const at = (name: string) => head.indexOf(name);
  const franchiseOf = new Map(csv.slice(1).map((line) => { const c = line.split(","); return [`${c[at("season")]}:${c[at("team_abbr")]}`, c[at("franchise_id")]] as const; }));
  const real = new Map<string, number>();
  for (const line of csv.slice(1)) {
    const c = line.split(",");
    const o = Number(c[at("o_rtg")]), d = Number(c[at("d_rtg")]);
    if (c[at("o_rtg")] && c[at("d_rtg")] && Number.isFinite(o) && Number.isFinite(d)) real.set(`S:${c[at("season")]}:${c[at("franchise_id")]}`, o - d);
  }
  // what each of those teams really did, for its page
  const byId = new Map(def.teams.map((t) => [t.id, t]));
  for (const line of csv.slice(1)) {
    const c = line.split(",");
    const t = byId.get(`S:${c[at("season")]}:${c[at("franchise_id")]}`);
    const w = Number(c[at("wins")]), l = Number(c[at("losses")]);
    if (t && real.has(t.id) && c[at("wins")] && Number.isFinite(w) && Number.isFinite(l)) {
      t.real = { w, l, net: Math.round(real.get(t.id)! * 10) / 10, playoffs: c[at("made_playoffs")] === "true" };
    }
  }
  const nameOf = new Map<string, string>();
  console.log(`season facts: ${addSeasonFacts(def, franchiseOf, nameOf)} real teams with their ratings, four factors and league ranks`);
  const games = addGameFacts(def, franchiseOf, nameOf);
  console.log(`game facts: ${games.teams} real teams with their games and playoff series` + (games.skipped.length ? `; ${games.skipped.length} left out (the file disagrees with the record): ${games.skipped.slice(0, 6).join("; ")}` : ""));
  if (FACTS_ONLY) {
    def.sims = simsOf(def);
    writeFileSync(new URL("../public/data/pool.json", import.meta.url), JSON.stringify(def) + "\n");
    console.log("pool.json: season facts refreshed; nothing simulated was touched");
    process.exit(0);
  }
  const a = anchorSeasonTeams(def, U, real);
  console.log(`anchors: ${a.anchored} season teams fitted to real net rating; margin error ${a.rmsBefore.toFixed(1)} → ${a.rmsAfter.toFixed(1)} points (rms), ${a.slope.toFixed(0)} points per unit of edge${a.unmatched.length ? `; no real rating for ${a.unmatched.join(", ")}` : ""}`);
}
// Strength by results, once the anchors are in: what the Ladder is ordered by and the cups are seeded by (src/lib/power.ts).
{
  const p = measurePower(def, U);
  console.log(`power: ${p.games.toLocaleString()} games on neutral terms; spread ${p.spread.toFixed(1)} points (sd); +${p.offset.toFixed(1)} to read against an average real team`);
  console.log(`  repeats across two halves of the schedule: power r=${p.reliability.power.toFixed(3)} · own-rules edge r=${p.reliability.home.toFixed(2)}\n  ${p.top.join(" · ")}`);
}
def.sims = simsOf(def);
const out = JSON.stringify(def);
writeFileSync(new URL("../public/data/pool.json", import.meta.url), out + "\n");
const kinds: Record<string, number> = {};
def.teams.forEach((t) => (kinds[t.kind] = (kinds[t.kind] ?? 0) + 1));
console.log(`pool.json: ${def.teams.length} teams ${JSON.stringify(kinds)}, data ${def.dataVersion}, ${(out.length / 1024).toFixed(0)} KB, built in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
const top = (kind: string) => def.teams.filter((t) => t.kind === kind).sort((a, b) => b.rating - a.rating).slice(0, 5).map((t) => `${t.short} ${t.rating}`).join(" · ");
for (const k of Object.keys(kinds)) console.log(`  ${k}: ${top(k)}`);
const edged = def.teams.filter((t) => t.edge != null).sort((a, b) => b.edge! - a.edge!);
const pc = (t: (typeof edged)[number]) => `${t.short} ${t.edge! > 0 ? "+" : ""}${(t.edge! * 100).toFixed(1)}`;
console.log(`  largest anchors (FG% points): ${edged.slice(0, 6).map(pc).join(" · ")} … ${edged.slice(-4).map(pc).join(" · ")}`);
