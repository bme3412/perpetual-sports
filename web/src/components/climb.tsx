"use client";
// The ladder drawn as a climb. On the left, every rung at once: a tall strip with one tick per team in that
// team's color, banded into four named tiers, with the viewer's team on it, the best rung it has held and the
// line of where it has been. On the right, the rungs around one point of the strip in full, with the teams that
// can be called out marked where they stand. Clicking the strip moves the right-hand view there.
//
// The strip is not to scale: the top 25 rungs get a sixth of its height, because that is where the names are
// and where a climb ends. Each tier is linear within itself.
import { useMemo, useState } from "react";
import { CALLS_PER_DAY, rankOfIndex, type CallOption, type LadderState } from "@/lib/ladder";
import { nickname, powerOf, powerText, type League } from "@/lib/league";
import type { LeagueTeam } from "@/lib/leagueDef";
import { buildIndex, search } from "@/lib/search";
import { TeamTag } from "./league";

const KIND: Record<string, string> = { season: "one season", decade: "a decade", college: "college alumni", franchise: "all-time franchise", themed: "themed roster" };
/** The tiers, top down: the last rank in each, and the share of the strip's height it is given. */
export const TIERS = [
  { name: "The summit", to: 25, share: 0.17, what: "Themed super-rosters and the best all-time franchises" },
  { name: "Contenders", to: 150, share: 0.26, what: "All-time rosters, the best decades and colleges, the very best real teams" },
  { name: "The pack", to: 500, share: 0.34, what: "Real season teams and decades" },
  { name: "The floor", to: Infinity, share: 0.23, what: "Mostly real season teams. Every new team starts at the bottom" },
];
const STRIP_H = 560;
const NEAR = 5;
const MAX_HITS = 30;

interface Row { rank: number; t: LeagueTeam | null }

