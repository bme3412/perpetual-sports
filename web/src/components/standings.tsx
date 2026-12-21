"use client";
// The Ladder as a table: every team in the pool on its rung, real and invented together, in order of strength
// as the simulation plays it out on neutral terms (lib/power.ts). The table can be searched, narrowed to a kind
// or an era, and sorted by any of its numbers; a row opens to the team's scouting report.
//
// The numbers are drawn as well as printed. Strength is a bar from the line an average real team stands on;
// and what a team's own rules are worth to it is a bar either side of nothing.
import { Fragment, useMemo, useState } from "react";
import { rankOfIndex, type LadderState } from "@/lib/ladder";
import { powerOf, powerText, type League } from "@/lib/league";
import type { LeagueTeam, SimRecord, TeamKind } from "@/lib/leagueDef";
import { RULE_SETS } from "@/lib/matchup";
import { buildIndex, search } from "@/lib/search";
import { TeamTag, eraName } from "./league";

const KINDS: { id: TeamKind; label: string }[] = [
  { id: "season", label: "Real seasons" },
  { id: "decade", label: "Decades" },
  { id: "college", label: "Colleges" },
  { id: "franchise", label: "All-time" },
  { id: "themed", label: "Themed" },
];
const PAGE = 100;

type SortKey = "rung" | "win" | "home" | "real";
/** a row on a phone: the rung, the team, its strength */
const ROW = "max-sm:grid max-sm:grid-cols-[2.5rem_minmax(0,1fr)_6.6rem] max-sm:items-center";
interface Row { t: LeagueTeam; rung: number; power: number }
/** a team's measured games as a record: "1,585–815" (nothing for a pool built before the games were counted) */
const record = (sim: SimRecord) => (sim.w != null && sim.l != null ? `${sim.w.toLocaleString("en-US")}–${sim.l.toLocaleString("en-US")}` : "");

