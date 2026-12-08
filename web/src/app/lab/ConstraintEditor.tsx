"use client";
import { useMemo, useState } from "react";
import type { CandidateRule, CareerField, RosterRule, SeasonStat } from "@/lib/rules";
import type { AttrKey, Position, Universe } from "@/lib/types";
import { ATTR_LABEL, POSITIONS } from "@/lib/types";

type Template =
  | "franchise" | "conference" | "division" | "maxPerFranchise"
  | "decade" | "seasons" | "minDecades"
  | "age" | "position" | "heightMin" | "heightMax" | "weight" | "college"
  | "draftYear" | "draftRound" | "draftPick" | "undrafted"
  | "noMvp" | "noRing" | "noAllStar" | "hof" | "career"
  | "seasonFlag" | "stat" | "attr" | "tag";

const TEMPLATES: { id: Template; label: string; group: string }[] = [
  { id: "franchise", label: "Franchise", group: "Team" },
  { id: "conference", label: "Conference (as aligned that season)", group: "Team" },
  { id: "division", label: "Division (as aligned that season)", group: "Team" },
  { id: "maxPerFranchise", label: "Max players per franchise", group: "Team" },
  { id: "decade", label: "Decade", group: "Era" },
  { id: "seasons", label: "Season range", group: "Era" },
  { id: "minDecades", label: "Minimum decades represented", group: "Era" },
  { id: "age", label: "Age range", group: "Player" },
  { id: "position", label: "Position", group: "Player" },
  { id: "heightMin", label: "Minimum height", group: "Player" },
  { id: "heightMax", label: "Maximum height", group: "Player" },
  { id: "weight", label: "Weight range", group: "Player" },
  { id: "college", label: "College", group: "Player" },
  { id: "draftYear", label: "Draft class", group: "Draft" },
  { id: "draftRound", label: "Draft round", group: "Draft" },
  { id: "draftPick", label: "Draft pick range", group: "Draft" },
  { id: "undrafted", label: "Undrafted (verified)", group: "Draft" },
  { id: "noMvp", label: "No career MVP", group: "Achievements" },
  { id: "noRing", label: "No career championship", group: "Achievements" },
  { id: "noAllStar", label: "Never an All-Star", group: "Achievements" },
  { id: "hof", label: "Hall of Famers only", group: "Achievements" },
  { id: "career", label: "Career achievement range", group: "Achievements" },
  { id: "seasonFlag", label: "Season achievement", group: "Season" },
  { id: "stat", label: "Statistical threshold", group: "Season" },
  { id: "attr", label: "Attribute range", group: "Season" },
  { id: "tag", label: "Playing style", group: "Season" },
];

const CAREER_FIELDS: [CareerField, string][] = [
  ["rings", "Championships"], ["mvps", "MVPs"], ["allStars", "All-Star selections"], ["allNba", "All-NBA selections"],
  ["allDef", "All-Defense selections"], ["dpoys", "DPOY awards"], ["franchiseCount", "Franchises"], ["seasons", "Seasons played"],
];
const FLAGS: [string, string][] = [
  ["allStar", "All-Star"], ["ring", "Championship"], ["mvp", "MVP"], ["dpoy", "DPOY"], ["smoy", "Sixth Man"],
  ["roy", "Rookie of the Year"], ["allNba", "All-NBA"], ["allDef", "All-Defense"], ["rookie", "Rookie season"], ["final", "Final season (retired)"],
];
const STATS: [SeasonStat, string][] = [
  ["ppg", "Points / game"], ["rpg", "Rebounds / game"], ["apg", "Assists / game"], ["spg", "Steals / game"],
  ["bpg", "Blocks / game"], ["fg3p", "3P%"], ["fg3a", "3PA / game"], ["ftp", "FT%"], ["tsp", "TS%"], ["per", "PER"],
  ["bpm", "BPM"], ["ws48", "WS/48"], ["mpg", "Minutes / game"], ["g", "Games"], ["usg", "Usage %"],
];
const ATTRS: AttrKey[] = ["sco", "sho", "pla", "reb", "def", "rim", "ath", "ovr", "grt"];

