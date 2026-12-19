// The roster challenge library. Challenges are pure data: a rule set, an objective and a size.
// They compose: any challenge's rules can be merged with any other's (see compose()).

import type { ObjectiveId } from "./optimizer";
import type { RuleSet } from "./rules";

export type Category =
  | "Franchise history" | "Battle of the eras" | "Draft history" | "Geographic rivalries"
  | "Playing styles" | "Career achievements" | "Unconventional" | "World and Olympic" | "Names and families";

export const CATEGORIES: Category[] = [
  "Franchise history", "Battle of the eras", "Draft history", "Career achievements",
  "Playing styles", "Geographic rivalries", "World and Olympic", "Names and families", "Unconventional",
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

/** A plain 12-man themed roster: candidates filtered by `candidate`, best by `objective`. */
const themed = (id: string, title: string, category: Category, candidate: RuleSet["candidate"], objective: ObjectiveId = "overall"): Challenge => ({
  id, title, category, objective, size: 12, rules: R({ candidate }), status: "ready",
});

const EUROPE = [
  "France", "Germany", "Spain", "Serbia", "Croatia", "Lithuania", "Slovenia", "Turkey", "United Kingdom", "Russia", "Netherlands",
  "Ukraine", "Czech Republic", "Greece", "Montenegro", "Italy", "Georgia", "Latvia", "Sweden", "Bosnia and Herzegovina", "Belgium",
  "Switzerland", "Romania", "Finland", "North Macedonia", "Iceland", "Bulgaria", "Estonia", "Hungary", "Ireland", "Poland", "Austria",
  "Cyprus", "Portugal", "Denmark", "Norway", "Slovakia", "Belarus", "Kosovo",
];
const BALKANS = ["Serbia", "Croatia", "Slovenia", "Bosnia and Herzegovina", "Montenegro", "North Macedonia", "Kosovo"];
const AFRICA = [
  "Nigeria", "DR Congo", "Congo", "Cameroon", "South Sudan", "Sudan", "Senegal", "Egypt", "Guinea", "Tanzania", "Tunisia", "Mali",
  "Rwanda", "Angola", "South Africa", "Ghana", "Gabon", "Ivory Coast", "Cape Verde", "Uganda", "Kenya", "Morocco", "Guinea-Bissau",
];
const LATIN = [
  "Brazil", "Argentina", "Bahamas", "Jamaica", "Dominican Republic", "Panama", "Haiti", "Venezuela", "Mexico", "Trinidad and Tobago",
  "Saint Vincent and the Grenadines", "Saint Lucia", "Puerto Rico", "Cuba", "Uruguay", "Colombia", "Dominica", "Guyana", "Belize",
];
const PACIFIC = ["Australia", "New Zealand", "China", "Japan", "Israel", "Lebanon", "Uzbekistan", "Philippines", "South Korea", "Taiwan", "Iran", "Qatar", "Jordan"];
/** Countries with enough NBA players for a team of their own. */
const COUNTRIES = ["Canada", "France", "Serbia", "Australia", "Germany", "Spain", "Croatia", "Lithuania", "Brazil"];

/**
 * A United States Olympic squad, each man as he was around that summer (the season before, that season or the
 * one after: Magic Johnson did not play in 1991-92, and Christian Laettner had not yet played at all).
 */
const olympic = (id: string, title: string, year: number, ids: string): Challenge =>
  themed(id, title, "World and Olympic", [
    { kind: "players", ids: ids.split(" "), label: `On the United States team at the ${year} Olympics` },
    { kind: "seasons", from: year - 1, to: year + 1 },
  ]);

const namesake = (name: string, plural: string): Challenge =>
  themed(`named-${name.toLowerCase()}`, `The ${plural}`, "Names and families", [{ kind: "surname", any: [name] }]);

const bornIn = (y: number): Challenge => themed(`born-${y}`, `Born in ${y}`, "Names and families", [{ kind: "bornYear", values: [y] }]);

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
  themed("number-ones", "Number Ones", "Draft history", [{ kind: "draftPick", max: 1 }]),
  themed("late-picks", "Late Lottery Tickets", "Draft history", [{ kind: "draftPick", min: 50 }]),
  // top-three picks who never made an All-Star team: good players, most of them, who were drafted to be more
  themed("nearly-men", "The Nearly Men", "Draft history", [{ kind: "draftPick", max: 3 }, { kind: "career", field: "allStars", max: 0 }]),
  // no college and not from abroad: the high-school-to-pro players, with the few who took another road
  themed("straight-from-school", "Straight From School", "Draft history", [
    { kind: "noCollege" }, { kind: "not", rule: { kind: "international" } }, { kind: "seasons", from: 1975 },
  ]),
  // ---- career achievements
  themed("lifers", "The Lifers", "Career achievements", [
    // an ABA career with another club does not show in the franchise count
    { kind: "career", field: "franchiseCount", max: 1 }, { kind: "career", field: "seasons", min: 10 }, { kind: "not", rule: { kind: "aba" } },
  ], "greatness"),
  // a fifth of the MVP vote or more, from a man who never won one
  themed("runners-up", "The Runners-Up", "Career achievements", [{ kind: "career", field: "mvps", max: 0 }, { kind: "stat", stat: "mvpShare", min: 0.2 }], "greatness"),
  themed("enforcers", "The Enforcers", "Career achievements", [{ kind: "seasonFlag", flag: "allDef" }, { kind: "career", field: "allStars", max: 0 }], "defense"),
  themed("heartbreakers", "The Heartbreakers", "Career achievements", [{ kind: "seasonFlag", flag: "finalist" }]),
  themed("aba-alumni", "ABA Alumni", "Career achievements", [{ kind: "aba" }], "greatness"),
  // twenty points a game for a team that lost two games in three
  themed("empty-calories", "Empty Calories", "Career achievements", [{ kind: "stat", stat: "ppg", min: 20 }, { kind: "teamRecord", max: 0.34 }]),
  // under twelve points a game for a team that won seven in ten
  themed("glue", "The Glue", "Career achievements", [{ kind: "stat", stat: "ppg", max: 12 }, { kind: "teamRecord", min: 0.7 }]),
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
  // centres who ran the offence: four assists a game or more
  themed("point-centers", "Point Centers", "Playing styles", [{ kind: "position", any: ["C"] }, { kind: "stat", stat: "apg", min: 4 }]),
  themed("triple-doubles", "Triple-Double Club", "Playing styles", [{ kind: "stat", stat: "rpg", min: 7 }, { kind: "stat", stat: "apg", min: 7 }]),
  // the three-point era's best who did not take them
  themed("no-threes", "No Threes", "Playing styles", [{ kind: "seasons", from: 1980 }, { kind: "stat", stat: "fg3a", max: 0.2 }]),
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
  // ---- the world, and the Olympic teams
  themed("world", "The World", "World and Olympic", [{ kind: "international" }], "greatness"),
  themed("europe", "Europe", "World and Olympic", [{ kind: "nation", any: EUROPE, label: "From Europe" }]),
  themed("balkans", "The Balkans", "World and Olympic", [{ kind: "nation", any: BALKANS, label: "From the countries of the former Yugoslavia" }]),
  themed("africa", "Africa", "World and Olympic", [{ kind: "nation", any: AFRICA, label: "From Africa" }]),
  themed("latin-america", "Latin America and the Caribbean", "World and Olympic", [{ kind: "nation", any: LATIN, label: "From Latin America or the Caribbean" }]),
  themed("asia-pacific", "Asia and the Pacific", "World and Olympic", [{ kind: "nation", any: PACIFIC, label: "From Asia or the Pacific" }]),
  // Lithuania and Brazil have eleven players: enough for a team in the cup, and an eight-man challenge in the Lab
  ...COUNTRIES.map((c) => ({ ...themed(`nation-${c.toLowerCase()}`, c, "World and Olympic", [{ kind: "nation", any: [c] }]), size: (c === "Lithuania" || c === "Brazil" ? 8 : 12) as 8 | 12 })),
  olympic("usa-1992", "The 1992 Dream Team", 1992, "jordami01 johnsma02 birdla01 barklch01 pippesc01 malonka01 stockjo01 ewingpa01 robinda01 mullich01 drexlcl01 laettch01"),
  olympic("usa-1996", "USA 1996", 1996, "barklch01 hardaan01 hillgr01 malonka01 millere01 olajuha01 onealsh01 paytoga01 pippesc01 richmmi01 robinda01 stockjo01"),
  olympic("usa-2008", "The 2008 Redeem Team", 2008, "bryanko01 jamesle01 wadedw01 anthoca01 paulch01 howardw01 boshch01 kiddja01 willide01 boozeca01 princta01 reddmi01"),
  olympic("usa-2012", "USA 2012", 2012, "chandty01 duranke01 jamesle01 westbru01 willide01 iguodan01 bryanko01 loveke01 hardeja01 paulch01 davisan02 anthoca01"),
  olympic("usa-2024", "USA 2024", 2024, "curryst01 jamesle01 duranke01 bookede01 edwaran01 tatumja01 holidjr01 davisan02 adebaba01 embiijo01 halibty01 whitede01"),
  // ---- names and families
  themed("fathers-and-sons", "Fathers and Sons", "Names and families", [{ kind: "family", any: ["father", "son"] }]),
  themed("brothers", "The Brothers", "Names and families", [{ kind: "family", any: ["brother"] }]),
  namesake("Johnson", "Johnsons"), namesake("Williams", "Williamses"), namesake("Jones", "Joneses"),
  namesake("Smith", "Smiths"), namesake("Davis", "Davises"), namesake("Robinson", "Robinsons"),
  bornIn(1963), bornIn(1984), bornIn(1988),
  themed("southpaws", "Southpaws", "Names and families", [{ kind: "left" }]),
  pending("jersey-numbers", "The Twenty-Threes", "Names and families", "Needs jersey numbers by season: no open source has them"),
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
  themed("deadline-day", "Deadline Day", "Unconventional", [{ kind: "seasonFlag", flag: "traded" }]),
  themed("teenagers", "The Teenagers", "Unconventional", [{ kind: "age", max: 19 }]),
  themed("elders", "The Elders", "Unconventional", [{ kind: "age", min: 38 }]),
  themed("under-six-three", "Under Six-Three", "Unconventional", [{ kind: "height", max: 74 }]),
  pending("what-could-have-been", "What Could Have Been", "Unconventional", "Needs injury history; a curated list would be subjective"),
];

