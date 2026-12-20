"use client";
// Home between games (the break is about a quarter of every slot): the court keeps playing, with the house
// lights up. First the game that just ended, as a short reel of its moments (lib/pace.ts highlights()), then the
// next game with the countdown and a pick. In the last seconds before tip-off the arena goes dark, the lamps
// come on over the floor and the two starting fives are called onto it one by one. All of it is placed by the
// clock, so everyone sees the same thing.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ROUNDS, ROUND_NAMES, entrants, gameSeconds, nickname, powerText, teamPower, type Game, type League, type Tournament } from "@/lib/league";
import { at, highlightAt, highlights, liveMs, reelMs, timeline, watchScale } from "@/lib/pace";
import { scheduledOdds } from "@/lib/forecast";
import { OT_SECONDS, REGULATION_SECONDS } from "@/lib/sim";
import { clockText, story } from "@/lib/story";
import { seasonLabel } from "@/lib/types";
import { winProb } from "@/lib/winprob";
import { landed } from "@/lib/choreo";
import { CourtFloor } from "./floor";
import { Arena, Showcase } from "./stage";
import { callsText, useCalls, usePicks } from "@/lib/picks";
import { ScoreBug } from "./game";
import { Countdown, tipText } from "./league";
import { TeamMark } from "./Mark";
import { KIND_LABEL } from "./team";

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

  // the starting fives have the floor from the moment the lamps come on, even if the reel has not finished
  const introDue = !!next && next.g.tip - clock <= INTRO_MS;
  if (reel && last && hl && !introDue) {
    const clip = reel.clips[hl.clip];
    // the score and the clock are the reel's own: what they were at the moment on the floor, not the final
    const seen = landed(reel.tl, hl.ms);
    const play = seen > 0 ? last.result.plays[seen - 1] : null;
    const total = gameSeconds(last);
    return (
      <div>
        <Headline long kicker={`Just finished · highlights ${hl.clip + 1} of ${reel.clips.length}`}>{reel.st.headline}.</Headline>
        <Showcase L={L} g={last} lit={false} k={clip.last} pending={landed(reel.tl, hl.ms) <= clip.last} clock={{ tl: reel.tl, ms: hl.ms, speed: reel.scale }}
          bug={<ScoreBug L={L} g={last} home={play?.home ?? 0} away={play?.away ?? 0} picked={picks[last.id] ?? null}
            center={<><div className="label text-[0.68rem] text-accent">Highlights</div><div className="num text-[0.9rem] leading-tight">{clockText(Math.min(at(reel.tl, hl.ms).t, total - 0.001), total)}</div></>} />} />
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
  // the last seconds before tip-off: one bank of lamps, then the other, then the ten are called
  const toTip = g.tip - clock;
  const intro = toTip > 0 && toTip <= INTRO_MS;
  const into = INTRO_MS - toTip;
  const lamps = !intro ? 0 : into >= LAMP_MS ? 2 : 1;
  const called = !intro ? 0 : Math.max(0, Math.min(10, Math.floor((into - 2 * LAMP_MS) / CALL_MS) + 1));
  return (
    <div>
      <Headline kicker={intro ? `${next.note ?? "Next on the floor"} · the starting fives` : next.note ?? "Next on the floor"}>{nickname(NL, g.away)} at {nickname(NL, g.home)}</Headline>
      <div className="flex justify-center">
        {/* during the wait the clock is on the floor; once the players need the floor it moves up here, large */}
        <ScoreBug L={NL} g={g} home={null} away={null} picked={picked}
          center={intro
            ? <><div className="label text-[0.68rem] text-accent">Tip-off</div><div className="num text-[1.5rem] font-semibold leading-none text-accent">{tipClock(toTip)}</div></>
            : <><div className="label text-[0.68rem] text-muted">Tip-off</div><div className="num text-[0.95rem] leading-tight">{tipText(g.tip)}</div></>} />
      </div>
      <div className="mt-2">
        <Arena lit={intro} lamps={lamps}
          court={
            <div className="relative">
              {/* nobody is on the floor until he is called */}
              <CourtFloor L={NL} g={g} mode="intro" compact note={false} lit={lamps > 0} reveal={intro ? called : 0} />
              {!intro && <FloorClock L={NL} g={g} toTip={toTip} />}
            </div>
          }
          side={
            <div className="flex h-full flex-col justify-center gap-3 p-4">
              {intro && <Plate L={NL} g={g} called={called} tip={toTip < TIP_MS} />}
              <p className="display text-[1.5rem] leading-none md:text-[1.9rem]">Who wins?</p>
              <div className="grid grid-cols-2 gap-3">
                <Side L={NL} id={g.away} seed={g.awaySeed} />
                <Side L={NL} id={g.home} seed={g.homeSeed} right />
                <PickButton L={NL} id={g.away} picked={picked} onPick={() => pick(g.id, g.away)} />
                <PickButton L={NL} id={g.home} picked={picked} onPick={() => pick(g.id, g.home)} />
              </div>
              <Favorite L={NL} g={g} />
            </div>
          } />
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

/** The starting-fives intro before a tip-off, real ms: how long it runs, each bank of lamps, each man called, and the last beat. */
const INTRO_MS = 30_000;
const LAMP_MS = 1000;
const CALL_MS = 2600;
const TIP_MS = 2000;

/** Time to tip-off as a clock: "4:07", "0:43"; hours only when there are any. */
function tipClock(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), r = sec % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}

/**
 * The wait, on an empty floor: the countdown at center court, a team's name in each half (the visitors on the left,
 * where their five will stand). Quiet for most of the wait; in the last minute the clock turns red.
 */
function FloorClock({ L, g, toTip }: { L: League; g: Game; toTip: number }) {
  const soon = toTip <= 60_000;
  const half = (id: string, right: boolean) => (
    <div className={`absolute top-[9%] flex max-w-[40%] items-center gap-2 ${right ? "right-[5%] flex-row-reverse text-right" : "left-[5%]"}`}>
      <TeamMark team={L.teamById.get(id)!} size={34} />
      {/* a phone has the two names just above, on the score bug: the marks stand alone here */}
      <span className="display truncate text-[1rem] leading-none text-ink/80 max-sm:hidden sm:text-[1.35rem]">{nickname(L, id)}</span>
    </div>
  );
  return (
    <div className="pointer-events-none absolute inset-0 z-[4]">
      {half(g.away, false)}
      {half(g.home, true)}
      <div className="absolute inset-0 flex flex-col items-center justify-center" role="timer" aria-label={`Tips off in ${tipClock(toTip)}`}>
        <div className="bg-sheet/85 px-5 py-2.5 text-center shadow-[0_0_0_1px_var(--rule)] sm:px-8 sm:py-4">
          <div className={`label text-[0.7rem] tracking-[0.16em] sm:text-[0.8rem] ${soon ? "text-accent" : "text-muted"}`}>Tips off in</div>
          <div className={`num mt-1 text-[3rem] font-semibold leading-none transition-colors duration-500 sm:text-[4.6rem] ${soon ? "text-accent" : "text-ink"}`}>{tipClock(toTip)}</div>
        </div>
      </div>
    </div>
  );
}

/** The plate naming the man just called, beside the court: the face is the one arriving on the floor. */
function Plate({ L, g, called, tip }: { L: League; g: Game; called: number; tip: boolean }) {
  // the plate keeps its room before the first name, so the panel under it does not jump
  if (called <= 0) return <div className="h-[4.6rem]" aria-hidden="true" />;
  const i = called - 1;
  const id = i < 5 ? g.away : g.home;
  const s = L.rosters.get(id)![i % 5];
  const t = L.teamById.get(id)!;
  return (
    <div key={tip ? "tip" : i} className="moment flex h-[4.6rem] flex-col justify-center bg-paper px-3" style={{ borderLeft: `8px solid ${t.c1}` }} role="status">
      {tip ? (
        <div className="display text-[1.6rem] leading-tight">Tip-off</div>
      ) : (
        <>
          <div className="label text-[0.68rem] text-muted">{nickname(L, id)}{s.pos ? ` · ${s.pos}` : ""}</div>
          <div className="display truncate text-[1.45rem] leading-[1.05]">{s.player.name}</div>
          <div className="num text-[0.78rem] text-ink-2">{seasonLabel(s.season)}{s.ppg != null ? ` · ${s.ppg.toFixed(1)} points a game` : ""}</div>
        </>
      )}
    </div>
  );
}

/**
 * What rides on the live game, in one strip under its headline: what the winner gets, who is winning it as a
 * number against the forecast, and how this browser's pick is doing.
 */
export function Stakes({ L, T, g, now }: { L: League; T: Tournament; g: Game; now: number }) {
  const { picks } = usePicks();
  const calls = useCalls();
  const tl = useMemo(() => timeline(L, g), [L, g]);
  const ms = liveMs(tl, g, now);
  const t = at(tl, ms).t;
  const n = landed(tl, ms);
  const p = n > 0 ? g.result.plays[n - 1] : null;
  const home = p?.home ?? 0, away = p?.away ?? 0;
  const total = gameSeconds(g);
  const end = t < REGULATION_SECONDS ? REGULATION_SECONDS : REGULATION_SECONDS + Math.ceil((t - REGULATION_SECONDS + 0.001) / OT_SECONDS) * OT_SECONDS;
  const left = Math.min(end, total) - t;
  const pre = scheduledOdds(L, g.home, g.away);
  const ph = left <= 0 && home === away ? 0.5 : winProb(home - away, left, pre.margin, pre.sd);
  const fav = pre.p >= 0.5 ? g.home : g.away; // the side the forecast had; its chance is the number shown
  const pc = (id: string, x: number) => Math.round((id === g.home ? x : 1 - x) * 100);
  // while the game is still on, a chance is never printed as nothing or as certain
  const pct = (id: string) => { const v = pc(id, ph); return left > 0 && v === 0 ? "under 1%" : left > 0 && v === 100 ? "over 99%" : `${v}%`; };
  const opp = g.round < ROUNDS - 1 ? entrants(T, g.round + 1, g.match >> 1, now).find((x) => x && x !== g.home && x !== g.away) : null;
  const picked = picks[g.id] ?? null;
  const cell = "px-0 py-1.5 md:px-4 md:first:pl-0 md:last:pr-0";
  return (
    <dl className="mb-2 grid grid-cols-1 divide-y divide-rule border-y border-ink text-[0.95rem] leading-snug md:grid-cols-3 md:divide-x md:divide-y-0">
      <div className={cell}>
        <dt className="label mr-2 inline text-[0.68rem] text-muted">Winner gets</dt>
        <dd className="inline">{g.round === ROUNDS - 1 ? "the cup" : opp ? `the ${nickname(L, opp)} in the ${ROUND_NAMES[g.round + 1].toLowerCase()}` : `a place in the ${ROUND_NAMES[g.round + 1].toLowerCase()}`}</dd>
      </div>
      <div className={cell} title="From the score, the time left and the forecast for this game. An estimate from an unvalidated model.">
        <dt className="label mr-2 inline text-[0.68rem] text-muted">{nickname(L, fav)} to win</dt>
        <dd className="inline"><span className="num font-semibold">{pct(fav)}</span> · forecast {pc(fav, pre.p)}%</dd>
      </div>
      <div className={cell}>
        <dt className="label mr-2 inline text-[0.68rem] text-accent">Your pick</dt>
        <dd className="inline">{picked ? <>{nickname(L, picked)} · <span className="num">{pct(picked)}</span></> : <span className="text-muted">none for this game</span>}{calls.w + calls.l > 0 && <span className="text-muted"> · your calls <span className="num">{callsText(calls)}</span></span>}</dd>
      </div>
    </dl>
  );
}

/** A side before its five is called: what it is and how strong, and no names. */
function Side({ L, id, seed, right = false }: { L: League; id: string; seed: number; right?: boolean }) {
  const t = L.teamById.get(id)!;
  return (
    <div className={`min-w-0 ${right ? "text-right" : ""}`}>
      <div className={`flex items-center gap-2 ${right ? "flex-row-reverse" : ""}`}>
        <TeamMark team={t} size={30} />
        <span className="display min-w-0 text-[1.05rem] leading-tight max-sm:line-clamp-2 sm:truncate">{nickname(L, id)}</span>
      </div>
      <div className="num mt-1.5 text-[0.85rem]">{seed} seed<span className="max-sm:hidden"> · </span><span className="max-sm:block">strength {powerText(teamPower(L, id))}</span></div>
      <div className="mt-0.5 line-clamp-2 text-[0.8rem] leading-snug text-muted">{t.about ?? KIND_LABEL[t.kind]}</div>
    </div>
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

/** Who the forecast favors in this game, in a few words (lib/forecast.ts: the pairing simulated beforehand). */
function Favorite({ L, g }: { L: League; g: Game }) {
  const p = useMemo(() => scheduledOdds(L, g.home, g.away).p, [L, g.home, g.away]);
  const fav = p >= 0.5 ? g.home : g.away;
  return (
    <p className="text-[0.85rem] text-muted" title="The same pairing simulated 400 times on this court. An estimate from an unvalidated model.">
      Forecast: {nickname(L, fav)} {Math.round(Math.max(p, 1 - p) * 100)}% · {tipText(g.tip)}
    </p>
  );
}
