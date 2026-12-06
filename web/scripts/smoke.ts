// Headless check: every ready challenge generates a fully compliant roster, deterministically.
import { readFileSync } from "node:fs";
import { hydrate } from "../src/lib/data";
import { CHALLENGES } from "../src/lib/challenges";
import { generate, evaluate, OBJECTIVES, rosterCompliance, explain } from "../src/lib/optimizer";

const U = hydrate(JSON.parse(readFileSync(new URL("../public/data/universe.json", import.meta.url), "utf8")));
let failures = 0;
for (const c of CHALLENGES.filter((c) => c.status === "ready")) {
  const t0 = performance.now();
  const input = { rules: c.rules, objective: c.objective, size: c.size };
  const res = generate(input, U);
  const ms = performance.now() - t0;
  const again = generate(input, U).roster.map((s) => s.id).join();
  const comp = rosterCompliance(res.roster, c.rules, c.size, U);
  const ok = comp.every((x) => x.ok) && again === res.roster.map((s) => s.id).join();
  if (!ok) failures++;
  const ev = evaluate(res.roster, res.scores, OBJECTIVES[c.objective]);
  console.log(`${ok ? "ok " : "FAIL"} ${c.title.padEnd(32)} ${ms.toFixed(0).padStart(5)}ms elig=${res.eligiblePlayers}${res.group ? " group=" + res.group : ""}`);
  console.log("     " + res.roster.slice(0, 5).map((s) => `${s.player.name} ${s.season}${s.pos ? " " + s.pos : ""}`).join(" | "));
  console.log("     bench: " + res.roster.slice(5).map((s) => `${s.player.name.split(" ").slice(-1)[0]} ${s.season}`).join(", "));
  if (!ok) console.log(comp.filter((x) => !x.ok));
  if (c.id === "franchise-bos") {
    console.log("     fit:", ev.fit.map((f) => `${f.label} ${f.delta.toFixed(1)}`).join("; "));
    const ex = explain(res.roster, res, input, U);
    console.log("     explain[0]:", ex[0].reason, ex[0].alternatives.map((a) => `${a.stint.player.name} ${a.stint.season} ${a.deltaValue.toFixed(1)}`));
  }
}
process.exit(failures ? 1 : 0);