export function Climb({ base, order, team, options, callsLeft, canCall, onCall, scout }: {
  base: League; order: LeagueTeam[]; team: LadderState | null; options: CallOption[]; callsLeft: number; canCall: boolean; onCall: (idx: number) => void;
  /** what opens under a rung when its team is clicked */
  scout: (id: string) => React.ReactNode;
}) {
  const total = order.length + (team ? 1 : 0);
  const own = team ? team.pos + 1 : null;
  const rows = useMemo(() => {
    const list: Row[] = order.map((t, i) => ({ rank: rankOfIndex(i, team ? team.pos : Infinity), t }));
    if (team) list.splice(team.pos, 0, { rank: team.pos + 1, t: null });
    return list;
  }, [order, team]);

  // rank -> height on the strip (0 top, 1 bottom), and back
  const bands = useMemo(
    () => TIERS.map((t, i) => {
      const from = i === 0 ? 1 : TIERS[i - 1].to + 1;
      const top = TIERS.slice(0, i).reduce((sum, x) => sum + x.share, 0);
      return { ...t, from, to: Math.min(t.to, total), top, bottom: top + t.share };
    }).filter((b) => b.from <= b.to),
    [total],
  );
  const y = (rank: number) => {
    const b = bands.find((x) => rank <= x.to) ?? bands[bands.length - 1];
    return b.top + ((rank - b.from + 0.5) / (b.to - b.from + 1)) * (b.bottom - b.top);
  };
  const rankAt = (f: number) => {
    const b = bands.find((x) => f <= x.bottom) ?? bands[bands.length - 1];
    return Math.max(1, Math.min(total, Math.round(b.from - 0.5 + ((f - b.top) / (b.bottom - b.top)) * (b.to - b.from + 1))));
  };

  // where the right-hand view looks: the viewer's team, until the strip is clicked
  const [look, setLook] = useState<number | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const center = look ?? own ?? 1;
  const lo = Math.max(1, Math.min(total - 2 * NEAR, center - NEAR)), hi = Math.min(total, lo + 2 * NEAR);
  const callAt = new Map(options.map((o) => [o.rank, o]));
  const near = rows.filter((r) => (r.rank >= lo && r.rank <= hi) || (look == null && callAt.has(r.rank)));

  // search (lib/search.ts): by the team's name or by anyone on its roster, best match first
  const [query, setQuery] = useState("");
  const index = useMemo(() => buildIndex(order, (id) => (base.rosters.get(id) ?? []).map((p) => p.player.name)), [order, base]);
  const byId = useMemo(() => new Map(rows.filter((r) => r.t).map((r) => [r.t!.id, r])), [rows]);
  const hits = useMemo(() => (query.trim() ? search(index, query).map((h) => ({ r: byId.get(h.id)!, who: h.who })).filter((h) => h.r) : null), [index, byId, query]);
  const with_ = new Map((hits ?? []).map((h) => [h.r.t!.id, h.who.slice(0, 2).join(" and ")]));
  const shown = hits ? hits.slice(0, MAX_HITS).map((h) => h.r) : near;

  // the trail: the team's rank after each of its games, oldest on the left, running into the strip
  const trail = useMemo(() => {
    if (!team?.log.length) return null;
    const ranks = [team.log[0].from, ...team.log.map((e) => e.to)];
    return ranks.map((r, i) => `${((i / (ranks.length - 1 || 1)) * 100).toFixed(1)},${(y(r) * STRIP_H).toFixed(1)}`).join(" ");
    // y depends only on the bands
  }, [team?.log, bands]); // eslint-disable-line react-hooks/exhaustive-deps

  const pct = (f: number) => `${(f * 100).toFixed(2)}%`;
  return (
    <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      {/* ------------------------------------------------ the whole ladder */}
      {/* drawn STRIP_H tall; on a phone it is squeezed to a little over half that, so the rungs are not a screen away */}
      <div className="grid h-[320px] grid-cols-[minmax(0,1fr)_5rem_3rem] gap-x-2 sm:h-[560px] sm:grid-cols-[minmax(0,1fr)_7rem_3rem]">
        <div className="relative">
          {bands.map((b) => (
            <div key={b.name} className="absolute inset-x-0 border-t border-ink pt-1.5 pr-1" style={{ top: pct(b.top), height: pct(b.bottom - b.top) }}>
              <div className="display text-[1.15rem] leading-none">{b.name}</div>
              <div className="num mt-1 text-[0.72rem] text-muted">{b.from}–{b.to}</div>
              <div className="mt-1 hidden text-[0.78rem] leading-snug text-muted sm:block">{b.what}.</div>
            </div>
          ))}
        </div>
        {/* the trail, flowing into the strip from the left */}
        <div className="relative">
          {bands.map((b) => <div key={b.name} className="absolute inset-x-0 border-t border-rule" style={{ top: pct(b.top) }} />)}
          {trail && (
            <svg viewBox={`0 0 100 ${STRIP_H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" role="img" aria-label="Your team's rank after each game">
              <polyline points={trail} fill="none" stroke="var(--accent)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
            </svg>
          )}
          {team && team.best < (own ?? 0) && (
            <div className="label absolute right-0 -translate-y-1/2 whitespace-nowrap text-[0.68rem] text-muted" style={{ top: pct(y(team.best)) }}>best · {team.best} —</div>
          )}
          {team && <div className="label absolute bottom-0 left-0 text-[0.68rem] text-muted">{team.w + team.l} games</div>}
          {!team && <div className="absolute inset-x-0 bottom-1 text-right text-[0.8rem] italic leading-snug text-muted">A new team starts here ↘</div>}
        </div>
        <button type="button" aria-label="The whole ladder. Click to look at the rungs at that height."
          className="relative cursor-pointer border border-ink bg-sheet"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setLook(rankAt((e.clientY - r.top) / r.height));
            setQuery("");
          }}>
          <svg viewBox={`0 0 10 ${STRIP_H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
            {rows.map((r) => r.t && <rect key={r.t.id} x="0" width="10" y={y(r.rank) * STRIP_H - 0.45} height="0.9" fill={r.t.c1} />)}
          </svg>
          {/* the stretch the right-hand view is showing */}
          {hits && hits.slice(0, 200).map((h) => <span key={h.r.t!.id} className="pointer-events-none absolute -right-2.5 h-[3px] w-2 -translate-y-1/2 bg-accent" style={{ top: pct(y(h.r.rank)) }} />)}
          <span className={`pointer-events-none absolute -inset-x-1.5 border-2 border-ink ${hits ? "hidden" : ""}`} style={{ top: pct(y(lo) - 0.004), height: `max(6px, ${pct(y(hi) - y(lo) + 0.008)})` }} />
          {options.map((o) => <span key={o.idx} className="pointer-events-none absolute -left-2 h-px w-2 bg-ink" style={{ top: pct(y(o.rank)) }} />)}
          {own != null && (
            <span className="pointer-events-none absolute -left-1 -right-1 h-[5px] -translate-y-1/2 bg-accent ring-2 ring-paper" style={{ top: pct(y(own)) }} />
          )}
        </button>
      </div>

      {/* ------------------------------------------------ the rungs in view */}
      <div>
        <label className="mb-4 block">
          <span className="sr-only">Search the ladder for a team or a player</span>
          <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setOpen(null); }} placeholder="Find a team or a player: ’96 Bulls, Duke, Jordan…"
            className="block w-full border border-ink bg-sheet px-3 py-2 text-[1rem] placeholder:text-muted" />
        </label>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="display text-[1.4rem] leading-none" aria-live="polite">
            {hits ? `${hits.length} ${hits.length === 1 ? "team" : "teams"} found${hits.length > MAX_HITS ? `, the first ${MAX_HITS} shown` : ""}`
              : look == null ? (team ? "Around your team" : "The top of the ladder") : `Rungs ${lo}–${hi}`}
          </h3>
          {hits ? <button type="button" onClick={() => setQuery("")} className="label text-[0.68rem] text-accent hover:underline">Clear the search</button>
            : look != null
            ? <button type="button" onClick={() => setLook(null)} className="label text-[0.68rem] text-accent hover:underline">{team ? "Back to your team" : "Back to the top"}</button>
            : team && options.length > 0 && <span className="label text-[0.68rem] text-muted">{callsLeft} of {CALLS_PER_DAY} called games left today</span>}
        </div>
        <ol className="mt-3 border-t border-ink">
          {shown.map((r, i) => {
            const call = r.t ? callAt.get(r.rank) : undefined;
            const gap = !hits && i > 0 && r.rank - shown[i - 1].rank > 1;
            return (
              <li key={r.t?.id ?? "you"} className={`border-b border-rule ${gap ? "border-t-2 border-t-ink" : ""} ${r.t ? "" : "bg-sheet"}`}
                style={r.t ? undefined : { boxShadow: "inset 4px 0 0 var(--accent)" }}>
                <div className="grid grid-cols-[2.6rem_minmax(0,1fr)_auto] items-center gap-x-2 py-2 sm:grid-cols-[3rem_minmax(0,1fr)_auto] sm:gap-x-3">
                  <span className={`num pl-1 text-[1.05rem] sm:pl-2 ${r.t ? "" : "font-semibold text-accent"}`}>{r.rank}</span>
                  {r.t ? (
                    <button type="button" aria-expanded={open === r.t.id} onClick={() => setOpen(open === r.t!.id ? null : r.t!.id)} className="group min-w-0 text-left max-sm:block max-sm:w-full">
                      {/* on a phone: the name on one line with its arrow, what it is on the next */}
                      <span className="max-sm:flex max-sm:items-center max-sm:gap-1.5">
                        <span className="min-w-0 group-hover:text-accent"><TeamTag L={base} id={r.t.id} size="sm" link={false} /></span>
                        <span className={`inline-block flex-none text-muted transition-transform sm:hidden ${open === r.t.id ? "rotate-90" : ""}`} aria-hidden="true">›</span>
                      </span>
                      <span className="label text-[0.68rem] text-muted max-sm:mt-1 max-sm:block sm:ml-2">{KIND[r.t.kind] ?? r.t.kind} · {powerText(powerOf(base, r.t))}</span>
                      {with_.get(r.t.id) && <span className="text-[0.85rem] italic text-ink-2 max-sm:block sm:ml-2">with {with_.get(r.t.id)}</span>}
                      <span className={`ml-2 inline-block text-muted transition-transform max-sm:hidden ${open === r.t.id ? "rotate-90" : ""}`} aria-hidden="true">›</span>
                    </button>
                  ) : (
                    <span className="display text-[1.05rem] leading-none text-accent">
                      {team!.name} <span className="label text-[0.68rem] max-sm:mt-1 max-sm:block sm:ml-1">your team · {team!.w}–{team!.l}{team!.streak > 1 ? ` · W${team!.streak}` : team!.streak < -1 ? ` · L${-team!.streak}` : ""}</span>
                    </span>
                  )}
                  {call ? (
                    <button type="button" disabled={!canCall} onClick={() => onCall(call.idx)} title={`Play at the ${nickname(base, call.team.id)} now. Win and you take this rung; lose and you fall as far as you reached.`}
                      className={`label mr-1 px-2 py-1.5 text-[0.68rem] sm:px-2.5 ${canCall ? "bg-ink text-paper hover:bg-accent" : "border border-rule text-muted"}`}>
                      {call.label} · up {own! - call.rank}
                    </button>
                  ) : <span />}
                </div>
                {r.t && open === r.t.id && <div className="land mb-3 max-sm:-mx-4">{scout(r.t.id)}</div>}
              </li>
            );
          })}
        </ol>
        {hits && hits.length === 0 && <p className="mt-3 italic text-muted">No team or player on the ladder matches that.</p>}
        <p className="mt-3 text-[0.85rem] leading-snug text-muted">
          {team
            ? <>The strip is every rung, one line per team in its color; the red line is where your team has been. Click the strip to look anywhere on it, and a team to see who they are and your chances. {options.length > 0 && <>A marked team can be called out: the game is played now, on their court. Win and you take their rung; lose and you fall as many rungs as you reached for.</>}</>
            : <>The strip is every rung, one line per team in its color. Click it to look anywhere on the ladder. Click a team to see who they are.</>}
        </p>
      </div>
    </div>
  );
}
