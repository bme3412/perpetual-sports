"use client";
// The scouting report on a team's page (app/league ?t=<id>): the read on the team, then a card for every player.
import { useState } from "react";
import type { LeagueTeam } from "@/lib/leagueDef";
import { COMPARE_KEYS } from "@/lib/matchup";
import { usePlayerNote } from "@/lib/notes";
import { ordinal, playerRead, type RotationLine, type Scout } from "@/lib/scout";
import { shortNames } from "@/lib/story";
import { ATTR_LABEL, heightLabel, seasonLabel, type AttrKey, type Stint } from "@/lib/types";
import { Accolades, fmt } from "./ui";
import { eraName } from "./league";
import { Portrait } from "./Portrait";

const SHORT: Partial<Record<AttrKey, string>> = { sco: "Score", sho: "Shoot", pla: "Pass", reb: "Reb", def: "Def", rim: "Rim" };
const one = (v: number | null) => (v == null ? "–" : v.toFixed(1));
const pc = (v: number | null, d = 1) => (v == null ? "–" : `${(v * 100).toFixed(d)}`);
const surname = (s: Stint) => s.player.name.split(" ").slice(-1)[0];

/** The read on the team: a verdict, then strengths, weak spots and how to beat it beside the team's profile. */
export function ScoutingReport({ t, sc }: { t: LeagueTeam; sc: Scout }) {
  return (
    <section className="rule-heavy mt-8 pt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 className="display text-[1.9rem]">The report in detail</h2>
        <span className="label text-[0.68rem] text-muted">Ranked against all {sc.n} teams on the ladder · ratings are estimates</span>
      </div>

      <div className="mt-7 grid grid-cols-1 gap-x-12 gap-y-8 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <Notes title="Strengths" mark="+" items={sc.strengths} color="var(--ok)" />
          <Notes title="Weak spots" mark="−" items={sc.weaknesses} color="var(--bad)" />
          <Notes title="How to beat them" mark="→" items={sc.beat} color={t.c1} />
        </div>
        <div className="lg:col-span-5">
          <Profile t={t} sc={sc} />
        </div>
      </div>
    </section>
  );
}

/** The outlook and the style of play, side by side: the short form of the report, used where a team is opened on the Ladder. */
export function ScoutBrief({ sc }: { sc: Scout }) {
  const block = (title: string, lines: string[]) => (
    <div>
      <h3 className="label text-[0.72rem] text-muted">{title}</h3>
      <div className="mt-2 space-y-2 text-[1rem] leading-snug text-ink-2">{lines.map((x) => <p key={x}>{x}</p>)}</div>
    </div>
  );
  return (
    <div className="grid grid-cols-1 gap-x-12 gap-y-6 lg:grid-cols-2">
      {block("Outlook", sc.outlook)}
      {block("How they play", sc.style)}
    </div>
  );
}

