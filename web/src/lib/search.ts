// Finding a team on the ladder from what someone types. Every word typed has to be accounted for, by the team's
// name or by someone on its roster, and the results come best first:
//
//   whole words beat beginnings      "96" is the ’96 Bulls, not the 1996–97 Bulls or the 1960s Bulls
//   the short name beats the long    "bulls" ranks the teams called Bulls above a roster that includes a Bull
//   a year means the year it ended   "1996 bulls" and "96 bulls" are both the 1995–96 team, as "’96 Bulls" is
//   small slips are forgiven         "celtcs", "jordon": one letter out, in a word of five letters or more
//
// Words are compared with accents, case and punctuation removed, and they match from the start of a word:
// "war" finds the Warriors, "arr" finds nothing.

import type { LeagueTeam } from "./leagueDef";

/** Text as it is compared: lower case, no accents. */
export const fold = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const tokens = (v: string) => fold(v).split(/[^a-z0-9]+/).filter(Boolean);

const KIND_WORDS: Record<string, string> = {
  season: "one single season real", decade: "decade", college: "college alumni", franchise: "all time franchise", themed: "themed roster",
};
/** Other things a team is called. */
const ALIASES: [RegExp, string][] = [[/76ers/, "sixers philly"], [/trail blazers/, "blazers"], [/timberwolves/, "wolves"], [/cavaliers/, "cavs"], [/mavericks/, "mavs"]];

interface Entry {
  id: string;
  /** what the team is called in a sentence, and its years as people type them: the strongest evidence */
  short: string[];
  /** its full name, city, franchise code and other names */
  name: string[];
  kind: string[];
  players: { name: string; last: string; rest: string[] }[];
}
export type SearchIndex = Entry[];

/** `teams` in the order results should fall back on (ladder order); `rosterOf` gives a team's player names. */
export function buildIndex(teams: LeagueTeam[], rosterOf: (id: string) => string[]): SearchIndex {
  return teams.map((t) => {
    const short = tokens(t.short);
    const name = [...tokens(t.name), ...(t.fr ? tokens(t.fr) : [])];
    for (const [re, also] of ALIASES) if (re.test(fold(t.name))) name.push(...tokens(also));
    const [, a, b] = t.id.split(":");
    if (t.kind === "season" && /^\d{4}$/.test(a)) short.push(a, a.slice(2)); // "S:1996:CHI" is 1995–96: the year it ended
    if (t.kind === "decade" && /^\d{4}$/.test(b ?? "")) short.push(b, `${b}s`, `${b.slice(2)}s`); // "D:BOS:1980": 1980, 1980s, 80s
    const players = rosterOf(t.id).map((full) => {
      const w = tokens(full).filter((x) => !/^(jr|sr|ii|iii|iv)$/.test(x));
      return { name: full, last: w[w.length - 1] ?? "", rest: w.slice(0, -1) };
    });
    return { id: t.id, short: [...new Set(short)], name: [...new Set(name)], kind: tokens(KIND_WORDS[t.kind] ?? ""), players };
  });
}

/** One letter added, dropped, changed or swapped with its neighbour. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  const [long, shorter] = a.length > b.length ? [a, b] : [b, a];
  return long.slice(i + 1) === shorter.slice(i);
}

/** How well a typed word fits a word of the team: 1 the same, 0.7 its beginning, 0.4 one slip away, 0 not at all. */
function fit(typed: string, word: string): number {
  if (typed === word) return 1;
  // a number is a year or a jersey of digits: "19" is not the beginning of anything anyone means
  if (word.startsWith(typed)) return /^\d+$/.test(typed) ? 0 : 0.7;
  return typed.length >= 5 && oneSlip(typed, word) ? 0.4 : 0;
}
const best = (typed: string, words: string[]) => words.reduce((m, w) => Math.max(m, fit(typed, w)), 0);

export interface Hit { id: string; score: number; /** the players the search found the team by, if it took any */ who: string[] }

/** Teams matching every word of `query`, best first; ties stay in the index's order. Empty for an empty query. */
export function search(index: SearchIndex, query: string): Hit[] {
  const words = tokens(query);
  if (!words.length) return [];
  const out: Hit[] = [];
  for (const e of index) {
    // each word on its own: the team's name or the best player for it
    const teamFit = words.map((w) => ({ s: best(w, e.short), v: Math.max(3 * best(w, e.short), 2 * best(w, e.name), 0.5 * best(w, e.kind)) }));
    const playerFit = (p: Entry["players"][number], w: string) => Math.max(1.5 * fit(w, p.last), best(w, p.rest));
    let score = 0, inShort = 0, ok = true;
    let who: string[] = [];
    words.forEach((w, k) => {
      let player = 0, by = "";
      for (const p of e.players) {
        const v = playerFit(p, w);
        if (v > player) { player = v; by = p.name; }
      }
      const team = teamFit[k].v;
      if (team === 0 && player === 0) ok = false;
      else if (team >= player) { score += team; if (teamFit[k].s > 0) inShort++; }
      else { score += player; if (!who.includes(by)) who.push(by); }
    });
    if (ok && inShort === words.length) score += 2; // everything typed is in what the team is called
    // two or more words that are one man's name ("magic johnson") mean him, not the Magic and some Johnson
    for (const p of e.players) {
      const mine = words.map((w) => playerFit(p, w));
      if (mine.filter((v) => v > 0).length < 2) continue;
      let alt = 3, fine = true;
      mine.forEach((v, k) => {
        if (v > 0) alt += v + 1;
        else if (teamFit[k].v > 0) alt += teamFit[k].v;
        else fine = false;
      });
      if (fine && (!ok || alt > score)) { ok = true; score = alt; who = [p.name]; }
    }
    if (!ok) continue;
    out.push({ id: e.id, score, who });
  }
  return out.map((h, i) => ({ h, i })).sort((a, b) => b.h.score - a.h.score || a.i - b.i).map((x) => x.h);
}
