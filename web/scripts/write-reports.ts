// Writes the scouting reports on teams in prose, once, with Claude, into public/data/reports.json.
//
//   npx tsx scripts/write-reports.ts --sample 20        a spread of real teams, to judge the voice
//   npx tsx scripts/write-reports.ts --ids S:1996:CHI   named teams, of any kind
//   npx tsx scripts/write-reports.ts --all              every real team that has no report yet
//   npx tsx scripts/write-reports.ts --built            every other team (themed, decade, college, all-time) whose
//                                                       players all have notes (scripts/write-notes.ts)
//   add --redo to write again over reports that exist
//
// A team that never played has no season to report: its report is written from the scouting notes on its twelve
// player-seasons, the theme it was built to, and what the site's simulation measured of it.
//
// Each team's facts (its record, ratings and league ranks, its games and playoff series, its players' numbers
// and honours: all Observed, already in pool.json and universe.json) are set out as a brief, and the model writes
// from the brief alone. Nothing it writes is trusted on sight: every number in a report has to be a number in
// its brief, and a report that fails is written once more and then left out, so that team keeps the text the
// rules write (lib/scout.ts). Needs ANTHROPIC_API_KEY (or an `ant auth login` profile). Sends public statistics
// only.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { hydrate } from "../src/lib/data";
import { ladderOrder } from "../src/lib/ladder";
import { makeLeague, type League } from "../src/lib/league";
import type { LeagueDef, LeagueTeam } from "../src/lib/leagueDef";
import type { Reports, WrittenReport } from "../src/lib/reports";
import { scoutTeam } from "../src/lib/scout";
import type { Notes } from "../src/lib/notes";
import { RULE_SETS } from "../src/lib/matchup";
import type { Stint } from "../src/lib/types";
import { honours } from "./write-notes";

const MODEL = "claude-opus-5-5";
const OUT = new URL("../public/data/reports.json", import.meta.url);
const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1] ?? ""; };

const U = hydrate(JSON.parse(readFileSync(new URL("../public/data/universe.json", import.meta.url), "utf8")));
const def: LeagueDef = JSON.parse(readFileSync(new URL("../public/data/pool.json", import.meta.url), "utf8"));
const L: League = makeLeague(def, U);
const order = ladderOrder(L);
const eraName = (id: string) => RULE_SETS.find((r) => r.id === id)?.label ?? id;
const real = order.filter((t) => t.real?.rank && t.real.teams);
const NOTES_FILE = new URL("../public/data/notes.json", import.meta.url);
const notesFile: Notes | null = existsSync(NOTES_FILE) ? JSON.parse(readFileSync(NOTES_FILE, "utf8")) : null;
const notes = notesFile && notesFile.dataVersion === def.dataVersion ? notesFile.notes : {};
/** Teams that never played together, whose every player has a note to write from. */
const built = order.filter((t) => t.kind !== "season" && t.roster.every((id) => notes[id]));

// ---------------------------------------------------------------- the brief
const ord = (n: number) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const day = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const one = (v: number | null | undefined) => (v == null ? null : v.toFixed(1));
const pct = (v: number | null | undefined) => (v == null ? null : `${(v * 100).toFixed(1)}%`);

