import type { Franchise, LeagueSeason, Player, Stint, Universe } from "./types";
import { ATTR_KEYS } from "./types";

interface RawUniverse {
  meta: Universe["meta"];
  franchises: Franchise[];
  league: LeagueSeason[];
  players: Player[];
  stintCols: string[];
  attrKeys: string[];
  confKeys: string[];
  stints: unknown[][];
}

export function hydrate(raw: RawUniverse): Universe {
  const players = new Map(raw.players.map((p) => [p.id, p]));
  const nCols = raw.stintCols.length;
  const stints: Stint[] = raw.stints.map((row) => {
    const o: Record<string, unknown> = {};
    for (let i = 0; i < nCols; i++) o[raw.stintCols[i]] = row[i];
    const attrs = row[nCols] as (number | null)[];
    const confs = row[nCols + 1] as (number | null)[];
    const A = {} as Stint["A"];
    raw.attrKeys.forEach((k, i) => ((A as Record<string, number | null>)[k] = attrs[i]));
    for (const k of ATTR_KEYS) if (!(k in A)) (A as Record<string, number | null>)[k] = null;
    const C: Stint["C"] = {};
    raw.confKeys.forEach((k, i) => ((C as Record<string, number>)[k] = confs[i] ?? 0));
    o.A = A;
    o.C = C;
    o.player = players.get(o.pid as string)!;
    return o as unknown as Stint;
  });
  const stintsByPlayer = new Map<string, Stint[]>();
  for (const s of stints) {
    const arr = stintsByPlayer.get(s.pid) ?? [];
    arr.push(s);
    stintsByPlayer.set(s.pid, arr);
  }
  return {
    meta: raw.meta,
    franchises: raw.franchises,
    franchiseById: new Map(raw.franchises.map((f) => [f.id, f])),
    league: new Map(raw.league.map((l) => [l.season, l])),
    players,
    stints,
    stintById: new Map(stints.map((s) => [s.id, s])),
    stintsByPlayer,
  };
}

let cache: Promise<Universe> | null = null;
export function loadUniverse(): Promise<Universe> {
  if (!cache) {
    cache = fetch("/data/universe.json")
      .then((r) => {
        if (!r.ok) throw new Error(`universe.json ${r.status}`);
        return r.json();
      })
      .then(hydrate)
      .catch((e) => {
        cache = null; // let a retry fetch again instead of replaying the failure
        throw e;
      });
  }
  return cache;
}

let leagueCache: Promise<import("./leagueDef").LeagueDef> | null = null;
export function loadLeagueDef(): Promise<import("./leagueDef").LeagueDef> {
  if (!leagueCache) {
    leagueCache = fetch("/data/league.json")
      .then((r) => {
        if (!r.ok) throw new Error(`league.json ${r.status}`);
        return r.json();
      })
      .catch((e) => {
        leagueCache = null;
        throw e;
      });
  }
  return leagueCache;
}