function Notes({ title, mark, items, color }: { title: string; mark: string; items: string[]; color: string }) {
  if (!items.length) return null;
  return (
    <div>
      <h3 className="label text-[0.72rem] text-muted">{title}</h3>
      <ul className="mt-2 space-y-2">
        {items.map((x) => (
          <li key={x} className="flex gap-3 text-[1rem] leading-snug text-ink-2">
            <span className="num mt-[0.1rem] w-3 flex-none text-center font-semibold" style={{ color }} aria-hidden>{mark}</span>
            <span>{x}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The starting five's six simulator ratings as bars, with the ladder's median marked and the team's rank on each. */
function Profile({ t, sc }: { t: LeagueTeam; sc: Scout }) {
  const home = sc.courts.find((c) => c.rs.id === t.homeEra);
  return (
    <div className="border border-ink bg-sheet p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="label text-[0.72rem]">The starting five</h3>
        <span className="label text-[0.62rem] text-muted">▏ladder median</span>
      </div>
      <dl className="mt-3 space-y-2.5">
        {sc.dims.map((d) => (
          <div key={d.key}>
            <div className="flex items-baseline justify-between gap-3 text-[0.88rem]">
              <dt>{d.label}{d.homeWeight !== 1 && <span className="label ml-1.5 text-[0.6rem] text-muted" title={`How much it counts under ${eraName(t.homeEra).toLowerCase()} rules, its home court`}>×{d.homeWeight.toFixed(2)} at home</span>}</dt>
              <dd className="num text-[0.82rem]"><span className="text-[1rem]">{Math.round(d.v)}</span> <span className="text-muted">· {ordinal(d.rank)}</span></dd>
            </div>
            <div className="relative mt-1 h-2.5 bg-paper ring-1 ring-rule" role="img" aria-label={`${d.label} ${Math.round(d.v)}, ${ordinal(d.rank)} of ${sc.n}`}>
              <span className="absolute inset-y-0 left-0" style={{ width: `${d.v}%`, background: t.c1 }} />
              <span className="absolute -inset-y-1 w-px bg-ink" style={{ left: `${d.median}%` }} />
            </div>
          </div>
        ))}
      </dl>
      <div className="mt-4 grid grid-cols-3 gap-3 border-t border-rule pt-3">
        <Stat big={sc.height.v == null ? "–" : heightLabel(sc.height.v)} small={sc.height.rank == null ? "Starters' height" : `Starters' height · ${ordinal(sc.height.rank)}`} />
        <Stat big={sc.bench.v == null ? "–" : String(Math.round(sc.bench.v))} small={sc.bench.rank == null ? "No bench" : `Bench rating · ${ordinal(sc.bench.rank)}`} />
        <Stat big={sc.usage ? `${Math.round(sc.usage.sum)}%` : "–"} small="Starters' usage, summed" title="The share of possessions each starter used with his own team that season, added up. A real five uses 100%." />
      </div>
      <p className="mt-3 text-[0.8rem] leading-snug text-muted">
        Ratings run 0 to 100 and are estimated from each player&apos;s season. Playmaking and rim protection count the best man half
        and the five&apos;s average half, as the simulator does. Home court: {eraName(t.homeEra).toLowerCase()} rules
        {home ? `, ${sc.courts.indexOf(home) === 0 ? "the best of the four for this team" : `the ${ordinal(sc.courts.indexOf(home) + 1)} best of the four for this team`}` : ""}.
      </p>
    </div>
  );
}

function Stat({ big, small, title }: { big: string; small: string; title?: string }) {
  return (
    <div title={title}>
      <div className="num text-[1.15rem] leading-none">{big}</div>
      <div className="label mt-1 text-[0.6rem] leading-snug text-muted">{small}</div>
    </div>
  );
}

/** One player: who he was that season, what he did, how he rates and what the simulator asks of him here. */
export function PlayerCard({ t, r, cup, compact = false }: { t: LeagueTeam; r: RotationLine; cup?: { gp: number; pts: number } | null; compact?: boolean }) {
  const s = r.s;
  const read = playerRead(s);
  const note = usePlayerNote(s.id);
  const [open, setOpen] = useState(false);
  const role = r.role === "starter" ? `Starter · ${r.min} min`
    : r.role === "reserve" ? `${r.min} min · in for ${r.covers.map(surname).join(", ") || "the starters"}`
    : "Out of the rotation";
  return (
    // on a phone the portrait sits beside the name alone and everything under it has the card's whole width
    <article className={`grid grid-cols-[auto_minmax(0,1fr)] content-start gap-x-3 border-t-[3px] bg-sheet p-3.5 sm:gap-x-4 ${r.role === "out" ? "opacity-75" : ""}`} style={{ borderTopColor: t.c1 }}>
      <Portrait pid={s.pid} name={s.player.name} color={t.c1} size={compact ? 64 : 92} className="max-sm:!h-16 max-sm:!w-16 sm:row-span-2" />
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 className="display text-[1.25rem] leading-tight">{s.player.name}</h3>
          <span className="label text-[0.65rem] text-muted">{role}</span>
        </div>
        <div className="label mt-0.5 text-[0.65rem] text-muted">
          {s.pos ?? "–"} · {seasonLabel(s.season)} {s.teamName} · age {fmt.int(s.age)} · {heightLabel(s.player.ht)}{s.player.wt ? `, ${s.player.wt} lb` : ""}
        </div>
        <div className="mt-1"><Accolades s={s} /></div>
      </div>
      <div className="col-span-2 min-w-0 max-sm:mt-1 sm:col-span-1 sm:col-start-2">
        <div className="num mt-2 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[0.8rem] sm:gap-x-4 sm:text-[0.85rem]">
          <span><b className="font-semibold">{one(s.ppg)}</b> pts</span>
          <span><b className="font-semibold">{one(s.rpg)}</b> reb</span>
          <span><b className="font-semibold">{one(s.apg)}</b> ast</span>
          {s.spg != null && <span>{one(s.spg)} stl</span>}
          {s.bpg != null && <span>{one(s.bpg)} blk</span>}
        </div>
        {/* on a phone a card opens on a tap: closed, it is the player and his three main numbers */}
        <div id={`more-${s.id}`} className={open ? "" : "max-sm:hidden"}>
        <div className="num mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[0.78rem] text-ink-2">
          <span title="True shooting percentage">TS {pc(s.tsp)}%</span>
          {s.fg3p != null && (s.fg3a ?? 0) > 0 && <span>3P {pc(s.fg3p)}% on {one(s.fg3a)}</span>}
          {s.ftp != null && <span>FT {pc(s.ftp)}%</span>}
          {s.usg != null && <span title="Share of his team's possessions he used that season">USG {s.usg.toFixed(1)}%</span>}
          {s.bpm != null && <span title="Box plus-minus">BPM {fmt.signed(s.bpm)}</span>}
        </div>

        {note && !compact && (
          <div className="mt-2.5 border-l-2 pl-3" style={{ borderLeftColor: t.c1 }}>
            <p className="text-[0.92rem] leading-snug">{note.note}</p>
            <p className="label mt-1.5 text-[0.62rem] leading-relaxed text-muted">
              <span className="text-ink">Brings</span> {note.gives} · <span className="text-ink">Lacks</span> {note.lacks}
            </p>
          </div>
        )}
        {!compact && (
          <div className="mt-2.5 grid grid-cols-3 gap-x-3 gap-y-1.5 sm:grid-cols-6">
            {COMPARE_KEYS.map((k) => {
              const v = s.A[k];
              return (
                <div key={k} title={`${ATTR_LABEL[k]}: ${v ?? "no rating"}`}>
                  <div className="label flex justify-between text-[0.58rem] text-muted"><span>{SHORT[k]}</span><span className="num text-ink">{v ?? "–"}</span></div>
                  <div className="mt-0.5 h-1.5 bg-paper ring-1 ring-rule"><div className="h-full" style={{ width: `${v ?? 0}%`, background: t.c1 }} /></div>
                </div>
              );
            })}
          </div>
        )}

        <p className="mt-2 text-[0.82rem] leading-snug text-ink-2">
          {compact ? <>Best at {read.best.map((b) => `${ATTR_LABEL[b.key].toLowerCase()} (${b.v})`).join(" and ")}{read.worst ? <>; weakest at {ATTR_LABEL[read.worst.key].toLowerCase()} ({read.worst.v})</> : null}. </>
            : read.worst ? <>Limited at {ATTR_LABEL[read.worst.key].toLowerCase()} ({read.worst.v}). </> : null}
          {r.min > 0 && <>Takes {Math.round(r.shots * 100)}% of the team&apos;s shots here{s.usg != null ? `, against a ${s.usg.toFixed(0)}% usage with his own team` : ""}. </>}
          {cup && cup.gp > 0 && <>{fmt.one(cup.pts / cup.gp)} points a game in today&apos;s cup. </>}
          {s.tags.length > 0 && <span className="italic text-muted">{s.tags.join(", ")}.</span>}
        </p>
        </div>
        <button type="button" aria-expanded={open} aria-controls={`more-${s.id}`} onClick={() => setOpen(!open)} className="label mt-2.5 flex w-full items-center justify-between border-t border-rule pt-2.5 text-[0.72rem] text-accent sm:hidden">
          <span>{open ? "Less" : `More on ${surname(s)}`}</span><span aria-hidden className="text-[1rem] leading-none">{open ? "−" : "+"}</span>
        </button>
      </div>
    </article>
  );
}

/** Every player's numbers in one table, with the minutes the simulator gives him. */
export function NumbersTable({ rot, box }: { rot: RotationLine[]; box: Map<string, { gp: number; pts: number }> }) {
  const anyCup = rot.some((r) => (box.get(r.s.id)?.gp ?? 0) > 0);
  const cols: { h: string; title?: string; v: (s: Stint) => string }[] = [
    { h: "PTS", v: (s) => one(s.ppg) }, { h: "REB", v: (s) => one(s.rpg) }, { h: "AST", v: (s) => one(s.apg) },
    { h: "STL", v: (s) => one(s.spg) }, { h: "BLK", v: (s) => one(s.bpg) },
    { h: "TS%", title: "True shooting", v: (s) => pc(s.tsp) }, { h: "3P%", v: (s) => ((s.fg3a ?? 0) > 0 ? pc(s.fg3p) : "–") },
    { h: "USG", title: "Usage rate with his own team", v: (s) => one(s.usg) }, { h: "BPM", title: "Box plus-minus", v: (s) => fmt.signed(s.bpm) },
    { h: "GRT", title: "Historical greatness of the season, 0 to 100", v: (s) => fmt.int(s.A.grt) },
  ];
  // on a phone the table is wider than the screen: the names stay put while the figures slide under them, and a
  // season every row shares is left out
  const short = shortNames(rot.map((r) => r.s));
  const oneSeason = rot.every((r) => r.s.season === rot[0]?.s.season);
  const seasonCol = oneSeason ? "max-sm:hidden" : "";
  const pinned = "sticky left-0 z-10 bg-paper max-sm:shadow-[6px_0_6px_-6px_rgba(23,21,15,0.25)]";
  return (
    <div>
      <p className="label mt-3 text-[0.65rem] text-muted sm:hidden">Slide the table sideways for every column →</p>
      <div className="overflow-x-auto">
      <table className="mt-1 w-full min-w-[40rem] text-[0.9rem] sm:mt-3 sm:min-w-[46rem]">
        <thead>
          <tr className="label border-b border-ink text-left text-[0.65rem] text-muted">
            <th className={`py-1 font-normal ${pinned}`}>Player</th>
            <th className={`py-1 font-normal ${seasonCol}`}>Season</th>
            <th className="py-1 text-right font-normal" title="Minutes a game in the simulator's rotation">MIN</th>
            <th className="py-1 text-right font-normal" title="Share of the team's shots in the simulator">Shots</th>
            {cols.map((c) => <th key={c.h} className="py-1 text-right font-normal" title={c.title}>{c.h}</th>)}
            {anyCup && <th className="py-1 pl-3 text-right font-normal" title="Points a game in today's cup (simulated)">Cup</th>}
          </tr>
        </thead>
        <tbody>
          {rot.map((r, i) => {
            const b = box.get(r.s.id);
            return (
              <tr key={r.s.id} className={`border-b ${i === 4 ? "border-b-ink" : "border-rule"} ${r.role === "out" ? "text-muted" : ""}`}>
                <td className={`whitespace-nowrap py-1.5 pr-3 ${pinned}`}><span className="sm:hidden">{short.get(r.s.id)}</span><span className="max-sm:hidden">{r.s.player.name}</span> <span className="label text-[0.62rem] text-muted">{r.s.pos ?? ""}</span></td>
                <td className={`num py-1.5 text-muted ${seasonCol}`}>{seasonLabel(r.s.season)}</td>
                <td className="num py-1.5 text-right">{r.min || "–"}</td>
                <td className="num py-1.5 text-right">{r.min ? `${Math.round(r.shots * 100)}%` : "–"}</td>
                {cols.map((c) => <td key={c.h} className="num py-1.5 text-right">{c.v(r.s)}</td>)}
                {anyCup && <td className="num py-1.5 pl-3 text-right text-ink-2">{b && b.gp ? fmt.one(b.pts / b.gp) : "–"}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      <p className="mt-2 text-[0.8rem] italic leading-snug text-muted">
        Box numbers are each player&apos;s real averages that season, with his own team. Minutes and shots are how the simulator plays this
        roster: each man&apos;s real minutes fitted to a team&apos;s 240, with anyone past the tenth man held for routs; shots go by usage. A game bends the plan: starters close a tight one and fouls sit a man down.
      </p>
    </div>
  );
}
