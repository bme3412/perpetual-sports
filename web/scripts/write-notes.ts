// Writes a short scouting note on single player-seasons, once, with Claude, into public/data/notes.json.
//
//   npx tsx scripts/write-notes.ts --teams T:usa-1992,T:world   every player-season on those teams' rosters
//   npx tsx scripts/write-notes.ts --all                        every player-season on a roster that is not a real season team
//   add --redo to write again over notes that exist, --brief to print the facts and stop
//
// A note belongs to the season, not to a team: Michael Jordan's 1990-91 is written once and serves every roster it
// is on. The reports on teams that never played are then written from their players' notes
// (scripts/write-reports.ts). The model writes from the season's facts alone (all Observed, in universe.json), and
// every number in a note has to be a number in its brief: a note that fails is written once more and then left
// out. Needs ANTHROPIC_API_KEY. Sends public statistics only.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { hydrate } from "../src/lib/data";
import type { LeagueDef } from "../src/lib/leagueDef";
import type { Notes, PlayerNote } from "../src/lib/notes";
import type { Stint, Universe } from "../src/lib/types";

const MODEL = "claude-opus-5-5";
const OUT = new URL("../public/data/notes.json", import.meta.url);

const ord = (n: number) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const one = (v: number | null | undefined) => (v == null ? null : v.toFixed(1));
const pct = (v: number | null | undefined) => (v == null ? null : `${(v * 100).toFixed(1)}%`);

/** The honours of a season, as the record gives them. */
export const honours = (s: Stint) => [s.mvp ? "Most Valuable Player" : "", s.dpoy ? "Defensive Player of the Year" : "", s.smoy ? "Sixth Man of the Year" : "", s.roy ? "Rookie of the Year" : "",
  s.allNba ? `All-NBA ${s.allNba} team` : "", s.allDef ? `All-Defensive ${s.allDef} team` : "", s.allStar ? "All-Star" : "", ...(s.traded ? s.splitAwards.map((a) => `${a} (for the whole season, with two clubs)`) : [])].filter(Boolean);

const REGULAR = 24; // minutes a game to be ranked among the league's regulars
const RANKED: [keyof Stint, string][] = [["ppg", "points"], ["rpg", "rebounds"], ["apg", "assists"], ["spg", "steals"], ["bpg", "blocks"], ["tsp", "true shooting"]];

