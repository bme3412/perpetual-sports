"use client";
// Home between games (the break is about a quarter of every slot): the court keeps playing. First the game that
// just ended, as a short reel of its moments (lib/pace.ts highlights()), then the next two fives standing at
// their ends with the countdown and a pick. The reel is placed by the clock, so everyone sees the same cut.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { nickname, type Game, type League } from "@/lib/league";
import { highlightAt, highlights, reelMs, timeline, watchScale } from "@/lib/pace";
import { scheduledOdds } from "@/lib/forecast";
import { story } from "@/lib/story";
import { landed } from "@/lib/choreo";
import { CourtFloor } from "./floor";
import { Showcase } from "./stage";
import { ScoreBug, usePicks } from "./game";
import { Countdown, tipText } from "./league";

/** The line above the court: the same slot in every state of the channel, so nothing jumps when the state changes. */
export function Headline({ kicker, children, live = false, long = false }: { kicker: string; children: React.ReactNode; live?: boolean; long?: boolean }) {
  return (
    <div className="mb-3">
      <div className="kicker flex items-center gap-2">
        {live && <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-accent" aria-hidden="true" />}
        {kicker}
      </div>
      {/* a sentence (`long`) is set smaller than a matchup and may take two lines: the block is as tall either way */}
      <h1 className={`display mt-1.5 flex min-h-[2.9rem] items-end md:min-h-[3.4rem] ${long ? "text-[1.2rem] leading-[1.12] md:text-[1.55rem]" : "text-[1.6rem] leading-[1.05] md:text-[2.3rem]"}`}><span>{children}</span></h1>
    </div>
  );
}

/**
 * `last` is the game that just ended and `next` the one about to start (tomorrow's first, after the final), each
 * with the league it is played in. `now` is the league clock, which ticks once a second: the reel runs on a
 * finer clock of its own between ticks.
 */
export function Break({ L, last, next, now }: { L: League; last: Game | null; next: { L: League; g: Game; note?: string } | null; now: number }) {
  const { picks, pick } = usePicks();
  // the league clock, kept moving between its ticks
  const base = useRef({ now, perf: 0 });
  const [fine, setFine] = useState(now);
  useEffect(() => {
    base.current = { now, perf: performance.now() };
  }, [now]);
  useEffect(() => {
    const timer = setInterval(() => setFine(base.current.now + (performance.now() - base.current.perf)), 100);
    return () => clearInterval(timer);
  }, []);
  const clock = Math.max(now, fine);

  const reel = useMemo(() => {
    if (!last) return null;
    const tl = timeline(L, last);
    const clips = highlights(L, last);
    const scale = watchScale(tl);
    return { tl, clips, scale, total: reelMs(tl, clips, scale), st: story(L, last) };
  }, [L, last]);
  // the reel starts as the game ends; asking for it again starts it from now
  const [again, setAgain] = useState<{ game: string; at: number } | null>(null);
  const from = last && again?.game === last.id ? again.at : last?.end ?? 0;
  const hl = reel && last ? highlightAt(reel.tl, reel.clips, clock - from, reel.scale) : null;

  if (reel && last && hl) {
    const clip = reel.clips[hl.clip];
    return (
      <div>
        <Headline long kicker={`Just finished · highlights ${hl.clip + 1} of ${reel.clips.length}`}>{reel.st.headline}.</Headline>
        <Showcase L={L} g={last} k={clip.last} pending={landed(reel.tl, hl.ms) <= clip.last} clock={{ tl: reel.tl, ms: hl.ms, speed: reel.scale }}
          bug={<ScoreBug L={L} g={last} home={last.homeScore} away={last.awayScore} picked={picks[last.id] ?? null}
            center={<><div className="label text-[0.68rem] text-muted">Final</div><div className="label text-[0.68rem] text-accent">Highlights</div></>} />} />
        <p className="mt-2 flex min-h-[2rem] flex-wrap items-baseline gap-x-3 text-[1.05rem] leading-snug md:text-[1.25rem]">
          <span className="label text-[0.7rem] text-accent">{clip.label}</span>
          <span className="font-semibold">{clip.title}.</span>
          <span className="text-ink-2">{clip.sub}.</span>
          {next && <span className="ml-auto text-[0.9rem] text-muted">Next: {nickname(next.L, next.g.away)} at {nickname(next.L, next.g.home)} in <Countdown to={next.g.tip} now={now} /></span>}
        </p>
      </div>
    );
  }

  if (!next) return null;
  const { g } = next;
  const NL = next.L;
  const picked = picks[g.id] ?? null;
  return (
    <div>
      <Headline kicker={next.note ?? "Next on the floor"}>{nickname(NL, g.away)} at {nickname(NL, g.home)}</Headline>
      <div className="flex justify-center">
        <ScoreBug L={NL} g={g} home={null} away={null} picked={picked}
          center={<><div className="label text-[0.68rem] text-muted">Tips off in</div><div className="num text-[0.95rem] leading-tight"><Countdown to={g.tip} now={now} /></div></>} />
      </div>
      <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:items-stretch">
        <div className="flex flex-col justify-center gap-3 border border-ink bg-sheet p-4 md:p-5">
          <p className="display text-[1.5rem] leading-none md:text-[1.9rem]">Who wins?</p>
          <div className="grid grid-cols-2 gap-3">
            <Five L={NL} id={g.away} />
            <Five L={NL} id={g.home} right />
            <PickButton L={NL} id={g.away} picked={picked} onPick={() => pick(g.id, g.away)} />
            <PickButton L={NL} id={g.home} picked={picked} onPick={() => pick(g.id, g.home)} />
          </div>
          <Favourite L={NL} g={g} />
        </div>
        <CourtFloor L={NL} g={g} mode="intro" compact note={false} />
      </div>
      {last && reel && (
        <p className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[0.95rem] text-ink-2">
          <span>
            <span className="label mr-2 text-[0.68rem] text-muted">Just finished</span>
            {nickname(L, last.winner)} {Math.max(last.homeScore, last.awayScore)}, {nickname(L, last.loser)} {Math.min(last.homeScore, last.awayScore)}
          </span>
          {reel.clips.length > 0 && (
            <button type="button" onClick={() => setAgain({ game: last.id, at: clock })} className="label text-[0.68rem] text-accent underline-offset-4 hover:underline">Highlights again</button>
          )}
          <Link href={`/league?g=${last.id}`} className="label text-[0.68rem] text-accent hover:underline">The whole game →</Link>
        </p>
      )}
    </div>
  );
}

/** A starting five as a short list, stars first as the roster has them. */
function Five({ L, id, right = false }: { L: League; id: string; right?: boolean }) {
  return (
    <ol className={`space-y-0.5 text-[0.95rem] leading-tight ${right ? "text-right" : ""}`}>
      {L.rosters.get(id)!.slice(0, 5).map((s) => <li key={s.id} className="truncate">{s.player.name}</li>)}
    </ol>
  );
}

function PickButton({ L, id, picked, onPick }: { L: League; id: string; picked: string | null; onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} aria-pressed={picked === id}
      className={`label w-full px-3 py-2.5 text-[0.78rem] ${picked === id ? "bg-accent text-paper" : "border border-ink hover:bg-wood"}`}>
      {picked === id ? `Your pick: ${nickname(L, id)}` : `Pick the ${nickname(L, id)}`}
    </button>
  );
}

/** Who the forecast favours in this game, in a few words (lib/forecast.ts: the pairing simulated beforehand). */
function Favourite({ L, g }: { L: League; g: Game }) {
  const p = useMemo(() => scheduledOdds(L, g.home, g.away).p, [L, g.home, g.away]);
  const fav = p >= 0.5 ? g.home : g.away;
  return (
    <p className="text-[0.85rem] text-muted" title="The same pairing simulated 400 times on this court. An estimate from an unvalidated model.">
      Forecast: {nickname(L, fav)} {Math.round(Math.max(p, 1 - p) * 100)}% · {tipText(g.tip)}
    </p>
  );
}
