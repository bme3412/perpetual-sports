// The pictures on a team's feature page (components/feature.tsx): the hero behind its headline and the one in
// the verdict band. They are illustrations made once with an image model (scripts/make-art.ts) and listed in
// public/data/art.json. A team listed there gets the feature page; a picture that could not be made is absent
// from its entry, and the page uses the team's leading player's portrait in its place.
import { useEffect, useState } from "react";

export interface TeamArt {
  /** paths under public/, or absent where no picture was made */
  hero?: string;
  closing?: string;
  /** the model that made them and the day it did */
  model?: string;
  made?: string;
  /** what each picture was asked to show */
  prompts?: { hero?: string; closing?: string };
}
export interface Art { version: number; teams: Record<string, TeamArt> }

let cache: Promise<Art | null> | null = null;
export function loadArt(): Promise<Art | null> {
  if (!cache) cache = fetch("/data/art.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return cache;
}

/** A team's artwork entry, once loaded: null when the team has none (it keeps the plain scouting sheet). */
export function useTeamArt(id: string): TeamArt | null {
  const [all, setAll] = useState<Art | null>(null);
  useEffect(() => { let on = true; loadArt().then((a) => { if (on) setAll(a); }); return () => { on = false; }; }, []);
  return all?.teams[id] ?? null;
}