/** The facts of one player-season, as labelled lines: the model's only source. */
export function noteBrief(s: Stint, U: Universe): string {
  const p = s.player, lines: string[] = [];
  const add = (label: string, v: string | null | undefined | false) => { if (v) lines.push(`${label}: ${v}`); };
  const lg = U.league.get(s.season);
  add("Player", `${p.name}${s.pos ? `, ${s.pos}` : ""}${p.ht ? `, ${Math.floor(p.ht / 12)} ft ${p.ht % 12} in` : ""}${p.wt ? `, ${p.wt} lb` : ""}`);
  add("Season", `${s.season - 1}–${String(s.season).slice(2)}, with the ${s.teamName}${s.traded ? " (he was traded during the season: these numbers are his games for this club only)" : ""}`);
  add("Age", s.age != null ? `${s.age}` : null);
  add("Year in the league", s.exp != null ? (s.exp === 1 ? "his 1st: a rookie" : `his ${ord(s.exp)}`) : null);
  add("From", p.nations.length ? p.nations.join(" / ") : null);
  add("Drafted", p.draft?.pick != null ? `${ord(p.draft.pick)} pick of ${p.draft.year}` : p.undrafted ? "undrafted" : null);
  add("His team", s.teamW != null && s.teamL != null ? `${s.teamW}–${s.teamL}${lg?.champion === s.team ? ", won the championship" : lg?.runnerUp === s.team ? ", lost the Finals" : ""}` : null);
  add("Games", s.g != null ? `${s.g}${s.gs != null ? `, ${s.gs} started` : ""}${lg?.games ? ` (of ${lg.games} in the season)` : ""}` : null);
  add("Per game", ([[s.mpg, "minutes"], [s.ppg, "points"], [s.rpg, "rebounds"], [s.apg, "assists"], [s.spg, "steals"], [s.bpg, "blocks"], [s.tov, "turnovers"]] as const)
    .filter(([v]) => v != null).map(([v, k]) => `${one(v)} ${k}`).join(", "));
  add("Shooting", [s.fgp != null ? `${pct(s.fgp)} from the field on ${one(s.fga)} shots a game` : "",
    s.fg3a != null ? (s.fg3a >= 0.3 ? `${pct(s.fg3p)} on ${one(s.fg3a)} threes a game` : "almost no threes") : "no three-point line or no record of threes",
    s.ftp != null ? `${pct(s.ftp)} on ${one(s.fta)} free throws a game` : ""].filter(Boolean).join("; "));
  add("True shooting", s.tsp != null ? `${pct(s.tsp)}${s.rts != null ? `, ${Math.abs(s.rts * 100).toFixed(1)} points ${s.rts >= 0 ? "above" : "below"} the league average` : ""}` : null);
  add("Share of his team's possessions he used", s.usg != null ? `${s.usg.toFixed(1)}% (20% is an even share)` : null);
  add("Box plus-minus", s.bpm != null ? `${s.bpm >= 0 ? "+" : "−"}${Math.abs(s.bpm).toFixed(1)}${s.obpm != null && s.dbpm != null ? ` (offence ${s.obpm >= 0 ? "+" : "−"}${Math.abs(s.obpm).toFixed(1)}, defence ${s.dbpm >= 0 ? "+" : "−"}${Math.abs(s.dbpm).toFixed(1)}); 0 is an average player` : ""}` : null);
  add("Win shares", s.ws != null ? `${s.ws.toFixed(1)}` : null);
  const hon = honours(s);
  add("Honours that season", hon.length ? hon.join(", ") : "none");
  add("Share of the MVP vote", s.mvpShare > 0 && !s.traded ? `${(s.mvpShare * 100).toFixed(1)}%` : null);
  add("Career, in all", `${p.allStars} All-Star selection${p.allStars === 1 ? "" : "s"}, ${p.rings} championship${p.rings === 1 ? "" : "s"}${p.mvps ? `, ${p.mvps} MVP award${p.mvps === 1 ? "" : "s"}` : ""}${p.hof ? "; in the Hall of Fame" : ""}`);
  // where he stood among the league's regulars that season
  const peers = U.stints.filter((x) => x.season === s.season && (x.mpg ?? 0) >= REGULAR);
  if ((s.mpg ?? 0) >= REGULAR) {
    const ranks: string[] = [];
    for (const [k, label] of RANKED) {
      const v = s[k] as number | null;
      if (v == null) continue;
      const rank = 1 + peers.filter((x) => ((x[k] as number | null) ?? -1) > v).length;
      if (rank <= 20) ranks.push(`${ord(rank)} in ${label}`);
    }
    add(`Among the league's ${peers.length} regulars (${REGULAR} minutes a game or more)`, ranks.length ? ranks.join(", ") : "outside the top 20 in points, rebounds, assists, steals, blocks and true shooting");
  }
  const A = s.A;
  lines.push(`The site's own estimates of him that season, for your judgement only (do not quote these numbers): scoring ${A.sco ?? "?"}, shooting ${A.sho ?? "?"}, playmaking ${A.pla ?? "?"}, rebounding ${A.reb ?? "?"}, defence ${A.def ?? "?"}, rim protection ${A.rim ?? "?"}, on a scale where 50 is an ordinary regular and 90 is among the best of his time${s.tags.length ? `; style: ${s.tags.join(", ")}` : ""}.`);
  return lines.join("\n");
}

const SYSTEM = `You are writing for Perpetual Sports, a site that stages an endless cup between basketball teams from every era. Its rosters are made of single player-seasons: one man as he was in one year. You are writing the scouting note on one such season, from that season as it actually happened.

The note is read on the player's card, and it is also what the site's team reports are built from: when this season is put on a roster with eleven others, the writer of that team's report will know this player only through your note. So say what kind of player he was that year and what a team gets from him: how he scored, whether he made others better, what he did on defence and on the glass, how much of the offence he took, and what he could not do. Be specific and plain, past tense, no hype and no clichés. British spelling (offence, defence, centre).

You will be given a brief of facts about the season. The brief is your only source:
- Use only what the brief states. Do not add games, injuries, trades, coaches, nicknames, team-mates, quotes or history from your own memory, even where you are sure of them.
- Copy every number exactly as the brief gives it, in digits. Do not round, add, subtract or work out new figures, and do not turn a number into words. Leave numbers out freely; three or four well-chosen figures are enough.
- The site's own estimates at the end of the brief are there to guide your judgement of his strengths and weaknesses. Never quote them or mention that they exist.
- Reasoning about what the facts mean together is the point (a centre with no threes and many free throws lived at the rim; a guard with a high share of possessions and low assists looked for his own shot). Keep it tied to the facts.
- Where the record is thin (early seasons have no steals, blocks or threes), do not guess at what is missing.

What to write:
- note: 45 to 75 words, two to four sentences.
- gives: what he brings to any team, at most 10 words, no full stop.
- lacks: what he does not bring, at most 10 words, no full stop. Be honest and proportionate: for a great season name the small thing, and do not invent a flaw the numbers do not show.

Plain prose: no lists, no headings, no markdown.`;

