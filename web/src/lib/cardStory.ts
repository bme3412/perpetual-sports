// One line for a player-season on a shelf: why this season belongs here. Assembled by fixed rules from values
// already in the universe (observed stats and awards, and one calculated fact: leading the league). Nothing is
// written by hand, so a line can be dull but not wrong. The shelf's theme decides what the line leads with.

import type { Challenge } from "./challenges";
import type { CandidateRule } from "./rules";
import type { AttrKey, Stint, Universe } from "./types";
import { ATTR_LABEL, heightLabel } from "./types";

const one = (v: number) => v.toFixed(1);
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const ord = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** for the middle of a sentence: "Champion" loses its capital, "MVP" and "All-NBA" keep theirs */
const mid = (s: string) => (/^Champion/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- league leaders (calculated)
type Lead = "ppg" | "rpg" | "apg" | "spg" | "bpg";
const LEAD_UNIT: Record<Lead, string> = { ppg: "points", rpg: "rebounds", apg: "assists", spg: "steals", bpg: "blocks" };
const LEADS = Object.keys(LEAD_UNIT) as Lead[];

const leaderCache = new WeakMap<Universe, Map<string, string>>();
/**
 * `${season}:${stat}` -> the stint id that led the league. A leader must have played 70% of the schedule, and the
 * claim is dropped when anyone with 20+ games averaged more (an injured star, or a traded player whose season is
 * split across stints): the line may miss a real leader, but it never names a false one.
 */
function leaders(U: Universe) {
  let m = leaderCache.get(U);
  if (m) return m;
  m = new Map();
  const bySeason = new Map<number, Stint[]>();
  for (const s of U.stints) {
    const a = bySeason.get(s.season);
    if (a) a.push(s);
    else bySeason.set(s.season, [s]);
  }
  for (const [season, stints] of bySeason) {
    const need = 0.7 * (U.league.get(season)?.games ?? 82);
    for (const k of LEADS) {
      let top: Stint | null = null;
      let rival = -1; // best average among everyone with 20+ games
      for (const s of stints) {
        const v = s[k];
        if (v == null || (s.g ?? 0) < 20) continue;
        if (v > rival) rival = v;
        if ((s.g ?? 0) >= need && (!top || v > (top[k] ?? 0))) top = s;
      }
      if (top && (top[k] ?? 0) >= rival) m.set(`${season}:${k}`, top.id);
    }
  }
  leaderCache.set(U, m);
  return m;
}
const ledIn = (s: Stint, U: Universe) => LEADS.filter((k) => leaders(U).get(`${s.season}:${k}`) === s.id);

// ---------------------------------------------------------------- pieces
/** "27.4 points, 11.2 rebounds, 5.1 assists": points always, then whichever of the rest is notable. */
function boxLine(s: Stint, lead?: Lead): string {
  const parts: string[] = [];
  const add = (k: Lead, floor: number) => {
    const v = s[k];
    if (v != null && (k === lead || v >= floor)) parts.push(`${one(v)} ${LEAD_UNIT[k]}`);
  };
  if (lead && lead !== "ppg") add(lead, 0);
  add("ppg", 0);
  if (lead !== "rpg") add("rpg", 8);
  if (lead !== "apg") add("apg", 6);
  if (parts.length < 3 && lead !== "bpg") add("bpg", 2.5);
  if (parts.length < 3 && lead !== "spg") add("spg", 2);
  return parts.slice(0, 3).join(", ") || "No box score line recorded";
}
const perGame = (s: Stint, lead?: Lead) => (s.ppg == null && !lead ? boxLine(s) : `${boxLine(s, lead)} a game`);

/** The season's honours, biggest first: "MVP and champion", "All-NBA 1st team", "All-Star". */
function honours(s: Stint): string | null {
  const a: string[] = [];
  if (s.mvp) a.push("MVP");
  if (s.ring) a.push("champion");
  if (s.dpoy) a.push("Defensive Player of the Year");
  if (!s.mvp && s.allNba) a.push(`All-NBA ${s.allNba} team`);
  if (s.roy) a.push("Rookie of the Year");
  if (s.smoy) a.push("Sixth Man of the Year");
  if (!a.length && s.allDef) a.push(`All-Defensive ${s.allDef} team`);
  if (!a.length && s.allStar) a.push("All-Star");
  if (!a.length) return null;
  const top = a.slice(0, 2);
  return cap(top.join(" and "));
}

/** The default line: what the season is known for, then the numbers. */
function seasonLine(s: Stint, U: Universe): string {
  const led = ledIn(s, U);
  const h = honours(s);
  if (led.length) {
    // the led numbers stand alone: "Led the league with 35.0 points and 3.2 steals a game"
    const what = led.slice(0, 2).map((k) => `${one(s[k] ?? 0)} ${LEAD_UNIT[k]}`).join(" and ");
    return `${h ? `${h}. ` : ""}Led the league with ${what} a game`;
  }
  return h ? `${h}: ${perGame(s)}` : cap(perGame(s));
}

/** Career honours in a phrase: "5 MVPs, 6 titles", "11 All-Star seasons". */
function careerLine(s: Stint): string | null {
  const p = s.player;
  const a: string[] = [];
  if (p.mvps) a.push(plural(p.mvps, "MVP"));
  if (p.rings) a.push(plural(p.rings, "title"));
  if (p.allStars) a.push(plural(p.allStars, "All-Star season"));
  else if (p.allNba) a.push(plural(p.allNba, "All-NBA team"));
  return a.length ? a.slice(0, 2).join(", ") : null;
}

const draftLine = (s: Stint): string | null => {
  const d = s.player.draft;
  if (d?.pick != null) return d.pick === 1 ? `First pick of ${d.year}` : `Picked ${ord(d.pick)} in ${d.year}`;
  if (d) return `Drafted in ${d.year}`;
  return s.player.undrafted === true ? "Never drafted" : null;
};

// ---------------------------------------------------------------- themes
const flat = (rules: CandidateRule[]): CandidateRule[] =>
  rules.flatMap((r) => (r.kind === "anyOf" ? flat(r.rules) : r.kind === "not" ? [] : [r]));

export function cardStory(s: Stint, c: Challenge, U: Universe): string {
  const p = s.player;
  const rules = flat(c.rules.candidate);
  const has = <K extends CandidateRule["kind"]>(kind: K) => rules.find((r): r is Extract<CandidateRule, { kind: K }> => r.kind === kind);
  const flag = (f: string) => rules.some((r) => r.kind === "seasonFlag" && r.flag === f);
  const career = (f: string) => rules.find((r): r is Extract<CandidateRule, { kind: "career" }> => r.kind === "career" && r.field === f);

  // --- how he got to the league
  if (has("draftYear")) {
    const d = draftLine(s);
    const cl = careerLine(s);
    return d ? `${d}. ${cl ? cap(cl) : cap(perGame(s))}` : seasonLine(s, U);
  }
  if (has("draftRound") || has("draftPick") || has("undrafted")) {
    const d = draftLine(s);
    const h = honours(s);
    return d ? `${d}. ${h ? `${h}: ` : ""}${h ? perGame(s) : cap(perGame(s))}` : seasonLine(s, U);
  }

  // --- when in his life
  if (flag("rookie")) return `${s.roy ? "Rookie of the Year" : "Rookie season"}${s.age != null ? ` at ${Math.round(s.age)}` : ""}: ${perGame(s)}`;
  if (flag("final")) return `Final season${s.age != null ? `, at ${Math.round(s.age)}` : ""}: ${perGame(s)}`;
  if (has("age") && s.age != null) {
    const h = honours(s);
    return `At ${Math.round(s.age)}: ${h ? `${mid(h)}, ` : ""}${perGame(s)}`;
  }
  if (has("height") && p.ht != null) return `${heightLabel(p.ht)}. ${seasonLine(s, U)}`;

  // --- what his career lacks, or is full of
  const rings = career("rings");
  if (rings && rings.max === 0) {
    const cl = [p.mvps ? plural(p.mvps, "MVP") : null, p.allStars ? plural(p.allStars, "All-Star season") : null, !p.allStars && p.allNba ? plural(p.allNba, "All-NBA team") : null].filter(Boolean);
    return `${cl.length ? cap(cl.slice(0, 2).join(", ")) : cap(plural(p.seasons, "season"))}, no title. ${cap(perGame(s))} here`;
  }
  const mvps = career("mvps");
  if (mvps && mvps.max === 0) {
    const cl = p.allNba ? plural(p.allNba, "All-NBA team") : p.allStars ? plural(p.allStars, "All-Star season") : null;
    return cl ? `${cap(cl)}, never MVP. ${cap(perGame(s))} here` : seasonLine(s, U);
  }
  const stars = career("allStars");
  if (stars && stars.max === 0) return `Never an All-Star. ${seasonLine(s, U)}`;
  if (career("franchiseCount")) return `${plural(p.franchises.length, "franchise")} in ${plural(p.seasons, "season")}. ${cap(perGame(s))} here`;
  if (flag("smoy")) return `Sixth Man of the Year: ${one(s.ppg ?? 0)} points in ${s.mpg != null ? `${Math.round(s.mpg)} minutes` : "a reserve's minutes"} a game`;

  // --- one skill
  const elite = has("eliteSkills");
  if (elite) {
    const core: AttrKey[] = ["sco", "sho", "pla", "reb", "def", "rim"];
    const top = core.filter((k) => (s.A[k] ?? 0) >= elite.threshold)[0];
    if (top) return `${ATTR_LABEL[top]} rated ${s.A[top]}, nothing else above ${elite.othersMax ?? elite.threshold}. ${cap(perGame(s))}`;
  }
  if (c.objective === "shooting") {
    const three = s.fg3p != null && s.fg3a != null && s.fg3a >= 1 ? `${pct(s.fg3p)} from three on ${one(s.fg3a)} attempts a game` : null;
    const ft = s.ftp != null ? `${pct(s.ftp)} at the line` : null;
    const got = [three, three ? null : s.tsp != null ? `${pct(s.tsp)} true shooting` : null, ft].filter(Boolean);
    if (got.length) return `${cap(got.slice(0, 2).join(", "))}; ${one(s.ppg ?? 0)} points`;
  }
  if (c.objective === "playmaking" && s.apg != null) {
    const led = ledIn(s, U).includes("apg");
    return `${led ? "Led the league: " : ""}${one(s.apg)} assists a game${s.tov != null && s.tov > 0 ? `, ${one(s.apg / s.tov)} for every turnover` : ""}${s.ppg != null ? `; ${one(s.ppg)} points` : ""}`;
  }
  if (c.objective === "defense" || c.objective === "rebounding") {
    const award = s.dpoy ? "Defensive Player of the Year" : s.allDef ? `All-Defensive ${s.allDef} team` : null;
    const nums = [s.bpg != null && s.bpg >= 1 ? `${one(s.bpg)} blocks` : null, s.spg != null && s.spg >= 1 ? `${one(s.spg)} steals` : null, s.rpg != null && s.rpg >= 8 ? `${one(s.rpg)} rebounds` : null].filter(Boolean);
    const untracked = s.bpg == null && s.spg == null; // before 1973-74
    const body = nums.length ? `${nums.slice(0, 2).join(", ")} a game` : null;
    const tail = untracked ? `${body ? `${body}; ` : ""}blocks and steals not yet recorded` : body;
    if (award || tail) return cap([award, tail].filter(Boolean).join(": "));
  }

  // --- a franchise: the season, and how long he stayed
  const fr = has("franchise");
  if (fr && fr.ids.length === 1) {
    const years = new Set((U.stintsByPlayer.get(s.pid) ?? []).filter((x) => x.fr === fr.ids[0]).map((x) => x.season)).size;
    return `${seasonLine(s, U)}. ${years === 1 ? "His only season" : `One of ${years} seasons`} here`;
  }
  return seasonLine(s, U);
}