/** What each themed roster is, in a plain line: shown on its team page and scouting sheet. */
export const ABOUT: Record<string, string> = {
  "allstars-1980s": "The best All-Star seasons of the 1980s, one a player",
  "allstars-1990s": "The best All-Star seasons of the 1990s, one a player",
  "allstars-2000s": "The best All-Star seasons of the 2000s, one a player",
  "allstars-2010s": "The best All-Star seasons of the 2010s, one a player",
  "generational-five": "The best roster that draws on at least five different decades",
  "old-school": "Seasons up to 1993–94 only, picked for inside scoring, rebounding and physical defence",
  "modern-warfare": "Seasons from 2013–14 on, picked for shooting and defence that can switch",
  "draft-1984": "The draft class of 1984, each man in his best season",
  "draft-1996": "The draft class of 1996, each man in his best season",
  "draft-2003": "The draft class of 2003, each man in his best season",
  "draft-class-wars": "The strongest roster that can be made from a single draft class",
  "second-round": "Second-round picks only, each in his best season",
  "undrafted": "Players no team drafted, each in his best season",
  "rookie-royalty": "Rookie seasons only",
  "number-ones": "First overall picks only, each in his best season",
  "late-picks": "Players taken with the 50th pick or later, each in his best season",
  "nearly-men": "Top-three picks who never made an All-Star team: good players, most of them, drafted to be more",
  "straight-from-school": "Americans who came into the league without going to college, from 1975 on",
  "ringless": "The greatest players who never won a championship",
  "forgotten-elite": "The best seasons by players who never won an MVP award",
  "one-man-army": "The best roster with no more than one MVP winner on it",
  "unsung": "The best seasons by players who never made an All-Star team",
  "championship-dna": "Seasons that ended with a championship, one a player",
  "sixth-men": "Sixth Man of the Year seasons only",
  "mercenaries": "Players who wore the shirts of four franchises or more",
  "last-dance": "Final seasons only: each man in the last year of his career",
  "lifers": "Players who spent a career of ten seasons or more with one franchise",
  "runners-up": "Seasons that took a fifth of the MVP vote or more, by men who never won the award",
  "enforcers": "All-Defensive seasons by players who never made an All-Star team",
  "heartbreakers": "The best players on teams that lost the Finals, as they were that season",
  "aba-alumni": "Players who also played in the ABA, in their best NBA seasons",
  "empty-calories": "Twenty points a game or more for a team that lost two games in three",
  "glue": "Twelve points a game or fewer for a team that won seven games in ten",
  "defensive-fortress": "The twelve best defensive seasons that make a team, one a player",
  "snipers": "The best shooting seasons since the three-point line came in",
  "architects": "The best playmaking seasons, one a player",
  "twin-towers": "A roster that starts two centres, with seven-footers preferred",
  "specialists": "Players with exactly one elite skill and nothing else above ordinary",
  "point-centers": "Centres who ran the offence: four assists a game or more",
  "triple-doubles": "Seasons of seven rebounds and seven assists a game or more",
  "no-threes": "The best seasons of the three-point era by players who did not shoot them",
  "college-kings": "The strongest roster that can be made from one university's alumni",
  "east-vs-west-east": "The Eastern Conference's best seasons, no more than two from any franchise",
  "east-vs-west-west": "The Western Conference's best seasons, no more than two from any franchise",
  "world": "The best players from outside the United States",
  "europe": "The best players from Europe",
  "balkans": "The best players from the countries of the former Yugoslavia",
  "africa": "The best players from Africa",
  "latin-america": "The best players from Latin America and the Caribbean",
  "asia-pacific": "The best players from Asia and the Pacific",
  "fathers-and-sons": "Players whose father or son also played in the league",
  "brothers": "Players whose brother also played in the league",
  "southpaws": "Left-handed shooters, from a short list of well-known cases",
  "deadline-day": "Seasons in which the player was traded: each man with one of his two clubs that year",
  "teenagers": "Seasons played at 19 or younger",
  "elders": "Seasons played at 38 or older",
  "under-six-three": "Nobody taller than 6 ft 2 in",
  "young-kings": "Seasons played at 21 or younger",
  "father-time": "Seasons played at 35 or older",
  "small-ball": "Nobody taller than 6 ft 6 in",
  "giants": "Seven-footers only",
};
for (const c of ["Canada", "France", "Serbia", "Australia", "Germany", "Spain", "Croatia", "Lithuania", "Brazil"]) ABOUT[`nation-${c.toLowerCase()}`] = `The best players from ${c}: born there, or raised there and a citizen`;
for (const [id, y, name] of [["usa-1992", 1992, "Barcelona"], ["usa-1996", 1996, "Atlanta"], ["usa-2008", 2008, "Beijing"], ["usa-2012", 2012, "London"], ["usa-2024", 2024, "Paris"]] as const)
  ABOUT[id] = `The United States team at the ${y} Olympics in ${name}, each man as he was in the NBA around that summer`;
for (const n of ["Johnson", "Williams", "Jones", "Smith", "Davis", "Robinson"])
  ABOUT[`named-${n.toLowerCase()}`] = `Twelve players named ${n}`;
for (const y of [1963, 1984, 1988]) ABOUT[`born-${y}`] = `Players born in ${y}, each in his best season`;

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