const inputCls = "border-b border-ink bg-transparent py-1 font-serif text-[1rem]";

export function ConstraintEditor({
  U, onAddCandidate, onAddRoster,
}: { U: Universe; onAddCandidate: (r: CandidateRule) => void; onAddRoster: (r: RosterRule) => void }) {
  const [t, setT] = useState<Template>("franchise");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [c, setC] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const divisions = useMemo(() => [...new Set(U.stints.map((s) => s.div).filter((d): d is string => !!d))].sort(), [U]);
  const tags = useMemo(() => [...new Set(U.stints.flatMap((s) => s.tags))].sort(), [U]);

  const reset = (next: Template) => {
    setT(next);
    setA("");
    setB("");
    setC("");
    setErr(null);
  };

  /** Parse an optional number; returns NaN marker for invalid text so add() can reject it. */
  const num = (v: string): number | undefined | null => {
    if (v.trim() === "") return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const add = () => {
    setErr(null);
    const need = (v: string, what: string) => {
      if (!v) throw new Error(`Choose ${what}.`);
      return v;
    };
    const range = (lo: string, hi: string, what: string) => {
      const min = num(lo), max = num(hi);
      if (min === null || max === null) throw new Error(`${what} must be a number.`);
      if (min == null && max == null) throw new Error(`Enter a minimum, a maximum, or both.`);
      if (min != null && max != null && min > max) throw new Error(`Minimum is above maximum.`);
      return { min, max };
    };
    const one = (v: string, what: string) => {
      const n = num(v);
      if (n == null) throw new Error(`${what} must be a number.`);
      return n;
    };
    try {
      switch (t) {
        case "franchise": return onAddCandidate({ kind: "franchise", ids: [need(a, "a franchise")] });
        case "conference": return onAddCandidate({ kind: "conference", value: need(a, "a conference") as "East" | "West" });
        case "division": return onAddCandidate({ kind: "division", value: need(a, "a division") });
        case "maxPerFranchise": return onAddRoster({ kind: "maxPerFranchise", n: one(a, "Maximum") });
        case "decade": return onAddCandidate({ kind: "decades", values: [Number(need(a, "a decade"))] });
        case "seasons": {
          const { min, max } = range(a, b, "Season");
          return onAddCandidate({ kind: "seasons", from: min, to: max });
        }
        case "minDecades": return onAddRoster({ kind: "minDecades", n: one(a, "Decades") });
        case "age": return onAddCandidate({ kind: "age", ...range(a, b, "Age") });
        case "position": return onAddCandidate({ kind: "position", any: [need(a, "a position") as Position] });
        case "heightMin": return onAddCandidate({ kind: "height", min: one(a, "Height") });
        case "heightMax": return onAddCandidate({ kind: "height", max: one(a, "Height") });
        case "weight": return onAddCandidate({ kind: "weight", ...range(a, b, "Weight") });
        case "college": return onAddCandidate({ kind: "college", any: [need(a.trim(), "a college")] });
        case "draftYear": return onAddCandidate({ kind: "draftYear", values: [one(a, "Draft year")] });
        case "draftRound": return onAddCandidate({ kind: "draftRound", values: [one(a, "Round")] });
        case "draftPick": return onAddCandidate({ kind: "draftPick", ...range(a, b, "Pick") });
        case "undrafted": return onAddCandidate({ kind: "undrafted" });
        case "noMvp": return onAddCandidate({ kind: "career", field: "mvps", max: 0 });
        case "noRing": return onAddCandidate({ kind: "career", field: "rings", max: 0 });
        case "noAllStar": return onAddCandidate({ kind: "career", field: "allStars", max: 0 });
        case "hof": return onAddCandidate({ kind: "hof", value: true });
        case "career": return onAddCandidate({ kind: "career", field: need(a, "an achievement") as CareerField, ...range(b, c, "Count") });
        case "seasonFlag":
          return onAddCandidate({ kind: "seasonFlag", flag: need(a, "an achievement") as Extract<CandidateRule, { kind: "seasonFlag" }>["flag"] });
        case "stat": return onAddCandidate({ kind: "stat", stat: need(a, "a statistic") as SeasonStat, ...range(b, c, "Value") });
        case "attr": return onAddCandidate({ kind: "attr", attr: need(a, "an attribute") as AttrKey, ...range(b, c, "Rating") });
        case "tag": return onAddCandidate({ kind: "tag", any: [need(a, "a style")] });
      }
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const minMax = (lo: string, setLo: (v: string) => void, hi: string, setHi: (v: string) => void, unit: string) => (
    <>
      <input className={`${inputCls} w-20`} inputMode="decimal" aria-label={`Minimum ${unit}`} placeholder="min" value={lo} onChange={(e) => setLo(e.target.value)} />
      <input className={`${inputCls} w-20`} inputMode="decimal" aria-label={`Maximum ${unit}`} placeholder="max" value={hi} onChange={(e) => setHi(e.target.value)} />
    </>
  );
  const choose = (label: string, opts: [string, string][], value = a, set = setA) => (
    <select className={inputCls} aria-label={label} value={value} onChange={(e) => set(e.target.value)}>
      <option value="">{label}…</option>
      {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );

  const param = () => {
    switch (t) {
      case "franchise": return choose("Franchise", U.franchises.filter((f) => !f.id.startsWith("X-")).map((f) => [f.id, f.name]));
      case "conference": return choose("Conference", [["East", "East"], ["West", "West"]]);
      case "division": return choose("Division", divisions.map((d) => [d, d]));
      case "decade": return choose("Decade", [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020].map((d) => [String(d), `${d}s`]));
      case "position": return choose("Position", POSITIONS.map((p) => [p, p]));
      case "seasons":
        return <>{minMax(a, setA, b, setB, "season (end year)")}<span className="text-[0.8rem] italic text-muted">end year, e.g. 1986 = 1985–86</span></>;
      case "age": return minMax(a, setA, b, setB, "age");
      case "weight": return minMax(a, setA, b, setB, "weight (lb)");
      case "draftPick": return minMax(a, setA, b, setB, "overall pick");
      case "heightMin": case "heightMax":
        return <input className={`${inputCls} w-28`} inputMode="numeric" aria-label="Height in inches" placeholder="inches, e.g. 84" value={a} onChange={(e) => setA(e.target.value)} />;
      case "career": return <>{choose("Achievement", CAREER_FIELDS)}{minMax(b, setB, c, setC, "count")}</>;
      case "seasonFlag": return choose("Achievement", FLAGS);
      case "stat": return <>{choose("Statistic", STATS)}{minMax(b, setB, c, setC, "value")}</>;
      case "attr": return <>{choose("Attribute", ATTRS.map((k) => [k, ATTR_LABEL[k]]))}{minMax(b, setB, c, setC, "rating")}</>;
      case "tag": return choose("Style", tags.map((x) => [x, x]));
      case "noMvp": case "noRing": case "noAllStar": case "hof": case "undrafted":
        return null;
      default: {
        const label = TEMPLATES.find((x) => x.id === t)?.label ?? "Value";
        return <input className={`${inputCls} w-40`} aria-label={label} placeholder="value" value={a} onChange={(e) => setA(e.target.value)} />;
      }
    }
  };

  return (
    <div className="mt-4 border border-ink bg-sheet p-3">
      <div className="flex flex-wrap items-end gap-3">
        <select className={inputCls} aria-label="Constraint type" value={t} onChange={(e) => reset(e.target.value as Template)}>
          {[...new Set(TEMPLATES.map((x) => x.group))].map((g) => (
            <optgroup key={g} label={g}>
              {TEMPLATES.filter((x) => x.group === g).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </optgroup>
          ))}
        </select>
        {param()}
        <button type="button" onClick={add} className="label bg-ink px-3 py-1.5 text-[0.72rem] text-paper hover:bg-accent">Add &amp; regenerate</button>
      </div>
      {err && <p className="mt-2 text-[0.85rem] text-bad" role="alert">{err}</p>}
    </div>
  );
}
