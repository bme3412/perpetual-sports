"use client";
import { useState } from "react";
import type { CandidateRule, RosterRule } from "@/lib/rules";
import type { Position, Universe } from "@/lib/types";
import { POSITIONS } from "@/lib/types";

type Template =
  | "franchise" | "conference" | "decade" | "seasons" | "age" | "position" | "heightMin" | "heightMax" | "draftYear"
  | "draftRound" | "college" | "noMvp" | "noRing" | "noAllStar" | "allStarSeason" | "ringSeason" | "rookie"
  | "maxPerFranchise" | "minDecades" | "attrMin" | "hof";

const TEMPLATES: { id: Template; label: string; group: string }[] = [
  { id: "franchise", label: "Franchise", group: "Team" },
  { id: "conference", label: "Conference", group: "Team" },
  { id: "maxPerFranchise", label: "Max players per franchise", group: "Team" },
  { id: "decade", label: "Decade", group: "Era" },
  { id: "seasons", label: "Season range", group: "Era" },
  { id: "minDecades", label: "Minimum decades represented", group: "Era" },
  { id: "age", label: "Age range", group: "Player" },
  { id: "position", label: "Position", group: "Player" },
  { id: "heightMin", label: "Minimum height", group: "Player" },
  { id: "heightMax", label: "Maximum height", group: "Player" },
  { id: "college", label: "College", group: "Player" },
  { id: "draftYear", label: "Draft class", group: "Draft" },
  { id: "draftRound", label: "Draft round", group: "Draft" },
  { id: "noMvp", label: "No career MVP", group: "Achievements" },
  { id: "noRing", label: "No career championship", group: "Achievements" },
  { id: "noAllStar", label: "Never an All-Star", group: "Achievements" },
  { id: "hof", label: "Hall of Famers only", group: "Achievements" },
  { id: "allStarSeason", label: "All-Star seasons only", group: "Season" },
  { id: "ringSeason", label: "Championship seasons only", group: "Season" },
  { id: "rookie", label: "Rookie seasons only", group: "Season" },
  { id: "attrMin", label: "Attribute threshold", group: "Season" },
];

const inputCls = "border-b border-ink bg-transparent py-1 font-serif text-[1rem] focus:outline-none";

export function ConstraintEditor({
  U, onAddCandidate, onAddRoster,
}: { U: Universe; onAddCandidate: (r: CandidateRule) => void; onAddRoster: (r: RosterRule) => void }) {
  const [t, setT] = useState<Template>("franchise");
  const [a, setA] = useState("");
  const [b, setB] = useState("");

  const add = () => {
    const n = (v: string) => (v === "" ? undefined : Number(v));
    switch (t) {
      case "franchise": return a && onAddCandidate({ kind: "franchise", ids: [a] });
      case "conference": return onAddCandidate({ kind: "conference", value: (a || "East") as "East" | "West" });
      case "decade": return a && onAddCandidate({ kind: "decades", values: [Number(a)] });
      case "seasons": return onAddCandidate({ kind: "seasons", from: n(a), to: n(b) });
      case "age": return onAddCandidate({ kind: "age", min: n(a), max: n(b) });
      case "position": return a && onAddCandidate({ kind: "position", any: [a as Position] });
      case "heightMin": return a && onAddCandidate({ kind: "height", min: Number(a) });
      case "heightMax": return a && onAddCandidate({ kind: "height", max: Number(a) });
      case "draftYear": return a && onAddCandidate({ kind: "draftYear", values: [Number(a)] });
      case "draftRound": return a && onAddCandidate({ kind: "draftRound", values: [Number(a)] });
      case "college": return a && onAddCandidate({ kind: "college", any: [a] });
      case "noMvp": return onAddCandidate({ kind: "career", field: "mvps", max: 0 });
      case "noRing": return onAddCandidate({ kind: "career", field: "rings", max: 0 });
      case "noAllStar": return onAddCandidate({ kind: "career", field: "allStars", max: 0 });
      case "hof": return onAddCandidate({ kind: "hof", value: true });
      case "allStarSeason": return onAddCandidate({ kind: "seasonFlag", flag: "allStar" });
      case "ringSeason": return onAddCandidate({ kind: "seasonFlag", flag: "ring" });
      case "rookie": return onAddCandidate({ kind: "seasonFlag", flag: "rookie" });
      case "attrMin": return a && b && onAddCandidate({ kind: "attr", attr: a as never, min: Number(b) });
      case "maxPerFranchise": return a && onAddRoster({ kind: "maxPerFranchise", n: Number(a) });
      case "minDecades": return a && onAddRoster({ kind: "minDecades", n: Number(a) });
    }
  };

  const param = () => {
    switch (t) {
      case "franchise":
        return (
          <select className={inputCls} value={a} onChange={(e) => setA(e.target.value)}>
            <option value="">Choose…</option>
            {U.franchises.filter((f) => f.id !== "DEFUNCT").map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        );
      case "conference":
        return (
          <select className={inputCls} value={a} onChange={(e) => setA(e.target.value)}>
            <option value="East">East</option><option value="West">West</option>
          </select>
        );
      case "decade":
        return (
          <select className={inputCls} value={a} onChange={(e) => setA(e.target.value)}>
            <option value="">Choose…</option>
            {[1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020].map((d) => <option key={d} value={d}>{d}s</option>)}
          </select>
        );
      case "position":
        return (
          <select className={inputCls} value={a} onChange={(e) => setA(e.target.value)}>
            <option value="">Choose…</option>
            {POSITIONS.map((p) => <option key={p}>{p}</option>)}
          </select>
        );
      case "attrMin":
        return (
          <>
            <select className={inputCls} value={a} onChange={(e) => setA(e.target.value)}>
              <option value="">Attribute…</option>
              {["sco", "sho", "pla", "reb", "def", "rim", "ovr"].map((k) => <option key={k} value={k}>{k.toUpperCase()}</option>)}
            </select>
            <input className={`${inputCls} w-16`} placeholder="min" value={b} onChange={(e) => setB(e.target.value)} />
          </>
        );
      case "seasons":
      case "age":
        return (
          <>
            <input className={`${inputCls} w-20`} placeholder="from" value={a} onChange={(e) => setA(e.target.value)} />
            <input className={`${inputCls} w-20`} placeholder="to" value={b} onChange={(e) => setB(e.target.value)} />
          </>
        );
      case "heightMin":
      case "heightMax":
        return <input className={`${inputCls} w-28`} placeholder="inches, e.g. 84" value={a} onChange={(e) => setA(e.target.value)} />;
      case "noMvp": case "noRing": case "noAllStar": case "hof": case "allStarSeason": case "ringSeason": case "rookie":
        return null;
      default:
        return <input className={`${inputCls} w-40`} placeholder="value" value={a} onChange={(e) => setA(e.target.value)} />;
    }
  };

  return (
    <div className="mt-4 flex flex-wrap items-end gap-3 border border-ink bg-sheet p-3">
      <select className={inputCls} value={t} onChange={(e) => { setT(e.target.value as Template); setA(""); setB(""); }}>
        {[...new Set(TEMPLATES.map((x) => x.group))].map((g) => (
          <optgroup key={g} label={g}>
            {TEMPLATES.filter((x) => x.group === g).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </optgroup>
        ))}
      </select>
      {param()}
      <button type="button" onClick={add} className="label bg-ink px-3 py-1.5 text-[0.72rem] text-paper hover:bg-accent">Add &amp; regenerate</button>
    </div>
  );
}
