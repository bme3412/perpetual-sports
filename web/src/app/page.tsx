"use client";
// Home is a channel: one court with a game always on it, and a thin strip under it. While a cup game is live it
// plays here, under what rides on it and over its box score so far; in the break between games the court shows
// the last game's highlights and then the next two fives
// (components/channel.tsx). The bracket, the ladder and the Lab are a click away in the strip and the masthead.
import Link from "next/link";
import { ROUND_GAME, ROUND_NAMES, championAt, cup, cupNumber, floor, nickname } from "@/lib/league";
import { useLadder, useSince } from "@/lib/useLadder";
import { useLeague } from "@/lib/useLeague";
import { Loading } from "@/components/ui";
import { Break, Headline, Stakes } from "@/components/channel";
import { LiveBoxBar } from "@/components/livebox";
import { GameStage } from "@/components/game";
import { TeamChip } from "@/components/ladder";
import { Countdown, FinalNote, SimLabel, tipText } from "@/components/league";
import { FrontPage } from "@/components/front";

export default function Home() {
  const { L, base, now, day, T, leagueError, retryLeague } = useLeague();
  const ladder = useLadder(base, now);
  const since = useSince();
  if (!L || !base || now == null || day == null || !T) return <Loading what="the cup" failed={{ error: leagueError, retry: retryLeague }} />;
  const { live, next, last } = floor(T, now);
  const played = T.games.filter((g) => g.end <= now).length;
  const champ = championAt(T, now);
  const cupName = `The Daily Cup · No. ${cupNumber(T.day)} · ${T.theme.title}`;
  // after the final, the next thing on the floor is tomorrow's first game
  const tomorrow = !live && !next ? cup(base, T.day + 1) : null;
  const upcoming = next
    ? { L, g: next, note: `${cupName} · ${ROUND_GAME[next.round]} · next on the floor` }
    : tomorrow ? { L: base, g: tomorrow.games[0], note: `Next: cup No. ${cupNumber(tomorrow.day)}, ${tomorrow.theme.title}` } : null;

  return (
    <div className="mx-auto max-w-[72rem] pt-4 md:pt-6">
      {live ? (
        // on a phone the court comes straight under the headline, and what rides on the game follows it
        <div className="flex flex-col">
          <Headline live kicker={`Live · ${cupName} · ${ROUND_GAME[live.round]}`}>{nickname(L, live.away)} at {nickname(L, live.home)}</Headline>
          <div className="max-md:order-last max-md:mt-3"><Stakes L={L} T={T} g={live} now={now} /></div>
          <GameStage key={live.id} L={L} T={T} g={live} now={now} bare />
          <div className="max-md:order-last"><LiveBoxBar L={L} g={live} now={now} /></div>
        </div>
      ) : (
        <Break key={last?.id ?? "start"} L={L} last={last} next={upcoming} now={now} />
      )}

      <nav aria-label="Elsewhere" className="mt-5 grid grid-cols-1 divide-y divide-rule border-y border-ink md:grid-cols-3 md:divide-x md:divide-y-0">
        <Link href={live ? `/league?g=${live.id}` : "/league"} className="group block px-4 py-3 hover:bg-wood/50">
          <div className="label flex items-baseline justify-between gap-2 text-[0.68rem] text-muted">
            <span>Today · game {Math.min(T.games.length, played + (live ? 1 : 0))} of {T.games.length}</span>
            <span className="text-accent group-hover:underline">{live ? "This game" : "Results"} →</span>
          </div>
          <div className="mt-1 text-[1.02rem] leading-snug">
            {champ ? <>The {nickname(L, champ)} are today&apos;s champions.</>
              : live && next ? <>Next: {nickname(L, next.away)} at {nickname(L, next.home)} in <Countdown to={next.tip} now={now} /></>
              : live ? <>The final of {T.theme.title}.</>
              : <>{T.theme.blurb}</>}
          </div>
        </Link>
        <Link href="/league" className="group block px-4 py-3 hover:bg-wood/50">
          <div className="label flex items-baseline justify-between gap-2 text-[0.68rem] text-muted"><span>The bracket</span><span className="text-accent group-hover:underline">Open →</span></div>
          <div className="mt-1 text-[1.02rem] leading-snug">
            {champ ? <>{T.seeds.length} teams entered. One is left.</> : <>{T.seeds.length - played} of {T.seeds.length} teams left · {ROUND_NAMES[(live ?? next ?? last)?.round ?? 0]}</>}
          </div>
          {/* where the day is heading */}
          {!champ && <div className="mt-0.5 text-[0.9rem] leading-snug text-ink-2"><FinalNote L={L} T={T} now={now} /></div>}
        </Link>
        <TeamChip ladder={ladder} now={now} since={since} />
      </nav>

      {/* what this is, for someone who has just arrived: under the court, so the game stays first */}
      <p className="mt-5 max-w-3xl text-[1.05rem] leading-snug text-ink-2">
        <span className="font-semibold text-ink">All of NBA history, playing live, right now.</span> A new cup of up to 128 teams tips off
        every day at {tipText(T.start)}, one game after another around the clock, and crowns its champion before the next begins.
      </p>

      <FrontPage L={L} base={base} T={T} now={now} />

      <p className="mt-10 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[0.78rem] italic text-muted">
        <SimLabel />
        <span>Where players stand and shots are drawn is illustration: the simulation records who shot, from what range, who passed and who rebounded.</span>
      </p>
    </div>
  );
}
