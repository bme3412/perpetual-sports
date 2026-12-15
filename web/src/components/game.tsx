"use client";
// A game as something to watch. The main view is the floor (components/floor.tsx): a half court for each
// team, the five on it, and every shot left where it was taken. Every possession plays, the clock slows when
// the game is close and late and stops a beat on its moments (lib/pace.ts, lib/moments.ts), and the viewer
// can pick a side before it starts. The score-margin line runs as a strip above the floor: in a replay it is
// the transport (drag it to seek). It is shown in full once the game is over.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ROUND_GAME, dayAt, findGame, gameSeconds, nickname, statusOf, type Game, type League, type Tournament } from "@/lib/league";
import { at, liveMs, momentAt, msAt, timeline } from "@/lib/pace";
import { OT_SECONDS, REGULATION_SECONDS, type GameEvent } from "@/lib/sim";
import { STORY_LABEL, clockText, lastName, periodOf, periodShort, playLine, stakes, story, timeLeft } from "@/lib/story";
import { usePersistent } from "@/lib/store";
import { seasonLabel } from "@/lib/types";
import { winProb } from "@/lib/winprob";
import { forecast, scheduledOdds } from "@/lib/forecast";
import { BoxScore, Countdown, SimLabel, TeamTag, eraName, tipText } from "@/components/league";
import { CourtFloor } from "@/components/floor";

// ---------------------------------------------------------------- what this browser has watched and picked
const NONE: string[] = [];
const isIds = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
export function useWatched() {
  const [ids, set] = usePersistent("rosterlab.watched.v2", NONE, isIds);
  const mark = (id: string) => {
    if (!ids.includes(id)) set([...ids, id].slice(-400));
  };
  return { ids, watched: (id: string) => ids.includes(id), mark };
}

type Picks = Record<string, string>; // game id -> the team id picked to win
const NO_PICKS: Picks = {};
const isPicks = (v: unknown): v is Picks => !!v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string");
function usePicks() {
  const [picks, set] = usePersistent("rosterlab.picks.v2", NO_PICKS, isPicks);
  const pick = (gameId: string, team: string) => set(Object.fromEntries([...Object.entries(picks).filter(([k]) => k !== gameId), [gameId, team]].slice(-400)));
  return { picks, pick };
}

// ---------------------------------------------------------------- the flow line
/** Step path of the margin (home - away) through the events up to game second `t`. y is up for the home team. */
function flowPath(ev: GameEvent[], t: number, M: number): { line: string; area: string; margin: number } {
  let d = `M0 ${M}`;
  let margin = 0;
  for (const e of ev) {
    if (e.t > t) break;
    margin = e.home - e.away;
    d += `H${e.t}V${M - margin}`;
  }
  d += `H${t}`;
  return { line: d, area: `${d}V${M}Z`, margin };
}

/** Vertical half-range of the chart: grows with the widest margin seen so far, so it never gives away what is coming. */
function rangeFor(ev: GameEvent[], t: number): number {
  let max = 0;
  for (const e of ev) {
    if (e.t > t) break;
    max = Math.max(max, Math.abs(e.home - e.away));
  }
  return Math.max(12, Math.ceil((max + 2) / 6) * 6);
}

/** A mark on the chart's lower edge for a moment of the game; `on` once playback has reached it. */
export interface Tick { t: number; on: boolean; title?: string }

/**
 * The score-margin line. `strip` is the thin version that runs above the floor while a game plays.
 * `seek` makes it a control: click, drag or use the arrow keys to move to a game second (a replay's
 * transport, or a way into the replay once the game is over). `onToggle` is the space bar: pause and play.
 */