function brief(t: LeagueTeam): string {
  const r = t.real!, N = r.teams!, rk = r.rank!;
  const season = Number(t.id.split(":")[1]);
  const champ = U.league.get(season)?.champion;
  const roster = t.roster.map((id) => U.stintById.get(id)).filter((s): s is Stint => !!s);
  const of = (k: keyof typeof rk) => (rk[k] == null ? "" : ` (${ord(rk[k]!)} of ${N})`);
  const lines: string[] = [];
  const add = (label: string, v: string | null | undefined) => { if (v) lines.push(`${label}: ${v}`); };
  add("Team", `${t.name} (season ${season - 1}–${String(season).slice(2)})`);
  add("League size", `${N} teams`);
  add("Record", `${r.w}–${r.l}${of("wins")}`);
  add("Outcome", champ == null ? (r.playoffs ? "made the playoffs; the champion of this season is not in the record" : "missed the playoffs") : champ === t.fr ? "won the championship" : r.playoffs ? "made the playoffs, did not win the championship" : "missed the playoffs");
  add("Average margin", r.mov == null ? null : `${r.mov >= 0 ? "+" : "−"}${Math.abs(r.mov).toFixed(1)} points a game${of("net")}`);
  add("Offence", r.ortg == null ? null : `${r.ortg.toFixed(1)} points per 100 possessions${of("off")}`);
  add("Defence", r.drtg == null ? null : `${r.drtg.toFixed(1)} allowed per 100 possessions${of("def")}`);
  add("Pace", r.pace == null ? null : `${r.pace.toFixed(1)} possessions a game${of("pace")}, 1st being fastest`);
  add("Average age", one(r.age));
  add("Arena", r.arena);
  add("Effective field-goal percentage", r.efg == null ? null : `${pct(r.efg)}${of("efg")}`);
  add("Turnovers per 100 plays", r.tov == null ? null : `${r.tov.toFixed(1)}${of("tov")}, 1st being fewest`);
  add("Share of own misses rebounded", r.orb == null ? null : `${r.orb.toFixed(1)}%${of("orb")}`);
  add("Free throws made per 100 shots", r.ft == null ? null : `${(r.ft * 100).toFixed(1)}${of("ft")}`);
  add("Share of shots that were threes", r.x3par == null ? null : `${pct(r.x3par)}${of("x3par")}; league ${pct(r.lg3par) ?? "unknown"}`);
  add("Opponents' effective field-goal percentage", r.oefg == null ? null : `${pct(r.oefg)}${of("oefg")}, 1st being lowest`);
  add("Opponents' turnovers per 100 plays", r.otov == null ? null : `${r.otov.toFixed(1)}${of("otov")}, 1st being most forced`);
  add("Share of defensive rebounds taken", r.drb == null ? null : `${r.drb.toFixed(1)}%${of("drb")}`);
  add("Opponents' free throws made per 100 shots", r.oft == null ? null : `${(r.oft * 100).toFixed(1)}${of("oft")}, 1st being fewest`);
  const g = r.games;
  if (g) {
    const note = (n: NonNullable<typeof g.worst>, mine: boolean) => `${mine ? `${n.pf}–${n.pa}` : `${n.pa}–${n.pf}`}, ${n.home ? "at home to" : "away to"} the ${n.opp}, ${day(n.date)}`;
    add("First twenty games", `${g.start[0]}–${g.start[1]}`);
    add("Longest winning streak", `${g.streakW} games`);
    add("Longest losing streak", `${g.streakL} game${g.streakL === 1 ? "" : "s"}`);
    if (g.home && g.road) { add("At home", `${g.home[0]}–${g.home[1]}`); add("Away", `${g.road[0]}–${g.road[1]}`); }
    add("Against teams with winning records", `${g.winning[0]}–${g.winning[1]}`);
    add("In games decided by three points or fewer", `${g.close[0]}–${g.close[1]}`);
    add("Widest win", note(g.best, true));
    if (g.worst) add("Heaviest defeat", note(g.worst, false));
  } else lines.push("Game-by-game record: not available for this season");
  if (r.series?.length) {
    const round = (x: "finals" | "semis" | undefined) => (x === "finals" ? ", the Finals" : x === "semis" ? (season < 1971 ? ", the division finals" : ", the conference finals") : "");
    lines.push("Playoff series, in order (this team's wins first):");
    for (const s of r.series) lines.push(`  ${s.w > s.l ? "beat" : "lost to"} the ${s.opp} ${s.w}–${s.l}${round(s.round)}`);
  } else if (r.playoffs) lines.push("Playoff series: not available for this season; do not describe the playoffs beyond the Outcome line");
  lines.push("Players, the five who started most first, then the bench in order of minutes (per-game numbers):");
  roster.forEach((s, i) => {
    const hon = [s.mvp ? "Most Valuable Player" : "", s.dpoy ? "Defensive Player of the Year" : "", s.smoy ? "Sixth Man of the Year" : "", s.roy ? "Rookie of the Year" : "",
      s.allNba ? `All-NBA ${s.allNba} team` : "", s.allDef ? `All-Defensive ${s.allDef} team` : "", s.allStar ? "All-Star" : ""].filter(Boolean);
    const num = [[s.mpg, "minutes"], [s.ppg, "points"], [s.rpg, "rebounds"], [s.apg, "assists"], [s.spg, "steals"], [s.bpg, "blocks"]] as const;
    const shoot = [s.fgp != null ? `${pct(s.fgp)} from the field` : "", s.fg3p != null && (s.fg3a ?? 0) >= 1 ? `${pct(s.fg3p)} on ${one(s.fg3a)} threes` : "", s.ftp != null ? `${pct(s.ftp)} at the line` : ""].filter(Boolean);
    lines.push(`  ${i < 5 ? "starter" : "bench"} · ${s.player.name}${s.pos ? ` (${s.pos})` : ""}${s.age != null ? `, age ${s.age}` : ""}: ` +
      num.filter(([v]) => v != null).map(([v, k]) => `${one(v)} ${k}`).join(", ") + (shoot.length ? `; ${shoot.join(", ")}` : "") + (hon.length ? `; ${hon.join(", ")}` : ""));
  });
  // the two pictures on the page, so their captions can be written
  const sh = scoutTeam(L, order, t.id).sheet;
  lines.push(`Diagram on the page ("Who the offence ran through"): the ball starts with ${sh.look.names[sh.look.from]} (most assists among the starters), with arrows to ${sh.look.to.map((i) => sh.look.names[i]).join(" and ")} (the starters who scored most).`);
  const out = roster.slice(0, 5).filter((s) => !sh.love.five.includes(s));
  lines.push(`Lineup panel on the page ("${sh.love.same ? "The five to finish with" : "The lineup we'd love to see"}"): ${sh.love.five.map((s) => s.player.name).join(", ")}` +
    (sh.love.same ? ". This is the starting five." : `. It is the site's pick of this roster's best five by its ratings, not a lineup the record shows: ${sh.love.five.filter((s) => !roster.slice(0, 5).includes(s)).map((s) => s.player.name).join(" and ")} in for ${out.map((s) => s.player.name).join(" and ")}.`));
  return lines.join("\n");
}

