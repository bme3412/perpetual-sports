// Export the challenge library (src/lib/challenges.ts) to data/export/roster_challenge.csv and
// roster_constraint.csv, matching db/schema.sql. Run after pipeline/build.py:  npx tsx scripts/export-challenges.ts
import { writeFileSync } from "node:fs";
import { CHALLENGES } from "../src/lib/challenges";

const out = new URL("../../data/export/", import.meta.url);
const q = (v: unknown) => {
  if (v == null) return "";
  const s = typeof v === "string" ? v : typeof v === "boolean" ? String(v) : typeof v === "number" ? String(v) : JSON.stringify(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (header: string[], rows: unknown[][]) => [header.join(","), ...rows.map((r) => r.map(q).join(","))].join("\n") + "\n";

writeFileSync(
  new URL("roster_challenge.csv", out),
  csv(
    ["challenge_id", "title", "category", "objective", "roster_size", "rules", "status"],
    CHALLENGES.map((c) => [c.id, c.title, c.category, c.objective, c.size, c.rules, c.status]),
  ),
);

const rows: unknown[][] = [];
for (const c of CHALLENGES) {
  c.rules.candidate.forEach((r, i) => rows.push([c.id, i, "candidate", r.kind, r, true]));
  c.rules.roster.forEach((r, i) => rows.push([c.id, i, "roster", r.kind, r, true]));
  c.rules.prefer.forEach((p, i) => rows.push([c.id, i, "prefer", p.rule.kind, p, false]));
}
writeFileSync(new URL("roster_constraint.csv", out), csv(["challenge_id", "ordinal", "layer", "kind", "params", "is_hard"], rows));
console.log(`roster_challenge=${CHALLENGES.length} roster_constraint=${rows.length}`);
