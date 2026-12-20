// The scouting reports on real teams as written out in prose (public/data/reports.json, made once by
// scripts/write-reports.ts with a language model from each team's season on record). A team with no entry keeps
// the text the rules write (lib/scout.ts). The words are the model's; every number in them was checked against
// the record they were written from.
import { useEffect, useState } from "react";

export interface WrittenReport {
  headline: string;
  lead: string[];
  sections: { title: string; body: string }[];
  verdict: string;
  /** the side panels, where the model wrote those too: three things at a glance (offense, defense, a trait), the three takeaways, and the lines under the diagram and the lineup */
  glance?: { title: string; sub: string }[];
  takeaways?: { strength: string; question: string; risk: string };
  look?: string;
  love?: string;
}
export interface Reports {
  /** the data the reports were written from: they are dropped if pool.json has moved on */
  dataVersion: string;
  model: string;
  reports: Record<string, WrittenReport>;
}

let cache: Promise<Reports | null> | null = null;
export function loadReports(): Promise<Reports | null> {
  if (!cache) cache = fetch("/data/reports.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return cache;
}

/** The written report on one team, once loaded and if there is one for this data. */
export function useWrittenReport(id: string, dataVersion: string): WrittenReport | null {
  const [all, setAll] = useState<Reports | null>(null);
  useEffect(() => { let on = true; loadReports().then((r) => { if (on) setAll(r); }); return () => { on = false; }; }, []);
  return all && all.dataVersion === dataVersion ? all.reports[id] ?? null : null;
}