/** The pictures on the page, so their captions can be written. `real`: the starting five is one the record shows. */
function pictures(t: LeagueTeam, roster: Stint[], isReal: boolean): string[] {
  const sh = scoutTeam(L, order, t.id).sheet;
  const out = roster.slice(0, 5).filter((s) => !sh.love.five.includes(s));
  return [
    `Diagram on the page ("${sh.lookTitle ?? "Likely offensive look"}"): the ball starts with ${sh.look.names[sh.look.from]}, with arrows to ${sh.look.to.map((i) => sh.look.names[i]).join(" and ")}.`,
    `Lineup panel on the page ("${sh.love.same ? "The five to finish with" : "The lineup we'd love to see"}"): ${sh.love.five.map((s) => s.player.name).join(", ")}` +
      (sh.love.same ? ". This is the starting five." : `. It is the site's pick of this roster's best five by its ratings${isReal ? ", not a lineup the record shows" : ""}: ${sh.love.five.filter((s) => !roster.slice(0, 5).includes(s)).map((s) => s.player.name).join(" and ")} in for ${out.map((s) => s.player.name).join(" and ")}.`),
  ];
}

/** The brief on a team that never played: its theme, what the simulation measured, and its players' seasons and notes. */
function builtBrief(t: LeagueTeam): string {
  const roster = t.roster.map((id) => U.stintById.get(id)).filter((s): s is Stint => !!s);
  const rung = order.indexOf(t) + 1;
  const lines: string[] = [];
  const kind = t.id.startsWith("W:") ? "a what-if: a real team with one player changed" : t.kind === "themed" ? "a themed roster: the best twelve player-seasons that fit a rule, one season a player"
    : t.kind === "decade" ? "a franchise's best player-seasons of one decade, one season a player" : t.kind === "college" ? "one college's NBA alumni, each in his best season"
    : "a franchise's best player-seasons of all time, one season a player";
  lines.push(`Team: ${t.name}`);
  lines.push(`What it is: ${kind}. These twelve never played together${t.id.startsWith("W:") ? " as listed" : ""}.`);
  if (t.about) lines.push(`The rule it was built to: ${t.about}`);
  lines.push("What the site's simulation measured of this roster (simulated, not history):");
  lines.push(`  Ladder: No. ${rung} of ${order.length} teams of every kind`);
  if (t.power != null) lines.push(`  Strength: ${t.power >= 0 ? "+" : "−"}${Math.abs(t.power).toFixed(1)} points a game against an average real NBA team`);
  const sim = t.sim;
  if (sim) {
    lines.push(`  Won ${(sim.win * 100).toFixed(1)}% of its games against the rest of the pool; scored ${sim.pf.toFixed(1)} and allowed ${sim.pa.toFixed(1)} a game`);
    lines.push(`  Offence: ${sim.off >= 0 ? "+" : "−"}${Math.abs(sim.off).toFixed(1)} points per 100 possessions against the pool's average; defence: ${sim.def >= 0 ? "+" : "−"}${Math.abs(sim.def).toFixed(1)} allowed per 100 against the average (below zero is better)`);
    lines.push(`  ${(sim.tpr * 100).toFixed(1)}% of its shots were threes; ${(sim.ast * 100).toFixed(1)}% of its baskets were assisted`);
    lines.push(`  Home court: ${eraName(t.homeEra).toLowerCase()} rules${sim.home != null ? `, worth ${sim.home >= 0 ? "+" : "−"}${Math.abs(sim.home).toFixed(1)} points a game to it against playing under an opponent's` : ""}`);
  }
  lines.push("Players, the starting five first (PG, SG, SF, PF, C), then the bench in order. Each is one real season: per-game numbers and honours from the record, then the site's scouting note on that season.");
  roster.forEach((s, i) => {
    const hon = honours(s);
    const num = [[s.mpg, "minutes"], [s.ppg, "points"], [s.rpg, "rebounds"], [s.apg, "assists"], [s.spg, "steals"], [s.bpg, "blocks"]] as const;
    const shoot = [s.fgp != null ? `${pct(s.fgp)} from the field` : "", s.fg3p != null && (s.fg3a ?? 0) >= 1 ? `${pct(s.fg3p)} on ${one(s.fg3a)} threes` : "", s.ftp != null ? `${pct(s.ftp)} at the line` : ""].filter(Boolean);
    const n = notes[s.id];
    lines.push(`  ${i < 5 ? "starter" : "bench"} · ${s.player.name}, ${s.season - 1}–${String(s.season).slice(2)} ${s.teamName}${s.pos ? ` (${s.pos})` : ""}${s.age != null ? `, age ${s.age}` : ""}: ` +
      num.filter(([v]) => v != null).map(([v, k]) => `${one(v)} ${k}`).join(", ") + (shoot.length ? `; ${shoot.join(", ")}` : "") + (hon.length ? `; ${hon.join(", ")}` : ""));
    lines.push(`      note: ${n.note} Brings: ${n.gives}. Lacks: ${n.lacks}.`);
  });
  lines.push(...pictures(t, roster, false));
  return lines.join("\n");
}

// ---------------------------------------------------------------- the writing
const SYSTEM = `You are writing for Perpetual Sports, a site that stages an endless cup between basketball teams from every era. Each real NBA team in it has a one-page scouting report, laid out like a magazine sheet, and you are writing the words of that report from the team's season as it actually happened.

The reader is a basketball fan who knows the game but may not know this team. They should come away knowing what kind of team it was: how it won or lost, who carried it, where it was strong and where it could be beaten, and how its season ended. Write as a scout who watched the whole season and is now setting it down plainly: specific, confident, past tense, no hype and no clichés. British spelling (offence, defence), since the rest of the site uses it.

You will be given a brief of facts about one team. The brief is your only source. The site labels everything it shows as observed, and a reader will check your numbers against the record, so:
- Use only what the brief states. Do not add games, scores, injuries, trades, coaches, nicknames, quotes or history from your own memory, even where you are sure of them. The brief gives players' names, numbers and honours; that is all you know about them.
- Copy every number exactly as the brief gives it, in digits. Do not round, add, subtract or work out new figures, and do not turn a number into words. You may leave numbers out; choose the ones that tell the story.
- You may reason about what the facts mean together (a slow team with the best defence won by grinding games down; a team 26th at getting to the line lived on jump shots). That interpretation is the point of the report. Keep it tied to the facts beside it.
- If the brief says something is not available, do not write about it.

What to write:
- headline: one line, at most 12 words, that a reader would remember the team by.
- lead: two short paragraphs, about 35 to 55 words each. The first says what the team did; the second names who made it go.
- scored: how they scored, 50 to 80 words.
- defended: how they defended, 50 to 80 words.
- season: the season game by game (the start, the streaks, home and away, the biggest nights), 50 to 80 words. An empty string if the brief has no game-by-game record.
- playoffs: what happened in the playoffs, series by series, 30 to 70 words. An empty string if the team missed the playoffs or the brief has no series.
- rotation: who played and how the minutes fell, starters and bench, 50 to 80 words.
- weakness: where they could be had, 30 to 60 words. If the record shows almost nothing, say so and name the lowest mark.
- verdict: one sentence, at most 25 words, that sums the team up.

The page also has side panels, read at a glance by someone who may not read the report. Write these too. They should not repeat the report's sentences; each is a compressed, standalone read.
- glance: exactly three items, in this order: the offence, the defence, and the one trait that most marks this team out (not its record alone). Each has a title of 2 to 4 words that characterises it (not just a rank) and a sub of at most 14 words carrying the figure that backs it.
- strength: the team's greatest strength, 15 to 30 words: name it and say why it mattered.
- question: the biggest question an opponent's scout would ask about this team, put as a question and then answered from the record, 15 to 30 words.
- risk: the primary risk in backing this team, 15 to 30 words. It must be a different point from the question. If the record shows almost nothing, name the nearest thing honestly and do not inflate it.
- look: a caption for the diagram described in the brief, 15 to 30 words: who the offence ran through and where the ball went, with their numbers.
- love: a caption for the lineup panel described in the brief, 20 to 40 words: what that five offers, from those players' numbers. Where the brief says it is the site's pick and not the starting five, write it as a lineup one would like to see, never as one the team used.

Plain prose in every field: no lists, no headings, no markdown.`;

const SYSTEM_BUILT = `You are writing for Perpetual Sports, a site that stages an endless cup between basketball teams from every era. Besides real teams, it fields teams that never existed: rosters of twelve single player-seasons gathered by a rule (every left-hander, a country's best, the players a draft passed over), each man as he was in one real year. Each has a one-page scouting report, laid out like a magazine sheet, and you are writing the words of that report.

The reader is a basketball fan. They should come away knowing what this team is and why it is interesting, who it is built around, how these particular seasons would fit together on one floor, where the roster is strong and where the rule that made it leaves it short. Write as a scout assessing a roster: specific, confident, no hype and no clichés. British spelling (offence, defence, centre).

You will be given a brief: the rule the team was built to, what the site's simulation measured of it, and the twelve player-seasons, each with its real numbers and a scouting note on that season. The brief is your only source:
- Use only what the brief states. Do not add games, injuries, trades, coaches, nicknames, quotes or history from your own memory, even where you are sure of them. You know each player only as the season in the brief.
- Copy every number exactly as the brief gives it, in digits. Do not round, add, subtract, average or work out new figures, and do not turn a number into words. Leave numbers out freely.
- Keep three kinds of statement apart. What a player did in his season is history: past tense. How the twelve would play together is your judgement: say "would", and ground it in the notes (two men who both needed the ball; no one who shot threes; one rim protector and no cover for him). What the simulation measured is the simulation's: say so ("in the site's simulation", "on the ladder").
- The fit between the seasons is the point of the report. Look for what a list of names hides: overlap, a missing skill, an era's habits, age, who gives way to whom.
- Seasons come from different years, so a player's age and club are those of his own season. Do not write as though the twelve shared a season, unless the brief says it is a what-if on a real team.

What to write:
- headline: one line, at most 12 words, that a reader would remember the team by.
- lead: two short paragraphs, about 35 to 55 words each. The first says what the team is and what gathers it; the second names who it is built around.
- scored: how they would score, 50 to 80 words.
- defended: how they would defend, 50 to 80 words.
- fit: how the pieces fit, or fail to, 50 to 80 words.
- rotation: the starters and the bench, and who does what, 50 to 80 words.
- weakness: where they could be had, 30 to 60 words.
- verdict: one sentence, at most 25 words, that sums the team up.

The page also has side panels, read at a glance by someone who may not read the report. They should not repeat the report's sentences; each is a compressed, standalone read.
- glance: exactly three items, in this order: the offence, the defence, and the one trait that most marks this team out. Each has a title of 2 to 4 words that characterises it and a sub of at most 14 words carrying a figure from the brief that backs it.
- strength: the team's greatest strength, 15 to 30 words.
- question: the biggest question about this roster, put as a question and then answered from the brief, 15 to 30 words.
- risk: the primary risk in backing this team, 15 to 30 words. A different point from the question.
- look: a caption for the diagram described in the brief, 15 to 30 words: who the offence would run through and where the ball would go, with their numbers.
- love: a caption for the lineup panel described in the brief, 20 to 40 words: what that five offers, from those players' numbers and notes.

Plain prose in every field: no lists, no headings, no markdown.`;

const BuiltReport = z.object({
  headline: z.string(), lead: z.array(z.string()), scored: z.string(), defended: z.string(), fit: z.string(),
  rotation: z.string(), weakness: z.string(), verdict: z.string(),
  glance: z.array(z.object({ title: z.string(), sub: z.string() })),
  strength: z.string(), question: z.string(), risk: z.string(), look: z.string(), love: z.string(),
});

const Report = z.object({
  headline: z.string(), lead: z.array(z.string()), scored: z.string(), defended: z.string(), season: z.string(),
  playoffs: z.string(), rotation: z.string(), weakness: z.string(), verdict: z.string(),
  glance: z.array(z.object({ title: z.string(), sub: z.string() })),
  strength: z.string(), question: z.string(), risk: z.string(), look: z.string(), love: z.string(),
});

/** Number tokens of a text: "115.2", "72–10", "1st", "51.7%". A score or record also counts as its two halves. */
function numbers(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/\d+(?:\.\d+)?/g)) out.add(m[0]);
  return out;
}
/** What is wrong with a report, if anything: numbers the brief does not have, or a broken shape. */
function faults(rep: z.infer<typeof Report>, facts: string): string[] {
  const have = numbers(facts);
  // an ordinal on the ladder or in a list ("1st", "2nd") is the brief's number too
  const text = [rep.headline, ...rep.lead, rep.scored, rep.defended, rep.season, rep.playoffs, (rep as { fit?: string }).fit ?? "", rep.rotation, rep.weakness, rep.verdict,
    ...rep.glance.flatMap((g) => [g.title, g.sub]), rep.strength, rep.question, rep.risk, rep.look, rep.love].join(" ");
  const bad = [...numbers(text)].filter((n) => !have.has(n));
  const out = bad.length ? [`numbers not in the brief: ${bad.join(", ")}`] : [];
  if (rep.lead.length < 1 || rep.lead.length > 3) out.push("the lead is not two paragraphs");
  if ((rep as { fit?: string }).fit === "") out.push("an empty field");
  if (!rep.headline || !rep.scored || !rep.defended || !rep.rotation || !rep.weakness || !rep.verdict || !rep.strength || !rep.question || !rep.risk || !rep.look || !rep.love) out.push("an empty field");
  if (rep.glance.length !== 3 || rep.glance.some((g) => !g.title.trim() || !g.sub.trim())) out.push("glance is not three items with a title and a sub");
  if (/[*#_]|\n/.test(text)) out.push("markdown or a line break");
  return out;
}

const client = new Anthropic();
let tokensIn = 0, tokensOut = 0;

async function write(t: LeagueTeam): Promise<{ report: WrittenReport | null; why: string[] }> {
  const isBuilt = t.kind !== "season";
  const facts = isBuilt ? builtBrief(t) : brief(t);
  let why: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await client.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      thinking: { type: "adaptive" },
      output_config: { effort: "medium", format: zodOutputFormat(isBuilt ? BuiltReport : Report) },
      system: [{ type: "text", text: isBuilt ? SYSTEM_BUILT : SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: `The brief:\n\n${facts}` + (why.length ? `\n\nA first draft was rejected: ${why.join("; ")}. Every number must be copied from the brief exactly.` : "") }],
    });
    tokensIn += response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0);
    tokensOut += response.usage.output_tokens;
    if (response.stop_reason === "refusal") return { report: null, why: ["the model declined"] };
    const got = response.parsed_output as (Partial<z.infer<typeof Report>> & z.infer<typeof BuiltReport>) | null;
    // one shape for both kinds: a built team has no season or playoffs, a real one no section on fit
    const rep = got && { season: "", playoffs: "", ...got, fit: isBuilt ? got.fit : undefined } as z.infer<typeof Report> & { fit?: string };
    if (!rep) { why = [`no report came back (${response.stop_reason})`]; continue; }
    why = faults(rep, facts);
    if (!why.length) {
      const sections = (isBuilt ? [
        { title: "How they would score", body: rep.scored }, { title: "How they would defend", body: rep.defended },
        { title: "How the pieces fit", body: rep.fit ?? "" },
        { title: "The rotation", body: rep.rotation }, { title: "Where they could be had", body: rep.weakness },
      ] : [
        { title: "How they scored", body: rep.scored }, { title: "How they defended", body: rep.defended },
        { title: "The season, game by game", body: rep.season }, { title: "The playoffs", body: rep.playoffs },
        { title: "The rotation", body: rep.rotation }, { title: "Where they could be had", body: rep.weakness },
      ]).filter((s) => s.body.trim());
      return { report: { headline: rep.headline.trim(), lead: rep.lead.map((x) => x.trim()), sections, verdict: rep.verdict.trim(),
        glance: rep.glance.map((g) => ({ title: g.title.trim(), sub: g.sub.trim() })), takeaways: { strength: rep.strength.trim(), question: rep.question.trim(), risk: rep.risk.trim() },
        look: rep.look.trim(), love: rep.love.trim() }, why: [] };
    }
  }
  return { report: null, why };
}

