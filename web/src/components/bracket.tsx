"use client";
// The bracket and the small game cards around it. A cup is 128 slots, so the bracket is shown one 32-team
// region at a time, plus a Final Four view. A region follows the action: the round being played with the
// one before and the one after, at full width; rounds already over fold into a strip of margin lines.
// Everything here shows only what the clock has revealed.
import Link from "next/link";
import { memo, useEffect, useRef, useState } from "react";
import {
  ROUNDS, ROUND_GAME, ROUND_NAMES, championAt, cupNumber, entrants, floor, matchesIn, nickname, regionOf, statusOf,
  type Game, type League, type Status, type Tournament,
} from "@/lib/league";
import { liveSecond } from "@/lib/pace";
import { STORY_LABEL, story } from "@/lib/story";
import { FlowThumb } from "@/components/game";
import { TeamTag, tipText } from "@/components/league";
import { reducedMotion } from "@/components/ui";

export { reducedMotion };

/** One bracket cell. Memoized on what it shows, so the once-a-second clock tick does not redraw the bracket. */
const Cell = memo(function Cell({ L, T, round, match, top, bottom, status, liveHome, liveAway }: {
  L: League; T: Tournament; round: number; match: number; top: string | null; bottom: string | null; status: Status | "bye" | "pending";
  liveHome: number; liveAway: number;
}) {
  const g = T.rounds[round][match];
  const final = status === "final" && g;
  const row = (id: string | null) => {
    const score = !g || !id ? null : final ? (id === g.home ? g.homeScore : g.awayScore) : status === "live" ? (id === g.home ? liveHome : liveAway) : null;
    return (
      <div data-row={id ? `${round}-${match}-${id}` : undefined} className={`flex h-[1.6rem] items-center justify-between gap-2 px-2 ${final && g.winner !== id ? "text-muted" : ""}`}>
        {id ? (
          <span className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap">
            <span className="num w-5 shrink-0 text-right text-[0.68rem] opacity-60">{T.seedOf.get(id)}</span>
            <TeamTag L={L} id={id} size="sm" link={false} />
          </span>
        ) : <span className="pl-[1.6rem] text-[0.85rem] italic text-muted">To be decided</span>}
        {score != null && <span className={`num text-[0.9rem] ${final && g.winner === id ? "font-semibold" : ""}`}>{score}</span>}
      </div>
    );
  };
  if (status === "bye") {
    if (!top && !bottom) return <div className="h-[3.3rem]" aria-hidden="true" />;
    return (
      <div className="border border-dashed border-[#cbbfa6]">
        {row(top ?? bottom)}
        <div className="label flex h-[1.6rem] items-center px-2 pl-[2.1rem] text-[0.68rem] text-muted">Bye</div>
      </div>
    );
  }
  const mine = T.wildcard && (top === T.wildcard.id || bottom === T.wildcard.id);
  const body = (
    <div className={`flex border bg-sheet ${status === "live" ? "border-accent" : mine ? "border-accent-2" : "border-ink"} ${g && status !== "pending" ? "group-hover:bg-wood/60" : ""}`}>
      <div className="min-w-0 flex-1 divide-y divide-rule">{row(top)}{row(bottom)}</div>
      <div className="flex w-[4.2rem] shrink-0 items-center justify-center border-l border-rule">
        {final ? <FlowThumb L={L} g={g} className="h-full w-full" />
          : status === "live" ? <span className="label inline-flex items-center gap-1 text-[0.68rem] text-accent"><span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-accent" aria-hidden="true" />Live</span>
          : g ? <span className="label px-1 text-center text-[0.68rem] leading-tight text-muted">{tipText(g.tip)}</span>
          : null}
      </div>
    </div>
  );
  if (!g || status === "pending") return body;
  const label = final ? `${nickname(L, g.away)} at ${nickname(L, g.home)}: ${STORY_LABEL[story(L, g).kind].toLowerCase()}. Replay.` : `${nickname(L, g.away)} at ${nickname(L, g.home)}`;
  return <Link href={`/league?g=${g.id}`} className="group block" aria-label={label} title={final ? `${story(L, g).headline}.` : undefined}>{body}</Link>;
});

const FINAL_FOUR = 4;
/** rounds played inside a 32-team region */
const REGION_ROUNDS = 5;

