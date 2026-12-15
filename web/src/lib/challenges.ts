// The roster challenge library. Challenges are pure data: a rule set, an objective and a size.
// They compose: any challenge's rules can be merged with any other's (see compose()).

import type { ObjectiveId } from "./optimizer";
import type { RuleSet } from "./rules";

export type Category =
  | "Franchise history" | "Battle of the eras" | "Draft history" | "Geographic rivalries"
  | "Playing styles" | "Career achievements" | "Unconventional";

export const CATEGORIES: Category[] = [
  "Franchise history", "Battle of the eras", "Draft history", "Career achievements",
  "Playing styles", "Geographic rivalries", "Unconventional",
];

export interface Challenge {
  id: string;
  title: string;
  category: Category;
  objective: ObjectiveId;
  size: 5 | 8 | 12 | 15;
  rules: RuleSet;
  /** "pending" = needs data not yet ingested; shown, never faked. */
  status: "ready" | "pending";
  pendingReason?: string;
  featured?: boolean;
}

const R = (partial: Partial<RuleSet>): RuleSet => ({
  candidate: partial.candidate ?? [],
  roster: [{ kind: "uniquePlayer" }, ...(partial.roster ?? [])],
  prefer: partial.prefer ?? [],
});

const franchise = (id: string, title: string, featured = false): Challenge => ({
  id: `franchise-${id.toLowerCase()}`, title, category: "Franchise history", objective: "greatness", size: 15,
  rules: R({ candidate: [{ kind: "franchise", ids: [id] }] }), status: "ready", featured,
});

const decadeStars = (d: number): Challenge => ({
  id: `allstars-${d}s`, title: `${d}s All-Stars`, category: "Battle of the eras", objective: "overall", size: 12,
  rules: R({ candidate: [{ kind: "decades", values: [d] }, { kind: "seasonFlag", flag: "allStar" }] }),
  status: "ready", featured: true,
});

const draftClass = (y: number, featured = true): Challenge => ({
  id: `draft-${y}`, title: `Class of ${y}`, category: "Draft history", objective: "overall", size: 12,
  rules: R({ candidate: [{ kind: "draftYear", values: [y] }] }), status: "ready", featured,
});

const pending = (id: string, title: string, category: Category, reason: string): Challenge => ({
  id, title, category, objective: "overall", size: 12, rules: R({}), status: "pending", pendingReason: reason,
});