async function main() {
  const file: Reports = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { dataVersion: def.dataVersion, model: MODEL, reports: {} };
  if (file.dataVersion !== def.dataVersion) { console.log("reports.json was written from different data: starting again"); file.reports = {}; file.dataVersion = def.dataVersion; }
  file.model = MODEL;
  const redo = args.includes("--redo");
  let todo: LeagueTeam[];
  if (flag("--ids")) {
    todo = flag("--ids")!.split(",").map((id) => real.find((t) => t.id === id) ?? built.find((t) => t.id === id)).filter((t): t is LeagueTeam => !!t);
    const missing = flag("--ids")!.split(",").filter((id) => !todo.some((t) => t.id === id));
    if (missing.length) console.log(`skipped (not a real team with a record, and not a built team whose players all have notes): ${missing.join(", ")}`);
  } else if (args.includes("--built")) todo = built;
  else if (flag("--sample")) {
    // a spread: the teams anyone would look up first, then evenly through the seasons
    const n = Number(flag("--sample")) || 20;
    const first = ["S:1996:CHI", "S:2016:GSW", "S:1960:BOS", "S:2004:POR", "S:1986:BOS", "S:2025:OKC"].map((id) => real.find((t) => t.id === id)).filter((t): t is LeagueTeam => !!t);
    const rest = [...real].filter((t) => !first.includes(t)).sort((a, b) => a.id.localeCompare(b.id));
    todo = [...first, ...Array.from({ length: Math.max(0, n - first.length) }, (_, i) => rest[Math.floor(((i + 0.5) * rest.length) / (n - first.length))])].slice(0, n);
  } else if (args.includes("--all")) todo = real;
  else { console.log("say which teams: --sample N, --ids a,b or --all"); return; }
  if (!redo) todo = todo.filter((t) => !file.reports[t.id]);
  if (args.includes("--brief")) { for (const t of todo) console.log(`\n--- ${t.id}\n${t.kind === "season" ? brief(t) : builtBrief(t)}`); return; }
  console.log(`writing ${todo.length} reports with ${MODEL}`);
  const failed: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const t = todo[next++];
      try {
        const { report, why } = await write(t);
        if (report) file.reports[t.id] = report; else failed.push(`${t.id}: ${why.join("; ")}`);
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError) throw e;
        if (e instanceof Anthropic.RateLimitError) failed.push(`${t.id}: rate limited, run again`);
        else if (e instanceof Anthropic.APIError) failed.push(`${t.id}: API error ${e.status} ${e.message.slice(0, 300)}`);
        else throw e;
      }
      // saved as it goes, so a run that stops can be picked up
      const sorted = Object.fromEntries(Object.entries(file.reports).sort(([a], [b]) => a.localeCompare(b)));
      writeFileSync(OUT, JSON.stringify({ ...file, reports: sorted }) + "\n");
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  console.log(`done: ${Object.keys(file.reports).length} reports on file; ${tokensIn.toLocaleString()} tokens in, ${tokensOut.toLocaleString()} out`);
  if (failed.length) console.log(`left with the rule-written text (${failed.length}):\n  ${failed.join("\n  ")}`);
}
main();