const Note = z.object({ note: z.string(), gives: z.string(), lacks: z.string() });

const numbers = (text: string) => new Set([...text.matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]));
function faults(n: z.infer<typeof Note>, facts: string): string[] {
  // the estimates are in the brief for judgement only: a number that appears nowhere else in it is not his to quote
  const have = numbers(facts.split("\n").filter((l) => !l.startsWith("The site's own estimates")).join("\n"));
  const text = [n.note, n.gives, n.lacks].join(" ");
  const bad = [...numbers(text)].filter((x) => !have.has(x));
  const out = bad.length ? [`numbers not in the brief: ${bad.join(", ")}`] : [];
  if (!n.note.trim() || !n.gives.trim() || !n.lacks.trim()) out.push("an empty field");
  if (/[*#_]|\n/.test(text)) out.push("markdown or a line break");
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name: string) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1] ?? ""; };
  const U = hydrate(JSON.parse(readFileSync(new URL("../public/data/universe.json", import.meta.url), "utf8")));
  const def: LeagueDef = JSON.parse(readFileSync(new URL("../public/data/pool.json", import.meta.url), "utf8"));
  const file: Notes = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { dataVersion: def.dataVersion, model: MODEL, notes: {} };
  if (file.dataVersion !== def.dataVersion) { console.log("notes.json was written from different data: starting again"); file.notes = {}; file.dataVersion = def.dataVersion; }
  file.model = MODEL;
  const teams = flag("--teams") ? flag("--teams")!.split(",").map((id) => def.teams.find((t) => t.id === id)).filter((t) => !!t)
    : args.includes("--all") ? def.teams.filter((t) => t.kind !== "season") : null;
  if (!teams) { console.log("say which: --teams a,b or --all"); return; }
  let todo = [...new Set(teams.flatMap((t) => t.roster))].map((id) => U.stintById.get(id)).filter((s): s is Stint => !!s);
  if (!args.includes("--redo")) todo = todo.filter((s) => !file.notes[s.id]);
  if (args.includes("--brief")) { for (const s of todo.slice(0, 5)) console.log(`\n--- ${s.id}\n${noteBrief(s, U)}`); console.log(`\n${todo.length} to write`); return; }
  console.log(`writing ${todo.length} notes with ${MODEL}`);
  const client = new Anthropic();
  let tokensIn = 0, tokensOut = 0, next = 0;
  const failed: string[] = [];
  const write = async (s: Stint): Promise<{ note: PlayerNote | null; why: string[] }> => {
    const facts = noteBrief(s, U);
    let why: string[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await client.messages.parse({
        model: MODEL, max_tokens: 8000, thinking: { type: "adaptive" },
        output_config: { effort: "low", format: zodOutputFormat(Note) },
        system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: `The brief:\n\n${facts}` + (why.length ? `\n\nA first draft was rejected: ${why.join("; ")}. Every number must be copied from the brief exactly.` : "") }],
      });
      tokensIn += response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0);
      tokensOut += response.usage.output_tokens;
      if (response.stop_reason === "refusal") return { note: null, why: ["the model declined"] };
      const n = response.parsed_output;
      if (!n) { why = [`no note came back (${response.stop_reason})`]; continue; }
      why = faults(n, facts);
      if (!why.length) return { note: { note: n.note.trim(), gives: n.gives.trim().replace(/\.$/, ""), lacks: n.lacks.trim().replace(/\.$/, "") }, why: [] };
    }
    return { note: null, why };
  };
  const worker = async () => {
    while (next < todo.length) {
      const s = todo[next++];
      try {
        const { note, why } = await write(s);
        if (note) file.notes[s.id] = note; else failed.push(`${s.id}: ${why.join("; ")}`);
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError) throw e;
        if (e instanceof Anthropic.RateLimitError) failed.push(`${s.id}: rate limited, run again`);
        else if (e instanceof Anthropic.APIError) failed.push(`${s.id}: API error ${e.status}`);
        else throw e;
      }
      const sorted = Object.fromEntries(Object.entries(file.notes).sort(([a], [b]) => a.localeCompare(b)));
      writeFileSync(OUT, JSON.stringify({ ...file, notes: sorted }) + "\n");
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(`done: ${Object.keys(file.notes).length} notes on file; ${tokensIn.toLocaleString()} tokens in, ${tokensOut.toLocaleString()} out`);
  if (failed.length) console.log(`not written (${failed.length}):\n  ${failed.join("\n  ")}`);
}
// run only as a script: scripts/write-reports.ts imports the brief
if (process.argv[1]?.endsWith("write-notes.ts")) main();