export function FlowChart({ L, g, t, span, strip = false, seek, onToggle, ticks }: {
  L: League; g: Game; t: number; span?: [number, number] | null; strip?: boolean; seek?: (t: number) => void; onToggle?: () => void; ticks?: Tick[];
}) {
  const ev = g.result.events;
  const total = gameSeconds(g);
  // the x axis only stretches into overtime once the game gets there
  const extent = t <= REGULATION_SECONDS ? REGULATION_SECONDS : REGULATION_SECONDS + Math.ceil((Math.min(t, total) - REGULATION_SECONDS) / OT_SECONDS) * OT_SECONDS;
  const M = rangeFor(ev, t);
  const { line, area, margin } = useMemo(() => flowPath(ev, Math.min(t, total), M), [ev, t, total, M]);
  const home = L.teamById.get(g.home)!;
  const away = L.teamById.get(g.away)!;
  const periods = 4 + (extent - REGULATION_SECONDS) / OT_SECONDS;
  const bounds = Array.from({ length: periods + 1 }, (_, p) => (p <= 4 ? p * 720 : REGULATION_SECONDS + (p - 4) * OT_SECONDS));
  const pct = (x: number) => `${(x / extent) * 100}%`;
  const clipId = `flow-${g.id}${strip ? "-s" : ""}`;
  const secondAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * extent;
  };
  const control = seek
    ? {
        role: "slider", tabIndex: 0, "aria-label": strip ? "Replay position" : "Replay from a point in the game", "aria-valuemin": 0, "aria-valuemax": Math.round(extent),
        "aria-valuenow": Math.round(Math.min(t, extent)), "aria-valuetext": clockText(t, total),
        onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          seek(secondAt(e));
        },
        onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
          if (strip && e.buttons === 1 && e.currentTarget.hasPointerCapture(e.pointerId)) seek(secondAt(e));
        },
        onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
          const step = e.shiftKey ? 120 : 30;
          if (e.key === "ArrowRight") seek(Math.min(extent, t + step));
          else if (e.key === "ArrowLeft") seek(Math.max(0, (t >= total ? total : t) - step));
          else if (e.key === "Home") seek(0);
          else if (e.key === "End" && strip) seek(extent);
          else if (e.key === " " && onToggle) onToggle();
          else return;
          e.preventDefault();
        },
      }
    : {};
  return (
    <div>
      <div {...control} className={`relative border border-ink bg-sheet ${strip ? "h-16" : "h-52 md:h-64"} ${seek ? "cursor-pointer touch-none select-none" : ""}`}>
        <svg viewBox={`0 0 ${extent} ${2 * M}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" role="img"
          aria-label={`Score margin through the game. ${margin === 0 ? "Tied" : `${nickname(L, margin > 0 ? g.home : g.away)} by ${Math.abs(margin)}`}.`}>
          <defs>
            <clipPath id={`${clipId}-up`}><rect x="0" y="0" width={extent} height={M} /></clipPath>
            <clipPath id={`${clipId}-dn`}><rect x="0" y={M} width={extent} height={M} /></clipPath>
          </defs>
          {span && <rect x={span[0]} y="0" width={Math.max(0, Math.min(span[1], extent) - span[0])} height={2 * M} fill="var(--accent)" opacity="0.09" />}
          {bounds.slice(1, -1).map((b) => <line key={b} x1={b} x2={b} y1="0" y2={2 * M} stroke="var(--rule)" vectorEffect="non-scaling-stroke" />)}
          {!strip && [M / 2, (3 * M) / 2].map((y) => <line key={y} x1="0" x2={extent} y1={y} y2={y} stroke="var(--rule)" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />)}
          <path d={area} fill={home.c1} opacity="0.3" clipPath={`url(#${clipId}-up)`} />
          <path d={area} fill={away.c1} opacity="0.3" clipPath={`url(#${clipId}-dn)`} />
          <line x1="0" x2={extent} y1={M} y2={M} stroke="var(--ink)" vectorEffect="non-scaling-stroke" />
          <path d={line} fill="none" stroke="var(--ink)" strokeWidth={strip ? 1.5 : 2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {/* labels live in HTML so they keep their size while the chart stretches */}
        {!strip && (
          <>
            <div className="label pointer-events-none absolute left-2 top-1.5 text-[0.68rem] text-ink-2">{nickname(L, g.home)} lead</div>
            <div className="label pointer-events-none absolute bottom-1.5 left-2 text-[0.68rem] text-ink-2">{nickname(L, g.away)} lead</div>
            <div className="num pointer-events-none absolute right-1.5 top-1 text-[0.68rem] text-muted">+{M}</div>
            <div className="num pointer-events-none absolute bottom-1 right-1.5 text-[0.68rem] text-muted">+{M}</div>
          </>
        )}
        {span && !strip && (
          <div className="label pointer-events-none absolute top-1.5 -translate-x-1/2 whitespace-nowrap bg-sheet/80 px-1 text-[0.68rem] text-accent" style={{ left: pct(Math.min(extent, (span[0] + Math.min(span[1], extent)) / 2)) }}>
            Turning point
          </div>
        )}
        {ticks?.filter((k) => k.t <= extent).map((k, i) => (
          <div key={i} title={k.title} className={`absolute bottom-0 w-[3px] -translate-x-1/2 ${k.on ? "h-2.5 bg-accent" : "h-1.5 bg-muted/60"} ${k.title ? "" : "pointer-events-none"}`} style={{ left: pct(k.t) }} />
        ))}
        {t < total && t > 0 && (
          <div className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent" style={{ left: pct(t), top: `${((M - margin) / (2 * M)) * 100}%` }} aria-hidden="true" />
        )}
      </div>
      <div className="relative mt-1 h-4">
        {bounds.slice(0, -1).map((b, p) => (
          <span key={b} className="label absolute -translate-x-1/2 text-[0.68rem] text-muted" style={{ left: pct((b + bounds[p + 1]) / 2) }}>{periodShort(p)}</span>
        ))}
      </div>
    </div>
  );
}

/** A finished game's whole flow line, small: the bracket's thumbnail. */
export function FlowThumb({ L, g, className = "" }: { L: League; g: Game; className?: string }) {
  const total = gameSeconds(g);
  const M = useMemo(() => rangeFor(g.result.events, total), [g, total]);
  const { line, area } = useMemo(() => flowPath(g.result.events, total, M), [g, total, M]);
  const id = `thumb-${g.id}`;
  return (
    <svg viewBox={`0 0 ${total} ${2 * M}`} preserveAspectRatio="none" className={className} aria-hidden="true">
      <defs>
        <clipPath id={`${id}-up`}><rect x="0" y="0" width={total} height={M} /></clipPath>
        <clipPath id={`${id}-dn`}><rect x="0" y={M} width={total} height={M} /></clipPath>
      </defs>
      <path d={area} fill={L.teamById.get(g.home)!.c1} opacity="0.35" clipPath={`url(#${id}-up)`} />
      <path d={area} fill={L.teamById.get(g.away)!.c1} opacity="0.35" clipPath={`url(#${id}-dn)`} />
      <line x1="0" x2={total} y1={M} y2={M} stroke="var(--rule)" vectorEffect="non-scaling-stroke" />
      <path d={line} fill="none" stroke="var(--ink)" strokeWidth="1.25" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// ---------------------------------------------------------------- the stage
function Scoreboard({ L, g, home, away, center, picked, ladder = false }: {
  L: League; g: Game; home: number | null; away: number | null; center: React.ReactNode; picked?: string | null; ladder?: boolean;
}) {
  const tag = (id: string, seed: number) => {
    const t = L.teamById.get(id)!;
    if (ladder) return t.guest ? "Your team" : `Rating ${t.rating.toFixed(1)}`;
    return t.guest ? t.name : seed ? `Seed ${seed}` : "Reigning champions";
  };
  const side = (id: string, seed: number, score: number | null, right: boolean) => (
    <div className={`flex min-w-0 flex-1 items-center gap-3 ${right ? "flex-row-reverse text-right" : ""}`}>
      <div className="min-w-0">
        <TeamTag L={L} id={id} size="lg" />
        <div className="label mt-1 text-[0.68rem] text-muted">
          {tag(id, seed)}{right ? " · home" : ""}
          {picked === id && <span className="ml-1.5 bg-accent px-1 py-px text-paper">Your pick</span>}
        </div>
      </div>
      <div className="num text-[2rem] leading-none md:text-[2.8rem]">{score ?? "–"}</div>
    </div>
  );
  return (
    <div className="flex items-center justify-between gap-3">
      {side(g.away, g.awaySeed, away, false)}
      <div className="shrink-0 px-1 text-center">{center}</div>
      {side(g.home, g.homeSeed, home, true)}
    </div>
  );
}

/** Before tip-off: the forecast for this game and for the matchup on neutral terms (lib/forecast.ts). */
function ForecastLine({ L, g }: { L: League; g: Game }) {
  const f = useMemo(() => forecast(L, g.home, g.away), [L, g.home, g.away]);
  const pc = (p: number) => `${Math.round(p * 100)}%`;
  // everything is stated for the side favoured on neutral terms
  const homeFav = f.neutral.p >= 0.5;
  const fav = homeFav ? g.home : g.away;
  const of = (p: number) => (homeFav ? p : 1 - p);
  const crossEra = f.byRules.length > 1;
  return (
    <div className="mt-4 border-l-2 border-ink pl-3 text-[0.95rem] leading-snug">
      <span className="label mr-2 text-[0.68rem] text-muted">Forecast</span>
      <span className="font-semibold">{nickname(L, fav)} {pc(of(f.scheduled.p))}</span> in this game, on the {nickname(L, g.home)}&apos; court{crossEra ? " and under their era\u2019s rules" : ""}.
      {" "}On neutral terms {pc(of(f.neutral.p))}
      {crossEra && <> ({f.byRules.map((r) => `${pc(of(r.p))} under ${eraName(r.era).toLowerCase()} rules`).join(", ")})</>}
      ; {pc(homeFav ? f.series : 1 - f.series)} over a best-of-seven.
      <span className="mt-1 block text-[0.8rem] italic text-muted">
        The same pairing simulated {crossEra ? "1,600" : "800"} times. {crossEra
          ? "Within one era the model\u2019s standings track the real ones; across eras there is no record to check, so this is an estimate."
          : "Replaying real seasons, the model\u2019s standings track the real ones closely but not exactly."}{" "}
        <Link href="/methodology#forecast" className="underline decoration-dotted underline-offset-2 hover:text-accent">How</Link>
      </span>
    </div>
  );
}

/** The chance each side wins from here (lib/winprob.ts), as a bar split between them. */
function WinBar({ L, g, t, total, home, away }: { L: League; g: Game; t: number; total: number; home: number; away: number }) {
  const H = L.teamById.get(g.home)!, A = L.teamById.get(g.away)!;
  // overtime is only known once it starts: until then the clock runs to the end of regulation
  const end = t < REGULATION_SECONDS ? REGULATION_SECONDS : REGULATION_SECONDS + Math.ceil((t - REGULATION_SECONDS + 0.001) / OT_SECONDS) * OT_SECONDS;
  const left = Math.min(end, total) - t;
  const pre = scheduledOdds(L, g.home, g.away); // cached per pairing
  const p = left <= 0 && home === away ? 0.5 : winProb(home - away, left, pre.margin, pre.sd);
  const pct = Math.round(p * 100);
  const lead = pct === 50 ? null : pct > 50 ? g.home : g.away;
  return (
    <div className="mt-2" title="From the score, the time left and the forecast for this game: the same pairing simulated 400 times beforehand.">
      <div className="flex items-center gap-2.5">
        <span className={`num w-10 text-[0.85rem] ${lead === g.away ? "font-semibold" : "text-muted"}`}>{100 - pct}%</span>
        <div className="relative flex h-2 flex-1 gap-px bg-paper" role="img" aria-label={`Win probability: ${nickname(L, g.away)} ${100 - pct}%, ${nickname(L, g.home)} ${pct}%`}>
          <div className="h-full transition-[width] duration-500 ease-out" style={{ width: `${100 - pct}%`, background: A.c1 }} />
          <div className="h-full flex-1" style={{ background: H.c1, opacity: 0.55 }} />
          <div className="absolute inset-y-[-3px] left-1/2 w-px bg-ink" aria-hidden="true" />
        </div>
        <span className={`num w-10 text-right text-[0.85rem] ${lead === g.home ? "font-semibold" : "text-muted"}`}>{pct}%</span>
      </div>
      <div className="label mt-0.5 text-center text-[0.68rem] text-muted">{lead ? `${nickname(L, lead)} to win` : "Even"} · estimate</div>
    </div>
  );
}

/** The two starting fives, with a button under each to pick that side. */
function Matchup({ L, g, picked, onPick, verb }: { L: League; g: Game; picked?: string | null; onPick?: (team: string) => void; verb?: string }) {
  const five = (id: string, right: boolean) => (
    <div className="min-w-0 flex-1">
      <ol className={`space-y-1 ${right ? "text-right" : ""}`}>
        {L.rosters.get(id)!.slice(0, 5).map((s) => (
          <li key={s.id} className="border-b border-rule pb-1 text-[1rem] leading-tight">
            {s.player.name} <span className="num whitespace-nowrap text-[0.68rem] text-muted">{seasonLabel(s.season)}</span>
          </li>
        ))}
      </ol>
      {onPick && (
        <button type="button" onClick={() => onPick(id)} aria-pressed={picked === id}
          className={`label mt-3 w-full px-3 py-2.5 text-[0.78rem] ${picked === id ? "bg-accent text-paper" : "border border-ink hover:bg-wood"}`}>
          {picked === id ? `Your pick: ${nickname(L, id)}` : `${verb ?? "Pick"} the ${nickname(L, id)}`}
        </button>
      )}
    </div>
  );
  return <div className="flex gap-6">{five(g.away, false)}{five(g.home, true)}</div>;
}

function Feed({ L, g, t, hold }: { L: League; g: Game; t: number; hold: number | null }) {
  const plays = g.result.plays;
  let n = 0;
  while (n < plays.length && plays[n].t <= t) n++;
  const rows = [];
  for (let i = n - 1; i >= Math.max(0, n - 3); i--) {
    const prev = i > 0 ? plays[i - 1].home - plays[i - 1].away : 0;
    rows.push({ e: plays[i], i, ...playLine(L, g, plays[i], prev) });
  }
  const up = hold != null ? plays[hold] : null;
  return (
    <ol className="min-h-[5.4rem] space-y-1">
      {up && (
        <li className="flex items-baseline gap-3 text-[1.15rem]">
          <span className="num w-[4.6rem] shrink-0 text-[0.7rem] text-muted">{periodShort(periodOf(up.t - 0.001))} {timeLeft(up.t)}</span>
          <span className="font-semibold text-accent">{lastName(L.U.stintById.get(up.by)?.player.name ?? "")} {up.kind === "three" || up.kind === "miss3" ? "for three…" : "puts it up…"}</span>
        </li>
      )}
      {rows.length === 0 && !up && <li className="italic text-muted">Tip-off.</li>}
      {rows.map((r, k) => (
        <li key={r.i} className={`flex items-baseline gap-3 ${k === 0 && !up ? "text-[1.1rem]" : "text-[0.9rem] text-muted"}`}>
          <span className="num w-[4.6rem] shrink-0 text-[0.7rem] text-muted">{periodShort(periodOf(r.e.t - 0.001))} {timeLeft(r.e.t)}</span>
          <span>
            {r.text} <span className={r.key ? "font-semibold text-accent" : ""}>{r.state}</span>
            {r.key === "lead" && <span className="label ml-2 text-[0.68rem] text-accent">Lead change</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** How this browser's picks have gone: games picked, watched and final. */
function useTally(L: League, now: number, picks: Picks, watchedIds: string[]) {
  const current = dayAt(L.def, now);
  return useMemo(() => {
    let right = 0, graded = 0;
    for (const [id, team] of Object.entries(picks)) {
      if (!watchedIds.includes(id)) continue;
      const found = findGame(L, id, current);
      if (!found) continue;
      graded++;
      if (found.g.winner === team) right++;
    }
    return { right, graded };
  }, [L, current, picks, watchedIds]);
}

/**
 * One game, in whatever state the clock puts it:
 *   before tip-off  a countdown, the two starting fives, and a pick
 *   live            the floor playing in real time, the same for everyone
 *   final           sealed until you pick a side and watch, or ask for the result; then the story
 * `full` adds the written account and box score and is used on the game's own page.
 * `onOpen` fires when the viewer starts the replay or asks for the result.
 * `exhibition` is a game outside the tournament (lib/league exhibition()): it is not on the clock, starts
 * playing at once, has no pick, and reports back through `onFinish` when the viewer has seen the result.
 * `own` is a game of the viewer's own team on the Ladder (lib/ladder.ts): on the clock like a cup game, but
 * with no pick and nothing sealed, since its result has already moved the team. `autoplay` plays it through
 * once first (a game just called); `onDone` fires when that playback ends or is skipped.
 */
export function GameStage({ L, T, g, now, full = false, onOpen, exhibition, own }: {
  L: League; T?: Tournament; g: Game; now: number; full?: boolean; onOpen?: () => void;
  exhibition?: { onFinish: (g: Game) => void; again: () => void };
  own?: { label: string; href: string; autoplay?: boolean; onDone?: () => void };
}) {
  const status = exhibition ? "final" : statusOf(g, now);
  const total = gameSeconds(g);
  const tl = useMemo(() => timeline(L, g), [L, g]);
  const store = useWatched();
  const { picks, pick } = usePicks();
  const tally = useTally(L, now, picks, store.ids);
  const [seen, setSeen] = useState(false); // exhibitions are not remembered between visits
  const [replay, setReplay] = useState<number | null>(exhibition || own?.autoplay ? 0 : null); // ms into the replay
  // the replay's transport: where it is, how fast it runs, and whether it is paused
  const posRef = useRef(0);
  const [rate, setRate] = useState<1 | 2>(1);
  const [paused, setPaused] = useState(false);
  const watched = (id: string) => (exhibition ? seen : store.watched(id));
  const mark = (id: string) => {
    if (own) return own.onDone?.();
    if (!exhibition) return store.mark(id);
    setSeen(true);
    exhibition.onFinish(g);
  };
  const markRef = useRef(mark);
  useEffect(() => {
    markRef.current = mark;
  });
  /** Start the replay, or move it, to `ms` into the playback. */
  const playFrom = (ms: number) => {
    posRef.current = Math.max(0, Math.min(tl.total, ms));
    setReplay(posRef.current);
  };

  // a game seen live counts as watched
  useEffect(() => {
    if (status === "live") markRef.current(g.id);
  }, [status, g.id]);

  const playing = replay != null;
  useEffect(() => {
    if (!playing || paused) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const t = performance.now();
      posRef.current += (t - last) * rate;
      last = t;
      if (posRef.current >= tl.total) {
        clearInterval(timer);
        markRef.current(g.id);
        setReplay(null);
      } else setReplay(posRef.current);
    }, 50);
    return () => clearInterval(timer);
  }, [playing, paused, rate, tl, g.id]);

  // the league clock ticks once a second; a live game is drawn in between from the last tick
  const live = status === "live";
  const base = useRef({ now, perf: 0 });
  const [fine, setFine] = useState(now);
  useEffect(() => {
    base.current = { now, perf: performance.now() };
  }, [now]);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setFine(base.current.now + (performance.now() - base.current.perf)), 150);
    return () => clearInterval(timer);
  }, [live]);

  const round = exhibition ? "Exhibition" : own?.label ?? ROUND_GAME[g.round];
  const page = own?.href ?? `/league?g=${g.id}`;
  const eraNote = <>Played under {eraName(g.era).toLowerCase()} rules, the home team&apos;s era.</>;
  const picked = exhibition || own ? null : picks[g.id] ?? null;

  if (status === "upcoming") {
    return (
      <div>
        <Scoreboard L={L} g={g} home={null} away={null} picked={picked} ladder={!!own} center={
          <>
            <div className="label text-[0.68rem] text-muted">Tips off in</div>
            <div className="display text-[1.7rem]"><Countdown to={g.tip} now={now} /></div>
            <div className="label text-[0.68rem] text-muted">{tipText(g.tip)}</div>
          </>
        } />
        <div className="mt-5"><Matchup L={L} g={g} picked={picked} onPick={own ? undefined : (team) => pick(g.id, team)} /></div>
        <ForecastLine L={L} g={g} />
        <p className="mt-3 text-[0.88rem] italic text-muted">
          {round}. {eraNote} {own ? "It plays here live" : "Pick a side before it tips off; it then plays here live"}, for about {Math.round((g.end - g.tip) / 60_000)} minutes.
        </p>
      </div>
    );
  }

  const sealed = !own && !live && !playing && !watched(g.id);
  const playbackMs = live ? liveMs(tl, g, Math.max(now, fine)) : playing ? replay : tl.total;
  const pos = live || playing ? at(tl, playbackMs) : { t: total, hold: null };
  const t = pos.t;
  const done = !live && !playing && !sealed;
  let home = 0, away = 0;
  for (const e of g.result.events) {
    if (e.t > t) break;
    home = e.home;
    away = e.away;
  }
  const st = done ? story(L, g) : null;
  const start = (team?: string) => {
    if (team) pick(g.id, team);
    onOpen?.();
    setPaused(false);
    playFrom(0);
  };
  const ticks = tl.moments.map((m) => ({ t: m.t, on: m.ms <= playbackMs, title: done ? `${m.title}. ${m.sub}` : undefined }));

  return (
    <div>
      <Scoreboard L={L} g={g} home={sealed ? null : home} away={sealed ? null : away} picked={picked} ladder={!!own} center={
        live ? (
          <>
            <div className="label inline-flex items-center gap-1.5 text-[0.68rem] text-accent"><span className="inline-block h-2 w-2 animate-pulse rounded-full bg-accent" aria-hidden="true" />Live</div>
            <div className="num text-[1.05rem]">{clockText(t, total)}</div>
          </>
        ) : playing ? (
          <>
            <div className="label text-[0.68rem] text-muted">{paused ? "Paused" : exhibition ? "Exhibition" : "Replay"}{rate === 2 && !paused ? " · 2×" : ""}</div>
            <div className="num text-[1.05rem]">{clockText(t, total)}</div>
          </>
        ) : (
          <>
            <div className="label text-[0.68rem] text-muted">Final{!sealed && g.result.overtimes ? ` · ${g.result.overtimes > 1 ? `${g.result.overtimes}OT` : "OT"}` : ""}</div>
            <div className="label text-[0.68rem] text-muted">{round}</div>
          </>
        )
      } />

      {sealed && (
        <div className="mt-5 border border-ink bg-sheet p-4 md:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="display text-[1.5rem]">Who wins?</p>
            <p className="label text-[0.68rem] text-muted">
              {tally.graded > 0 ? `Your calls so far: ${tally.right} of ${tally.graded}` : "Pick a side and the game plays"}
            </p>
          </div>
          <div className="mt-4"><Matchup L={L} g={g} picked={picked} onPick={(team) => start(team)} /></div>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-rule pt-3">
            <button type="button" onClick={() => start()} className="label text-[0.68rem] text-ink underline decoration-accent underline-offset-4 hover:text-accent">Watch without picking</button>
            <button type="button" onClick={() => { onOpen?.(); mark(g.id); }} className="label text-[0.68rem] text-muted underline decoration-dotted underline-offset-4 hover:text-ink">Just show the result</button>
            <span className="text-[0.82rem] italic text-muted">{eraNote}</span>
          </div>
        </div>
      )}

      {(live || playing) && (
        <>
          <WinBar L={L} g={g} t={t} total={total} home={home} away={away} />
          <div className="mt-3">
            <FlowChart L={L} g={g} t={t} strip ticks={ticks}
              seek={playing ? (sec) => playFrom(msAt(tl, sec)) : undefined} onToggle={playing ? () => setPaused((v) => !v) : undefined} />
          </div>
          <div className="mt-2">
            <CourtFloor L={L} g={g} t={t} hold={pos.hold} moment={momentAt(tl, playbackMs)}
              clock={{ tl, ms: playbackMs, speed: live ? (g.end - g.tip) / tl.total : 1 / rate, paused: playing && paused }} />
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto] md:items-start">
            <Feed L={L} g={g} t={t} hold={pos.hold} />
            <div className="flex flex-wrap gap-2 md:flex-col md:items-end">
              {playing && (
                <div className="flex gap-2">
                  <button type="button" onClick={() => setPaused((v) => !v)} aria-pressed={paused} className="label w-[5.2rem] border border-ink px-3 py-2 text-[0.72rem] hover:bg-wood">{paused ? "▶ Play" : "❚❚ Pause"}</button>
                  <button type="button" onClick={() => setRate(rate === 1 ? 2 : 1)} aria-label={`Playback speed: ${rate}×. Change to ${rate === 1 ? 2 : 1}×`} className={`label num border border-ink px-3 py-2 text-[0.72rem] ${rate === 2 ? "bg-ink text-paper" : "hover:bg-wood"}`}>{rate}×</button>
                  <button type="button" onClick={() => { setPaused(false); mark(g.id); setReplay(null); }} className="label border border-ink px-3 py-2 text-[0.72rem] hover:bg-wood">Skip to the final</button>
                </div>
              )}
              {playing && <p className="text-[0.75rem] italic text-muted">Drag the line above to move through the game.</p>}
              {!full && <Link href={page} className="label border border-ink px-3 py-2 text-[0.72rem] hover:bg-wood">Open the game →</Link>}
            </div>
          </div>
        </>
      )}

      {st && (
        <>
          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className={full ? "lg:col-span-5" : "lg:col-span-12"}>
              {picked && (
                <p className={`label mb-2 text-[0.7rem] ${picked === g.winner ? "text-ok" : "text-bad"}`}>
                  {picked === g.winner ? "You called it" : `Your pick lost: you had the ${nickname(L, picked)}`}
                  {tally.graded > 0 && <span className="text-muted"> · your calls: {tally.right} of {tally.graded}</span>}
                </p>
              )}
              <div className="border-l-4 border-accent bg-sheet px-4 py-3">
                <div className="kicker">{STORY_LABEL[st.kind]}</div>
                <p className="display mt-1.5 text-[1.5rem] leading-[1.08] md:text-[1.8rem]">{st.headline}.</p>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                {exhibition && <button type="button" onClick={exhibition.again} className="label bg-ink px-3 py-2 text-[0.72rem] text-paper hover:bg-accent">Play again · a new game</button>}
                <button type="button" onClick={() => { setPaused(false); playFrom(0); }} className="label border border-ink px-3 py-2 text-[0.72rem] hover:bg-wood">▶ {exhibition ? "Watch this one again" : "Replay"}</button>
                {!full && <Link href={page} className="label border border-ink px-3 py-2 text-[0.72rem] hover:bg-wood">Story &amp; box score →</Link>}
              </div>
            </div>
            {full && (
              <div className="lg:col-span-7">
                <p className="text-[1.12rem] leading-relaxed text-ink">{st.sentences.join(" ")}</p>
                {T && <p className="mt-3 text-[1.05rem] leading-relaxed text-ink-2">{stakes(L, T, g, now)}</p>}
              </div>
            )}
          </div>
          <div className="mt-5"><FlowChart L={L} g={g} t={total} span={st.span} ticks={ticks} seek={(sec) => { setPaused(false); playFrom(msAt(tl, sec)); }} /></div>
          <p className="mt-1 text-[0.78rem] italic text-muted">Click anywhere on the line to replay the game from that point. The marks along the bottom are its moments.</p>
          {full && <div className="mt-4"><CourtFloor L={L} g={g} t={total} hold={null} settled /></div>}
        </>
      )}

      {full && done && (
        <details className="group mt-8 border-t border-ink pt-3">
          <summary className="label cursor-pointer list-none text-[0.75rem] hover:text-accent">Box score <span className="inline-block transition-transform group-open:rotate-90">›</span></summary>
          <div className="mt-4"><BoxScore L={L} g={g} /></div>
        </details>
      )}
      {!sealed && (
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-[0.85rem] italic text-muted">
          <span>{eraNote}</span>
          <SimLabel />
        </div>
      )}
    </div>
  );
}
