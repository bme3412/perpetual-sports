// Build the All-Time League's team list (src/lib/leagueDef.ts) into public/data/league.json.
// Run after pipeline/build.py, whenever the data or the roster engine changes:  npx tsx scripts/export-league.ts
// scripts/smoke.ts fails if league.json no longer matches what this script would write.
import { readFileSync, writeFileSync } from "node:fs";
import { hydrate } from "../src/lib/data";
import { buildLeagueDef, fingerprint } from "../src/lib/leagueDef";

const text = readFileSync(new URL("../public/data/universe.json", import.meta.url), "utf8");
const def = buildLeagueDef(hydrate(JSON.parse(text)), fingerprint(text));
writeFileSync(new URL("../public/data/league.json", import.meta.url), JSON.stringify(def, null, 1) + "\n");
const byEra: Record<string, number> = {};
def.teams.forEach((t) => (byEra[t.homeEra] = (byEra[t.homeEra] ?? 0) + 1));
console.log(`league.json: ${def.teams.length} teams, data ${def.dataVersion}, home eras ${JSON.stringify(byEra)}`);
