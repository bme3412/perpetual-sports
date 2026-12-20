// Makes the two pictures on a team's feature page (components/feature.tsx), once, with OpenAI's image model, into
// public/art/<team id>/ and public/data/art.json.
//
//   npx tsx scripts/make-art.ts --ids S:2025:OKC           both pictures for the named teams
//   npx tsx scripts/make-art.ts --ids S:2025:OKC --brief   print what would be asked for, and stop
//   add --redo to make again pictures that exist, --only hero (or closing) for one of the two
//
// Needs OPENAI_API_KEY, in the environment or in web/.env.local. What is sent is public: a player's and a team's name, the season, the team's colors.
// The pictures are illustrations and the page says so. If the service declines a picture, it is left out and
// the page uses the player's portrait in its place: the request is not reworded to get round a refusal.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import OpenAI from "openai";
import { hydrate } from "../src/lib/data";
import type { Art, TeamArt } from "../src/lib/art";
import type { LeagueDef, LeagueTeam } from "../src/lib/leagueDef";
import type { Stint } from "../src/lib/types";

// the key may live in web/.env.local (git-ignored), so it need not be in the shell
const ENV = new URL("../.env.local", import.meta.url);
if (!process.env.OPENAI_API_KEY && existsSync(ENV)) process.loadEnvFile(ENV);

const MODEL = "gpt-image-2.6-sunburst";
const SIZE = "1536x1024";
const PUBLIC = new URL("../public/", import.meta.url);
const OUT = new URL("data/art.json", PUBLIC);
const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1] ?? ""; };

const U = hydrate(JSON.parse(readFileSync(new URL("data/universe.json", PUBLIC), "utf8")));
const def: LeagueDef = JSON.parse(readFileSync(new URL("data/pool.json", PUBLIC), "utf8"));

/** A color as a word a painter would use, beside its hex. */
function colorName(hex: string): string {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 510;
  if (max - min < 28) return l < 0.2 ? "black" : l > 0.8 ? "white" : "grey";
  const h = max === r ? ((g - b) / (max - min) + 6) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
  const name = h < 0.35 || h >= 5.6 ? "red" : h < 0.6 ? "orange" : h < 1.4 ? "gold" : h < 2.8 ? "green" : h < 3.15 ? "teal" : h < 4.4 ? "blue" : h < 5 ? "purple" : "crimson";
  return `${l < 0.3 ? "dark " : ""}${name}`;
}

/** What each picture is asked to show, from what the pool knows of the team. */
function prompts(t: LeagueTeam): { hero: string; closing: string; star: Stint } {
  const roster = t.roster.map((id) => U.stintById.get(id)).filter((s): s is Stint => !!s);
  // the leading man: the starter who scored most
  const star = [...roster.slice(0, 5)].sort((a, b) => (b.ppg ?? 0) - (a.ppg ?? 0))[0];
  const season = `${star.season - 1}–${String(star.season).slice(2)}`;
  const colors = `${colorName(t.c1)} (${t.c1}) and ${colorName(t.c2)} (${t.c2})`;
  const champion = roster.some((s) => s.ring);
  const hero =
    `A photorealistic editorial sports portrait for a magazine feature on the ${season} ${star.teamName} basketball team. ` +
    `${star.player.name}, age ${star.age ?? "in his prime"}, as he looked in the ${season} season, seen from the chest up, in the team's standard home game uniform of that season (the team's colors are ${colors}), ` +
    `looking up and away to the left with a calm, focused expression. Dramatic arena lighting from above, a dark blurred arena crowd behind him. ` +
    `Composition: the player fills the right half of a wide frame; the left half is dark, out of focus and empty, because a headline will be printed over it. ` +
    `No text, captions, lettering or watermark anywhere in the image.`;
  const closing = champion
    ? `A photorealistic editorial sports photograph for a magazine feature: ${star.player.name} of the ${season} ${star.teamName} celebrating a championship on the court with teammates, ` +
      `holding a golden basketball championship trophy, confetti in ${colors} falling, joyful faces, arena lights. ` +
      `Composition: the group and the trophy fill the left half of a wide frame; the right half is dark, out of focus and empty, because text will be printed over it. ` +
      `No text, captions, lettering or watermark anywhere in the image.`
    : `A photorealistic editorial photograph for a magazine feature on the ${season} ${star.teamName}: an empty basketball arena after a game, the court lit from above, ` +
      `seats in shadow, accents of ${colors} in the lighting. Nobody in the frame. ` +
      `Composition: the lit court on the left half of a wide frame; the right half dark and empty, because text will be printed over it. ` +
      `No text, captions, lettering or watermark anywhere in the image.`;
  return { hero, closing, star };
}

async function main() {
  const ids = (flag("--ids") ?? "").split(",").filter(Boolean);
  if (!ids.length) { console.log("say which teams: --ids S:2025:OKC"); return; }
  const only = flag("--only");
  const kinds = (["hero", "closing"] as const).filter((k) => !only || only === k);
  const file: Art = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : { version: 1, teams: {} };
  const teams = ids.map((id) => def.teams.find((t) => t.id === id)).filter((t): t is LeagueTeam => !!t);
  if (teams.length !== ids.length) console.log(`not in the pool: ${ids.filter((id) => !teams.some((t) => t.id === id)).join(", ")}`);
  if (args.includes("--brief")) {
    for (const t of teams) { const p = prompts(t); console.log(`\n--- ${t.id} (${p.star.player.name})\nhero: ${p.hero}\n\nclosing: ${p.closing}`); }
    return;
  }
  const client = new OpenAI();
  let tokensOut = 0;
  for (const t of teams) {
    const p = prompts(t);
    const dir = `art/${t.id.replace(/:/g, "-")}`;
    mkdirSync(new URL(`${dir}/`, PUBLIC), { recursive: true });
    const entry: TeamArt = { ...(file.teams[t.id] ?? {}) };
    entry.prompts = { ...(entry.prompts ?? {}) };
    for (const kind of kinds) {
      if (entry[kind] && !args.includes("--redo")) { console.log(`${t.id} ${kind}: already made`); continue; }
      try {
        const res = await client.images.generate({ model: MODEL, prompt: p[kind], size: SIZE, quality: "high", output_format: "webp", output_compression: 82 });
        const b64 = res.data?.[0]?.b64_json;
        if (!b64) throw new Error("no image came back");
        writeFileSync(new URL(`${dir}/${kind}.webp`, PUBLIC), Buffer.from(b64, "base64"));
        entry[kind] = `/${dir}/${kind}.webp`;
        entry.prompts[kind] = p[kind];
        entry.model = res.model ?? MODEL;
        entry.made = new Date().toISOString().slice(0, 10);
        tokensOut += res.usage?.output_tokens ?? 0;
        console.log(`${t.id} ${kind}: made (${res.usage?.output_tokens ?? "?"} output tokens)`);
      } catch (e) {
        if (e instanceof OpenAI.AuthenticationError) throw e;
        // a refusal is the service's answer: the picture is left out and the page uses the portrait
        const code = e instanceof OpenAI.APIError ? `${e.status} ${e.code ?? ""} ${e.message}` : String(e);
        // a picture made before stays as it was
        console.log(`${t.id} ${kind}: not made${entry[kind] ? ", the earlier one is kept" : ""} (${code.slice(0, 240)})`);
      }
    }
    file.teams[t.id] = entry;
    writeFileSync(OUT, JSON.stringify(file) + "\n");
  }
  console.log(`done: ${tokensOut.toLocaleString()} image output tokens in all`);
}
main();
