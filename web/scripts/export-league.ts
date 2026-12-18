// Build the Daily Cup's team pool (src/lib/leagueDef.ts) into public/data/pool.json.
// Run after pipeline/build.py, whenever the data, the roster engine or the simulation changes:  npx tsx scripts/export-league.ts  (about 6 minutes)
// scripts/smoke.ts fails if pool.json was built from different data.
import { readFileSync, writeFileSync } from "node:fs";
import { hydrate } from "../src/lib/data";
import { anchorSeasonTeams } from "../src/lib/anchor";
import { measurePower } from "../src/lib/power";
import { buildLeagueDef, fingerprint } from "../src/lib/leagueDef";

const text = readFileSync(new URL("../public/data/universe.json", import.meta.url), "utf8");
const t0 = performance.now();
const U = hydrate(JSON.parse(text));
const def = buildLeagueDef(U, fingerprint(text));
// Anchor the real season teams to their real net rating (src/lib/anchor.ts). The ratings come from the pipeline's
// team export, written by the same build.py run as universe.json.
{
  const csv = readFileSync(new URL("../../data/export/team_season.csv", import.meta.url), "utf8").trim().split(/\r?\n/); // the pipeline writes CRLF
  const head = csv[0].split(",");
  const at = (name: string) => head.indexOf(name);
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
  const a = anchorSeasonTeams(def, U, real);
  console.log(`anchors: ${a.anchored} season teams fitted to real net rating; margin error ${a.rmsBefore.toFixed(1)} → ${a.rmsAfter.toFixed(1)} points (rms), ${a.slope.toFixed(0)} points per unit of edge${a.unmatched.length ? `; no real rating for ${a.unmatched.join(", ")}` : ""}`);
}
// Strength by results, once the anchors are in: what the Ladder is ordered by and the cups are seeded by (src/lib/power.ts).
{
  const p = measurePower(def, U);
  console.log(`power: ${p.games.toLocaleString()} games on neutral terms; spread ${p.spread.toFixed(1)} points (sd); +${p.offset.toFixed(1)} to read against an average real team`);
  console.log(`  repeats across two halves of the schedule: power r=${p.reliability.power.toFixed(3)} · own-rules edge r=${p.reliability.home.toFixed(2)}\n  ${p.top.join(" · ")}`);
}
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
