// The scouting notes on single player-seasons (public/data/notes.json, made once by scripts/write-notes.ts with
// a language model from each season on record). A note belongs to the season, not to a team: the same note
// serves every roster that season is on, and the reports on teams that never played (themed, decade, college and
// all-time rosters) are written from their players' notes. Every number in a note was checked against the record.
import { useEffect, useState } from "react";
import { loadLeagueDef } from "./data";

export interface PlayerNote {
  /** how he played that season, in a few sentences */
  note: string;
  /** what he brings to a team, and what he does not: a phrase each */
  gives: string;
  lacks: string;
}
export interface Notes {
  /** the data the notes were written from: they are dropped if pool.json has moved on */
  dataVersion: string;
  model: string;
  notes: Record<string, PlayerNote>;
}

let cache: Promise<Notes | null> | null = null;
export function loadNotes(): Promise<Notes | null> {
  if (!cache)
    cache = Promise.all([fetch("/data/notes.json").then((r) => (r.ok ? (r.json() as Promise<Notes>) : null)), loadLeagueDef()])
      .then(([n, def]) => (n && n.dataVersion === def.dataVersion ? n : null))
      .catch(() => null);
  return cache;
}

/** The note on one player-season (a stint id), once loaded and if there is one for this data. */
export function usePlayerNote(stintId: string): PlayerNote | null {
  const [all, setAll] = useState<Notes | null>(null);
  useEffect(() => { let on = true; loadNotes().then((n) => { if (on) setAll(n); }); return () => { on = false; }; }, []);
  return all?.notes[stintId] ?? null;
}
