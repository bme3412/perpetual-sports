// Core domain types. The unit of the universe is the player-season stint:
// one player, one season, one franchise. Traded players have one stint per team.

export const ATTR_KEYS = ["sco", "sho", "pla", "reb", "def", "rim", "ath", "imp", "off", "ovr", "grt"] as const;
export type AttrKey = (typeof ATTR_KEYS)[number];

export const ATTR_LABEL: Record<AttrKey, string> = {
  sco: "Scoring",
  sho: "Shooting",
  pla: "Playmaking",
  reb: "Rebounding",
  def: "Defense",
  rim: "Rim protection",
  ath: "Athleticism",
  imp: "Impact",
  off: "Offensive impact",
  ovr: "Overall",
  grt: "Greatness",
};

export const POSITIONS = ["PG", "SG", "SF", "PF", "C"] as const;
export type Position = (typeof POSITIONS)[number];

/** Provenance of every displayed value. */
export type Provenance = "observed" | "calculated" | "estimated" | "subjective";

export interface Franchise {
  id: string;
  name: string;
  conf: string | null;
  div: string | null;
  c1: string;
  c2: string;
  abbrs: string[];
}

export interface LeagueSeason {
  season: number;
  ts: number | null;
  pace: number | null;
  x3par: number | null;
  ortg: number | null;
  lg3p: number | null;
  games: number | null;
  champion: string | null;
  /** the team that lost the Finals (team code as that season) */
  runnerUp: string | null;
}

export interface Player {
  id: string;
  name: string;
  ht: number | null; // inches, listed
  wt: number | null;
  born: string | null;
  colleges: string[];
  pos: string | null;
  hof: boolean;
  draft: { year: number; round: number | null; pick: number | null; team: string } | null;
  /** true = verifiably undrafted; null = no draft record but the source cannot prove it (pre-1978 debut / ABA) */
  undrafted: boolean | null;
  first: number;
  last: number;
  /** set only when retirement is established (2+ absent seasons, or 1 at age 34+) */
  finalSeason: number | null;
  careerStatus: "retired" | "inactive" | "active";
  rings: number;
  mvps: number;
  allStars: number;
  allNba: number;
  allDef: number;
  dpoys: number;
  smoys: number;
  roys: number;
  franchises: string[];
  seasons: number;
  /** the present-day country of his birthplace (Wikidata; observed) */
  country: string | null;
  /**
   * The countries he could be picked for. Empty for a man born in the United States or holding only its
   * citizenship; otherwise his birthplace, or his other citizenships if he is not a citizen of it.
   */
  nations: string[];
  /** ids of relatives who also played in the league (Wikidata) */
  fatherOf: string[];
  sonOf: string[];
  brotherOf: string[];
  /** on the hand-kept list of left-handed shooters (data/reference/lefthanded.csv): false means not listed */
  left: boolean;
  /** also played in the ABA: its statistics are not in the universe */
  aba: boolean;
}

export interface Stint {
  id: string;
  pid: string;
  season: number;
  team: string;
  fr: string;
  /** conference/division as aligned that season (pre-1971: Eastern/Western Division) */
  conf: string | null;
  div: string | null;
  teamName: string;
  age: number | null;
  pos: Position | null;
  traded: boolean;
  stintIdx: number;
  exp: number | null;
  // observed per-game
  g: number | null;
  gs: number | null;
  mpg: number | null;
  ppg: number | null;
  rpg: number | null;
  apg: number | null;
  spg: number | null;
  bpg: number | null;
  tov: number | null;
  fgp: number | null;
  fg3p: number | null;
  fg3a: number | null;
  ftp: number | null;
  /** field-goal attempts, free-throw attempts and personal fouls a game */
  fga: number | null;
  fta: number | null;
  pf: number | null;
  // observed advanced
  per: number | null;
  tsp: number | null;
  usg: number | null;
  ws: number | null;
  ws48: number | null;
  bpm: number | null;
  obpm: number | null;
  dbpm: number | null;
  vorp: number | null;
  ortg: number | null;
  drtg: number | null;
  dunks: number | null;
  // calculated
  rts: number | null;
  pts36: number | null; // raw per 36 minutes
  pts36pa: number | null; // per 36, adjusted to league-average team pace
  paceFactor: number; // league pace / team pace applied to counting stats
  // observed awards
  allStar: boolean;
  allNba: string | null;
  allDef: string | null;
  mvp: boolean;
  mvpShare: number;
  dpoy: boolean;
  smoy: boolean;
  roy: boolean;
  ring: boolean;
  /** the team's record that season */
  teamW: number | null;
  teamL: number | null;
  /** season awards of a traded player: the source has no team for them, so no stint is credited */
  splitAwards: string[];
  // estimated
  A: Record<AttrKey, number | null>;
  C: Partial<Record<AttrKey, number>>;
  tags: string[];
  // joined
  player: Player;
}

export interface Universe {
  meta: {
    source: string;
    curated: string[];
    seasons: [number, number];
    candidateMinMinutes: number;
    populationMinMinutes: number;
    shrinkMinutes: number;
    notIngested: string[];
    careerScope?: string;
  };
  franchises: Franchise[];
  franchiseById: Map<string, Franchise>;
  league: Map<number, LeagueSeason>;
  players: Map<string, Player>;
  stints: Stint[];
  stintById: Map<string, Stint>;
  stintsByPlayer: Map<string, Stint[]>;
}

export const seasonLabel = (s: number) => `${s - 1}–${String(s).slice(2)}`;
export const decadeOf = (s: number) => Math.floor(s / 10) * 10; // by season end year: 1979-80 -> 1980s
export const heightLabel = (inches: number | null) =>
  inches == null ? "—" : `${Math.floor(inches / 12)}′${Math.round(inches % 12)}″`;