export const CHALLENGES: Challenge[] = [
  // ---- franchise history
  { ...franchise("BOS", "Franchise Royalty: Celtics", true) },
  { ...franchise("LAL", "Franchise Royalty: Lakers", true) },
  franchise("CHI", "Franchise Royalty: Bulls"),
  franchise("SAS", "Franchise Royalty: Spurs"),
  franchise("GSW", "Franchise Royalty: Warriors"),
  franchise("PHI", "Franchise Royalty: 76ers"),
  franchise("NYK", "Franchise Royalty: Knicks"),
  franchise("DET", "Franchise Royalty: Pistons"),
  // ---- battle of the eras
  decadeStars(1980), decadeStars(1990), decadeStars(2000), decadeStars(2010),
  {
    id: "generational-five", title: "Generational Five", category: "Battle of the eras", objective: "overall", size: 5,
    // five different decades; at size 5 that is exactly one player per decade
    rules: R({ roster: [{ kind: "minDecades", n: 5 }] }), status: "ready",
  },
  {
    id: "old-school", title: "Old School", category: "Battle of the eras", objective: "oldschool", size: 12,
    rules: R({ candidate: [{ kind: "seasons", to: 1994 }] }), status: "ready",
  },
  {
    id: "modern-warfare", title: "Modern Warfare", category: "Battle of the eras", objective: "modern", size: 12,
    rules: R({ candidate: [{ kind: "seasons", from: 2014 }] }), status: "ready",
  },
  // ---- draft history
  draftClass(1984), draftClass(1996), draftClass(2003),
  {
    id: "draft-class-wars", title: "Draft Class Wars", category: "Draft history", objective: "overall", size: 8,
    rules: R({ roster: [{ kind: "sameGroup", by: "draftYear", label: "All from the same draft class" }] }), status: "ready",
  },
  {
    id: "second-round", title: "Second-Round Royalty", category: "Draft history", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "draftRound", values: [2] }] }), status: "ready",
  },
  {
    id: "undrafted", title: "The Undrafted", category: "Draft history", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "undrafted" }] }), status: "ready",
  },
  {
    id: "rookie-royalty", title: "Rookie Royalty", category: "Draft history", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "seasonFlag", flag: "rookie" }] }), status: "ready",
  },
  // ---- career achievements
  {
    id: "ringless", title: "Ringless Legends", category: "Career achievements", objective: "greatness", size: 12,
    rules: R({ candidate: [{ kind: "career", field: "rings", max: 0 }] }), status: "ready", featured: true,
  },
  {
    id: "forgotten-elite", title: "The Forgotten Elite", category: "Career achievements", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "career", field: "mvps", max: 0 }] }), status: "ready",
  },
  {
    id: "one-man-army", title: "One-Man Army", category: "Career achievements", objective: "overall", size: 12,
    rules: R({ roster: [{ kind: "maxWith", n: 1, rule: { kind: "career", field: "mvps", min: 1 }, label: "MVP winner" }] }),
    status: "ready",
  },
  {
    id: "unsung", title: "Unsung Heroes", category: "Career achievements", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "career", field: "allStars", max: 0 }] }), status: "ready",
  },
  {
    id: "championship-dna", title: "Championship DNA", category: "Career achievements", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "seasonFlag", flag: "ring" }] }), status: "ready",
  },
  {
    id: "sixth-men", title: "The Sixth Men", category: "Career achievements", objective: "overall", size: 8,
    rules: R({ candidate: [{ kind: "seasonFlag", flag: "smoy" }] }), status: "ready",
  },
  {
    id: "mercenaries", title: "The Mercenaries", category: "Career achievements", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "career", field: "franchiseCount", min: 4 }] }), status: "ready",
  },
  {
    id: "last-dance", title: "The Last Dance", category: "Career achievements", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "seasonFlag", flag: "final" }] }), status: "ready",
  },
  // ---- playing styles
  {
    id: "defensive-fortress", title: "Defensive Fortress", category: "Playing styles", objective: "defense", size: 12,
    rules: R({}), status: "ready", featured: true,
  },
  {
    id: "snipers", title: "The Snipers", category: "Playing styles", objective: "shooting", size: 12,
    rules: R({ candidate: [{ kind: "seasons", from: 1980 }] }), status: "ready", featured: true,
  },
  {
    id: "architects", title: "The Architects", category: "Playing styles", objective: "playmaking", size: 12,
    rules: R({}), status: "ready",
  },
  {
    id: "twin-towers", title: "Twin Towers", category: "Playing styles", objective: "overall", size: 12,
    rules: R({
      roster: [{ kind: "minWith", n: 2, rule: { kind: "position", any: ["C"] }, label: "center", scope: "starters" }],
      prefer: [{ rule: { kind: "height", min: 84 }, weight: 2, label: "7-footers" }],
    }),
    status: "ready",
  },
  {
    id: "specialists", title: "The Specialists", category: "Playing styles", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "eliteSkills", exactly: 1, threshold: 85, othersMax: 70 }] }), status: "ready",
  },
  pending("showtime", "Showtime", "Playing styles", "Needs transition / play-type data (tracked only since 2015)"),
  // ---- geographic
  {
    id: "college-kings", title: "College Kings", category: "Geographic rivalries", objective: "overall", size: 8,
    rules: R({ roster: [{ kind: "sameGroup", by: "college", label: "All from the same university" }] }), status: "ready",
  },
  {
    id: "east-vs-west-east", title: "Eastern Conference All-Time", category: "Geographic rivalries", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "conference", value: "East" }], roster: [{ kind: "maxPerFranchise", n: 2 }] }), status: "ready",
  },
  {
    id: "east-vs-west-west", title: "Western Conference All-Time", category: "Geographic rivalries", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "conference", value: "West" }], roster: [{ kind: "maxPerFranchise", n: 2 }] }), status: "ready",
  },
  pending("global-five", "Global Five", "Geographic rivalries", "Needs nationality / birthplace data"),
  // ---- unconventional
  {
    id: "young-kings", title: "Young Kings", category: "Unconventional", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "age", max: 21 }] }), status: "ready",
  },
  {
    id: "father-time", title: "Father Time", category: "Unconventional", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "age", min: 35 }] }), status: "ready",
  },
  {
    id: "small-ball", title: "Small Ball", category: "Unconventional", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "height", max: 78 }] }), status: "ready",
  },
  {
    id: "giants", title: "The Giants", category: "Unconventional", objective: "overall", size: 12,
    rules: R({ candidate: [{ kind: "height", min: 84 }] }), status: "ready",
  },
  pending("southpaws", "Southpaws", "Unconventional", "Needs shooting-hand data"),
  pending("what-could-have-been", "What Could Have Been", "Unconventional", "Needs injury history; a curated list would be subjective"),
];

export const challengeById = (id: string) => CHALLENGES.find((c) => c.id === id);

/** Merge rule sets: candidate rules intersect, roster rules accumulate, preferences add. */
export function compose(...sets: RuleSet[]): RuleSet {
  const uniq = <T,>(xs: T[]) => xs.filter((x, i) => xs.findIndex((y) => JSON.stringify(y) === JSON.stringify(x)) === i);
  return {
    candidate: uniq(sets.flatMap((s) => s.candidate)),
    roster: uniq(sets.flatMap((s) => s.roster)),
    prefer: uniq(sets.flatMap((s) => s.prefer)),
  };
}