export function Standings({ base, order, team, scout }: {
  base: League; order: LeagueTeam[]; team: LadderState | null;
  /** what opens under a row when its team is clicked */
  scout: (id: string) => React.ReactNode;
}) {
  const rows = useMemo(
    () => order.map((t, i): Row => ({ t, rung: rankOfIndex(i, team ? team.pos : Infinity), power: powerOf(base, t) })),
    [base, order, team],
  );
  const count = useMemo(() => new Map(KINDS.map((k) => [k.id, order.filter((t) => t.kind === k.id).length])), [order]);
  // the strength bar's scale: the same for every row, whatever is filtered
  const span = useMemo(() => {
    const ps = rows.map((r) => r.power);
    return { lo: Math.min(0, ...ps), hi: Math.max(0, ...ps) };
  }, [rows]);

  const [kind, setKind] = useState<TeamKind | "all">("all");
  const [era, setEra] = useState("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "rung", desc: false });
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);

  const index = useMemo(() => buildIndex(order, (id) => (base.rosters.get(id) ?? []).map((p) => p.player.name)), [order, base]);
  const hits = useMemo(() => (query.trim() ? new Map(search(index, query).map((h) => [h.id, h.who.slice(0, 2).join(" and ")])) : null), [index, query]);

  const shown = useMemo(() => {
    const list = rows.filter((r) => (kind === "all" || r.t.kind === kind) && (era === "all" || r.t.homeEra === era) && (!hits || hits.has(r.t.id)));
    if (sort.key === "rung" && !sort.desc) return list;
    // a team with nothing in the column sorts last either way
    const v = (r: Row) => (sort.key === "win" ? r.t.sim?.win : sort.key === "home" ? r.t.sim?.home : sort.key === "real" ? r.t.real?.net : -r.rung) ?? null;
    return [...list].sort((a, b) => {
      const x = v(a), y = v(b);
      if (x == null || y == null) return x == null && y == null ? a.rung - b.rung : x == null ? 1 : -1;
      return (sort.desc ? y - x : x - y) || a.rung - b.rung;
    });
  }, [rows, kind, era, hits, sort]);
  const plain = kind === "all" && era === "all" && !hits && sort.key === "rung" && !sort.desc;
  const reset = () => { setLimit(PAGE); setOpen(null); };
  const by = (key: SortKey) => { setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== "rung" })); reset(); };

  const head = (key: SortKey, label: string, title: string, align = "text-right") => (
    <th scope="col" className={`py-1.5 pl-4 font-normal max-sm:hidden ${align}`} aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : undefined}>
      <button type="button" onClick={() => by(key)} title={title} className={`label text-[0.68rem] hover:text-accent ${sort.key === key ? "text-ink" : "text-muted"}`}>
        {label}{sort.key === key ? (sort.desc ? " ↓" : " ↑") : ""}
      </button>
    </th>
  );
  const chip = (on: boolean) => `label px-2.5 py-1.5 text-[0.72rem] ${on ? "bg-ink text-paper" : "border border-ink hover:bg-wood"}`;
  const ownRow = team && plain ? team.pos + 1 : null;
  const cols = 6;
  const you = team && (
    <tr className="border-b border-rule bg-sheet max-sm:grid max-sm:grid-cols-[2.5rem_minmax(0,1fr)] max-sm:items-center" style={{ boxShadow: "inset 4px 0 0 var(--accent)" }}>
      <td className="num py-2 pl-2 font-semibold text-accent">{team.pos + 1}</td>
      <td colSpan={cols - 1} className="py-2"><span className="display text-[1.05rem] text-accent">{team.name}</span> <span className="label ml-1 text-[0.68rem] text-accent">your team · {team.w}–{team.l}</span></td>
    </tr>
  );

  // where nothing (an average real team) falls on the strength bar, and a row's bar from it
  const zero = (0 - span.lo) / (span.hi - span.lo || 1);
  const bar = (p: number, color: string) => {
    const at = (p - span.lo) / (span.hi - span.lo || 1);
    return (
      <span className="relative inline-block h-2.5 w-10 bg-rule/60 align-middle sm:w-28" aria-hidden="true">
        <span className="absolute inset-y-0" style={{ left: `${Math.min(at, zero) * 100}%`, width: `${Math.abs(at - zero) * 100}%`, background: p >= 0 ? color : "var(--muted)" }} />
        <span className="absolute inset-y-[-3px] w-px bg-ink" style={{ left: `${zero * 100}%` }} />
      </span>
    );
  };

  return (
    <div>
      <div className="grid grid-cols-2 items-end gap-x-3 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-4">
        <label className="col-span-2 sm:min-w-[16rem] sm:flex-1">
          <span className="sr-only">Search the ladder for a team or a player</span>
          <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); reset(); }} placeholder="Find a team or a player: ’96 Bulls, Duke, Jordan…"
            className="block w-full border border-ink bg-sheet px-3 py-2 text-[1rem] placeholder:text-muted" />
        </label>
        <label className="flex min-w-0 items-center gap-2">
          <span className="label text-[0.68rem] text-muted">Era</span>
          <select value={era} onChange={(e) => { setEra(e.target.value); reset(); }} className="min-w-0 border border-ink bg-sheet px-2 py-2 text-[0.95rem] max-sm:w-full">
            <option value="all">Every era</option>
            {RULE_SETS.map((r) => <option key={r.id} value={r.id}>{eraName(r.id)}</option>)}
          </select>
        </label>
        {/* on a phone the columns that sort the table are folded under each team's name, so the order is chosen here */}
        <label className="flex min-w-0 items-center gap-2 sm:hidden">
          <span className="label text-[0.68rem] text-muted">Order</span>
          <select value={sort.key} onChange={(e) => { const key = e.target.value as SortKey; setSort({ key, desc: key !== "rung" }); reset(); }} className="w-full min-w-0 border border-ink bg-sheet px-2 py-2 text-[0.95rem]">
            <option value="rung">By rung</option>
            <option value="win">Games won</option>
            <option value="home">Own rules</option>
            <option value="real">Real season</option>
          </select>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Kind of team">
        <button type="button" aria-pressed={kind === "all"} onClick={() => { setKind("all"); reset(); }} className={chip(kind === "all")}>Everyone · {order.length}</button>
        {KINDS.map((k) => (
          <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => { setKind(k.id); reset(); }} className={chip(kind === k.id)}>{k.label} · {count.get(k.id)}</button>
        ))}
      </div>

      <p className="mt-3 text-[0.9rem] text-muted" aria-live="polite">
        {shown.length === order.length ? `All ${order.length} teams` : `${shown.length} of ${order.length} teams`}
        {hits ? ` matching “${query.trim()}”` : ""}{sort.key !== "rung" || sort.desc ? ", sorted by your column" : ", in rung order"}.
      </p>

      {/* a phone has room for the rung, the team and its strength: the other figures go under the team's name */}
      <div className="mt-2 sm:overflow-x-auto">
        {/* on a phone the table is laid out as a grid of three columns, not by the table's own rules: browsers disagree
            about the width of columns whose cells are all hidden, and an opened row spans all six */}
        <table className="w-full text-[0.95rem] max-sm:block sm:min-w-[46rem]">
          <thead className="max-sm:block">
            <tr className={`border-b border-ink text-left ${ROW}`}>
              <th scope="col" className="py-1.5 font-normal sm:w-[3.5rem]" aria-sort={sort.key === "rung" ? (sort.desc ? "descending" : "ascending") : undefined}>
                <button type="button" onClick={() => by("rung")} title="The rung: every team in order of strength" className={`label text-[0.68rem] hover:text-accent ${sort.key === "rung" ? "text-ink" : "text-muted"}`}>Rung{sort.key === "rung" ? (sort.desc ? " ↓" : " ↑") : ""}</button>
              </th>
              <th scope="col" className="label py-1.5 text-[0.68rem] font-normal text-muted">Team</th>
              <th scope="col" className="label py-1.5 pl-2 text-[0.68rem] font-normal text-muted sm:pl-4" title="Points better than an average real NBA team, from its simulated games on neutral terms. The rung follows this.">Strength</th>
              {head("win", "Won", "Its record in its measured games, against the whole pool, and the share of them it won")}
              {head("home", "Own rules", "What its own era's rules are worth to it, in points, against teams of other eras")}
              {head("real", "Real season", "A real team's record and net rating that season")}
            </tr>
          </thead>
          <tbody className="max-sm:block">
            {shown.slice(0, limit).map((r) => {
              const isOpen = open === r.t.id;
              const sim = r.t.sim;
              return (
                <Fragment key={r.t.id}>
                  {ownRow != null && r.rung === ownRow + 1 && you}
                  <tr className={`border-b border-rule ${ROW} ${isOpen ? "bg-sheet" : "hover:bg-sheet/70"}`}>
                    <td className="num py-2 pl-1 text-[1.02rem] sm:pl-2">{r.rung}</td>
                    <th scope="row" className="py-2 text-left font-normal">
                      <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.t.id)} className="group text-left max-sm:block max-sm:w-full">
                        <span className="max-sm:flex max-sm:items-center max-sm:gap-1.5">
                          <span className="min-w-0 group-hover:text-accent"><TeamTag L={base} id={r.t.id} size="sm" link={false} /></span>
                          <span className={`inline-block flex-none text-muted transition-transform sm:hidden ${isOpen ? "rotate-90" : ""}`} aria-hidden="true">›</span>
                        </span>
                        {hits?.get(r.t.id) && <span className="text-[0.85rem] italic text-ink-2 max-sm:block sm:ml-2">with {hits.get(r.t.id)}</span>}
                        <span className={`ml-2 inline-block text-muted transition-transform max-sm:hidden ${isOpen ? "rotate-90" : ""}`} aria-hidden="true">›</span>
                        {/* each figure stays whole, and the line breaks between them when a phone has no room for all three */}
                        <span className="label mt-1 block text-[0.64rem] leading-[1.45] text-muted sm:hidden">
                          {[
                            sim && (record(sim) ? `Won ${record(sim)} (${Math.round(sim.win * 100)}%)` : `Won ${Math.round(sim.win * 100)}%`),
                            sim?.home != null && `own rules ${powerText(sim.home)}`,
                            r.t.real && `real ${r.t.real.w}–${r.t.real.l}`,
                          ].filter((v): v is string => !!v).map((v, i, all) => (
                            <Fragment key={v}><span className="whitespace-nowrap">{v}{i < all.length - 1 ? " ·" : ""}</span>{" "}</Fragment>
                          ))}
                        </span>
                      </button>
                    </th>
                    <td className="whitespace-nowrap py-2 pl-2 sm:pl-4">
                      <span className="num inline-block w-[3.4rem] font-semibold">{powerText(r.power)}</span>
                      {bar(r.power, r.t.c1)}
                    </td>
                    <td className="whitespace-nowrap py-2 pl-4 text-right max-sm:hidden">
                      {sim ? <>{record(sim) && <span className="num mr-2 text-[0.88rem] text-muted">{record(sim)}</span>}<span className="num inline-block w-[2.6rem]">{Math.round(sim.win * 100)}%</span></> : <span className="text-muted">–</span>}
                    </td>
                    <td className="whitespace-nowrap py-2 pl-4 text-right max-sm:hidden">
                      {sim?.home != null ? (
                        <>
                          <span className={`num ${Math.abs(sim.home) >= 1 ? "" : "text-muted"}`}>{powerText(sim.home)}</span>
                          <span className="relative ml-2 inline-block h-2.5 w-12 bg-rule/60 align-middle" aria-hidden="true">
                            <span className="absolute inset-y-0 bg-ink" style={sim.home >= 0 ? { left: "50%", width: `${Math.min(50, sim.home * 5)}%` } : { right: "50%", width: `${Math.min(50, -sim.home * 5)}%` }} />
                            <span className="absolute inset-y-[-3px] left-1/2 w-px bg-ink" />
                          </span>
                        </>
                      ) : <span className="text-muted">–</span>}
                    </td>
                    <td className="whitespace-nowrap py-2 pl-4 text-right text-[0.88rem] max-sm:hidden">
                      {r.t.real ? <><span className="num">{r.t.real.w}–{r.t.real.l}</span> <span className="num text-muted">{powerText(r.t.real.net)}</span></> : <span className="text-muted">–</span>}
                    </td>
                  </tr>
                  {isOpen && <tr className="max-sm:block"><td colSpan={cols} className="pb-3 max-sm:block"><div className="land max-sm:-mx-4">{scout(r.t.id)}</div></td></tr>}
                </Fragment>
              );
            })}
            {/* a team on the bottom rung has no pool team under it to be drawn above */}
            {ownRow != null && ownRow > order.length && limit >= shown.length && you}
          </tbody>
        </table>
      </div>
      {shown.length === 0 && <p className="mt-3 italic text-muted">No team on the ladder matches that.</p>}
      {shown.length > limit && (
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" onClick={() => setLimit(limit + PAGE)} className="label border border-ink px-4 py-2.5 text-[0.75rem] hover:bg-wood">Show {Math.min(PAGE, shown.length - limit)} more</button>
          <button type="button" onClick={() => setLimit(shown.length)} className="label border border-ink px-4 py-2.5 text-[0.75rem] hover:bg-wood">Show all {shown.length}</button>
        </div>
      )}

      <dl className="mt-5 grid max-w-5xl grid-cols-1 gap-x-10 gap-y-3 text-[0.85rem] leading-snug text-muted md:grid-cols-2">
        <div><dt className="label inline text-[0.68rem] text-ink">Strength </dt><dd className="inline">Points better than an average real NBA team. Each team met 300 others four times, on both courts and under both teams&apos; rules, and every game counted for both sides. The line on the bar is that average team. Good to about ±0.3: in the middle of the ladder, teams within fifteen rungs of each other are level.</dd></div>
        <div><dt className="label inline text-[0.68rem] text-ink">Won </dt><dd className="inline">Its record in those games, against the whole pool, and the share of them it won. The pool is stronger than a real league, so a good real team wins fewer here than it really did.</dd></div>
        <div><dt className="label inline text-[0.68rem] text-ink">Own rules </dt><dd className="inline">What its own era&apos;s rules are worth to it: against the same teams of other eras, its margin under its rules less its margin under theirs. A big number is a team of its time; near nothing, a team that travels.</dd></div>
        <div className="md:col-span-2"><dt className="label inline text-[0.68rem] text-ink">Read with care </dt><dd className="inline">Real teams are held to their real records. Between eras there is no record to check the simulation against, so the order across eras is the model&apos;s estimate.</dd></div>
      </dl>
    </div>
  );
}