export function Bracket({ L, T, now }: { L: League; T: Tournament; now: number }) {
  const champ = championAt(T, now);
  const { live, next } = floor(T, now);
  const focus = live ?? next;
  // follow the floor until the viewer picks a tab
  const auto = focus ? regionOf(focus.round, focus.match) : FINAL_FOUR;
  const [tab, setTab] = useState<number | null>(null);
  const [whole, setWhole] = useState(false);
  const region = tab ?? auto;
  const box = useRef<HTMLDivElement>(null);
  // on a phone the rounds are side by side, one to a screen, and slid between: open on the round being played
  const rail = useRef<HTMLDivElement>(null);

  // When a game goes final while this is on screen, its winner slides from its cell into the next round.
  const finals = T.games.reduce((n, g) => n + (g.end <= now ? 1 : 0), 0);
  const seen = useRef<{ day: number; finals: number } | null>(null);
  useEffect(() => {
    const prev = seen.current;
    seen.current = { day: T.day, finals };
    if (!prev || prev.day !== T.day || finals !== prev.finals + 1 || reducedMotion()) return; // only a single fresh result
    const g = T.games[finals - 1];
    if (g.round >= ROUNDS - 1) return;
    const from = box.current?.querySelector<HTMLElement>(`[data-row="${g.round}-${g.match}-${g.winner}"]`);
    const to = box.current?.querySelector<HTMLElement>(`[data-row="${g.round + 1}-${g.match >> 1}-${g.winner}"]`);
    if (!from || !to) return; // the next round is on another tab
    const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
    to.animate(
      [
        { transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)`, background: "var(--wood)" },
        { transform: `translate(${(a.left - b.left) * 0.15}px, ${(a.top - b.top) * 0.15}px)`, background: "var(--wood)", offset: 0.75 },
        { transform: "none", background: "transparent" },
      ],
      { duration: 1400, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" },
    );
  }, [T, finals]);

  const cell = (r: number, m: number) => {
    const g = T.rounds[r][m];
    const [top, bottom] = entrants(T, r, m, now);
    const status: Status | "bye" | "pending" = !g ? "bye" : top && bottom ? statusOf(g, now) : "pending";
    let liveHome = 0, liveAway = 0;
    if (g && status === "live") {
      const t = liveSecond(L, g, now); // the paced clock, so the bracket agrees with the game view
      for (const e of g.result.events) {
        if (e.t > t) break;
        liveHome = e.home;
        liveAway = e.away;
      }
    }
    return <Cell key={`${r}-${m}`} L={L} T={T} round={r} match={m} top={top} bottom={bottom} status={status} liveHome={liveHome} liveAway={liveAway} />;
  };
  // a region is named for its top seed
  const regionName = (k: number) => {
    const [a] = entrants(T, 0, k * 16, now);
    return a ? nickname(L, a) : `Region ${k + 1}`;
  };
  const tabs = [0, 1, 2, 3, FINAL_FOUR];
  // the round a region is playing: its first round with a game not yet final
  const roundOf = (k: number) => {
    for (let r = 0; r < REGION_ROUNDS; r++) {
      const per = matchesIn(r) / 4;
      for (let i = 0; i < per; i++) {
        const g = T.rounds[r][k * per + i];
        if (g && g.end > now) return r;
      }
    }
    return REGION_ROUNDS - 1;
  };
  const cur = region === FINAL_FOUR ? 0 : roundOf(region);
  const lo = whole ? 0 : Math.max(0, Math.min(REGION_ROUNDS - 3, cur - 1));
  const shown = Array.from({ length: whole ? REGION_ROUNDS : 3 }, (_, i) => lo + i);
  const folded = Array.from({ length: lo }, (_, r) => r);
  useEffect(() => {
    const el = rail.current;
    const at = el?.querySelector<HTMLElement>("[data-cur]");
    if (el && at && el.scrollWidth > el.clientWidth) el.scrollLeft = at.offsetLeft - el.offsetLeft;
  }, [region, cur, whole, T.day]);
  const regionGames = (r: number) => {
    const per = matchesIn(r) / 4;
    return T.rounds[r].slice(region * per, region * per + per).filter((g): g is Game => !!g);
  };

  return (
    <div ref={box}>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 border-b border-ink" role="tablist" aria-label="Bracket regions">
        {tabs.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={region === k} onClick={() => setTab(k)}
            className={`label px-2.5 py-2 text-[0.7rem] sm:px-3 ${region === k ? "bg-ink text-paper" : "text-muted hover:text-ink"}`}>
            {k === FINAL_FOUR ? "Final Four" : <>{regionName(k)}<span className="max-sm:hidden"> region</span></>}
            {auto === k && focus && <span className={`ml-1.5 inline-block h-1.5 w-1.5 rounded-full ${live ? "animate-pulse bg-accent" : "bg-muted"}`} aria-label={live ? "live game here" : "next game here"} />}
          </button>
        ))}
      </div>
      <div className="mt-4 overflow-x-auto">
        {region === FINAL_FOUR ? (
          <div className="grid gap-x-3 max-sm:snap-x max-sm:snap-mandatory max-sm:auto-cols-[86%] max-sm:grid-flow-col max-sm:overflow-x-auto sm:min-w-[44rem] sm:grid-cols-3 sm:gap-x-5">
            {[ROUNDS - 2, ROUNDS - 1].map((r) => (
              <div key={r} className="flex snap-start flex-col">
                <div className="label mb-2 text-muted">{ROUND_NAMES[r]}</div>
                <div className="flex flex-1 flex-col justify-around gap-6">{Array.from({ length: matchesIn(r) }, (_, m) => cell(r, m))}</div>
              </div>
            ))}
            <div className="flex snap-start flex-col">
              <div className="label mb-2 text-muted">Champion</div>
              <div className="flex flex-1 flex-col justify-around">
                <div className="border-2 border-ink p-4 text-center">
                  <div className="kicker">{T.theme.title} · No. {cupNumber(T.day)}</div>
                  <div className="mt-2">{champ ? <TeamTag L={L} id={champ} size="lg" /> : <span className="italic text-muted">To be decided</span>}</div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <>
            {folded.length > 0 && (
              <div className="mb-5 space-y-2 border-b border-rule pb-4">
                {folded.map((r) => (
                  <div key={r} className="flex items-start gap-x-4 gap-y-1 max-sm:flex-col">
                    <span className="label shrink-0 text-muted sm:w-28 sm:pt-1.5">{ROUND_NAMES[r]}</span>
                    <div className="flex flex-1 flex-wrap gap-1.5">
                      {regionGames(r).map((g) => {
                        const w = g.winner === g.home ? [g.home, g.homeScore, g.away, g.awayScore] as const : [g.away, g.awayScore, g.home, g.homeScore] as const;
                        const text = `${nickname(L, w[0])} ${w[1]}, ${nickname(L, w[2])} ${w[3]}`;
                        return (
                          <Link key={g.id} href={`/league?g=${g.id}`} title={text} aria-label={`${ROUND_GAME[r]}: ${text}. Replay.`} className="block h-7 w-[4.5rem] border border-rule bg-sheet hover:border-ink">
                            <FlowThumb L={L} g={g} className="h-full w-full" />
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {/* on a phone: one round to a screen, the next one showing at the edge, slid sideways */}
            <div ref={rail} className={`grid gap-x-3 max-sm:snap-x max-sm:snap-mandatory max-sm:auto-cols-[86%] max-sm:grid-flow-col max-sm:overflow-x-auto sm:gap-x-6 ${whole ? "sm:min-w-[88rem] sm:grid-cols-5" : "sm:min-w-[46rem] sm:grid-cols-3"}`}>
              {shown.map((r) => {
                const per = matchesIn(r) / 4;
                return (
                  <div key={r} data-cur={r === cur ? "" : undefined} className="flex snap-start flex-col">
                    <div className={`label mb-2 ${r === cur ? "text-ink" : "text-muted"}`}>
                      {ROUND_NAMES[r]}
                      {r === cur && <span className="ml-2 text-accent">{live && auto === region ? "on the floor" : "up next"}</span>}
                    </div>
                    <div className="flex flex-1 flex-col justify-around gap-2">{Array.from({ length: per }, (_, i) => cell(r, region * per + i))}</div>
                  </div>
                );
              })}
            </div>
            <div className="mt-4 flex flex-wrap items-baseline justify-between gap-3">
              <button type="button" onClick={() => setWhole(!whole)} aria-pressed={whole} className="label text-[0.7rem] text-accent hover:underline">
                {whole ? "Follow the action: three rounds at a time" : "Show the whole region, all five rounds"}
              </button>
              {!whole && lo + 3 < REGION_ROUNDS && (
                <span className="label text-[0.7rem] text-muted">Still to come: {Array.from({ length: REGION_ROUNDS - lo - 3 }, (_, i) => ROUND_NAMES[lo + 3 + i].toLowerCase()).join(", ")}</span>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** A game as a small card: the takeaway and thumbnail once it is final, the tip-off time before. */
export function GameCard({ L, g, now, label }: { L: League; g: Game; now: number; label?: string }) {
  const status = statusOf(g, now);
  const final = status === "final";
  const st = final ? story(L, g) : null;
  const row = (id: string, score: number) => (
    <div className={`flex items-baseline justify-between gap-3 ${final && g.winner !== id ? "text-muted" : ""}`}>
      <TeamTag L={L} id={id} link={false} />
      {final && <span className={`num text-[1.2rem] ${g.winner === id ? "font-semibold" : ""}`}>{score}</span>}
    </div>
  );
  return (
    <Link href={`/league?g=${g.id}`} className="block border border-[#cbbfa6] bg-sheet px-3 py-2.5 hover:border-ink">
      <div className="label mb-1.5 flex justify-between gap-2 text-[0.68rem] text-muted">
        <span>{label ?? ROUND_GAME[g.round]}{final && g.result.overtimes ? " · OT" : ""}</span>
        <span className={status === "live" ? "text-accent" : ""}>{status === "live" ? "Live now" : final ? (st ? STORY_LABEL[st.kind] : "") : tipText(g.tip)}</span>
      </div>
      {row(g.away, g.awayScore)}
      {row(g.home, g.homeScore)}
      {final && st && (
        <>
          <FlowThumb L={L} g={g} className="mt-2 h-9 w-full border border-rule" />
          <p className="mt-2 text-[0.9rem] leading-snug text-ink-2">{st.headline}.</p>
          <span className="label mt-1 inline-block text-[0.68rem] text-accent">Replay →</span>
        </>
      )}
    </Link>
  );
}
