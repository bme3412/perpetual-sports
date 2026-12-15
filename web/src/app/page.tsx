"use client";
import Link from "next/link";
import { ROUND_GAME, ROUND_NAMES, champions, championAt, cup, cupNumber, floor, nickname, type Game, type League, type Tournament } from "@/lib/league";
import { STORY_LABEL, story } from "@/lib/story";
import { useLadder, useSince } from "@/lib/useLadder";
import { useLeague } from "@/lib/useLeague";
import { CountUp, Loading } from "@/components/ui";
import { Bracket } from "@/components/bracket";
import { FlowThumb, GameStage } from "@/components/game";
import { LadderHome } from "@/components/ladder";
import { Countdown, SimLabel, TeamTag } from "@/components/league";
import { WildcardBanner } from "./league/League";

export default function Home() {
  const { L, base, now, day, T, wildcard, setEntry, leagueError, retryLeague } = useLeague();
  const ladder = useLadder(base, now);
  const since = useSince();
  if (!L || !base || now == null || day == null || !T) return <Loading what="the cup" failed={{ error: leagueError, retry: retryLeague }} />;
  const { live, next, last } = floor(T, now);
  const played = T.games.filter((g) => g.end <= now).length;
  const onFloor = live ?? next;
  // a visitor with a team opens on the team; everyone else opens on the game on the floor
  const own = ladder.hasTeam;
  const teamSection = <LadderHome ladder={ladder} base={base} now={now} since={since} />;

  return (
    <div>
      {own && <section className="pt-8">{teamSection}</section>}

      {wildcard && <div className="mt-10"><WildcardBanner L={L} T={T} now={now} name={wildcard.name} leave={() => setEntry(null)} /></div>}
      <section className={`grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-10 ${own ? "rule-heavy mt-12 pt-6" : wildcard ? "mt-8" : "pt-8"}`}>
        <div className="lg:col-span-8">
          <div className="kicker">
            The Daily Cup · No. {cupNumber(T.day)} · {T.theme.title}
            {onFloor ? ` · ${ROUND_GAME[onFloor.round]}` : ""}
          </div>
          {live ? (
            <>
              <h2 className={`display mt-2 leading-[1.02] ${own ? "text-[1.6rem] md:text-[2.1rem]" : "text-[2rem] md:text-[3rem]"}`}>
                <span className="mr-3 inline-flex items-center gap-2 align-middle font-[family-name:var(--font-cond)] text-[0.8rem] font-bold uppercase tracking-[0.14em] text-accent">
                  <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-accent" aria-hidden="true" />Live
                </span>
                {nickname(L, live.away)} at {nickname(L, live.home)}
              </h2>
              <div className="mt-4"><GameStage key={live.id} L={L} T={T} g={live} now={now} /></div>
            </>
          ) : (
            <Interval L={L} base={base} T={T} now={now} last={last} next={next} />
          )}
        </div>

        <aside className="lg:col-span-4">
          <p className="text-[1.02rem] leading-snug text-ink-2">
            {T.theme.blurb} {T.seeds.length} teams, and a champion by the end of the day.
          </p>
          <div className="mt-5 border-t border-ink pt-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="label text-muted">Today</span>
              <span className="num text-[0.9rem]">game {Math.min(T.games.length, played + (live ? 1 : 0))} of {T.games.length}</span>
            </div>
            <div className="mt-2 h-1.5 bg-rule" role="progressbar" aria-valuemin={0} aria-valuemax={T.games.length} aria-valuenow={played} aria-label="Games played today">
              <div className="h-full bg-ink" style={{ width: `${(played / T.games.length) * 100}%` }} />
            </div>
            {next && live && (
              <div className="mt-3 flex items-baseline justify-between gap-3">
                <span className="truncate text-[0.92rem]">Next: {nickname(L, next.away)} at {nickname(L, next.home)}</span>
                <span className="num shrink-0 text-[0.9rem]"><Countdown to={next.tip} now={now} /></span>
              </div>
            )}
          </div>
          <Reigning L={base} now={now} today={day} />
          <div className="mt-4"><SimLabel /></div>
        </aside>
      </section>

      {!own && <section className="mt-10">{teamSection}</section>}

      <section className="rule-heavy mt-12 pt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="display text-[1.9rem]">The bracket <span className="text-muted">· {T.theme.title}</span></h2>
          <Link href="/league" className="label text-[0.68rem] text-accent hover:underline">The field &amp; past champions →</Link>
        </div>
        <div className="mt-4"><Bracket key={T.day} L={L} T={T} now={now} /></div>
        <p className="mt-3 text-[0.85rem] italic text-muted">Each finished game shows its score-margin line. Click any game to watch it.</p>
      </section>

      <section className="rule-heavy mt-12 flex flex-wrap items-center justify-between gap-4 pt-6">
        <p className="max-w-2xl text-[1.05rem] text-ink-2">
          Every roster here comes from an engine you can drive yourself: name the rules (a decade, a college, no MVPs), let the Lab build
          the best valid team, then make it your team on the ladder, enter it in the cup or send it out against the reigning champions.
        </p>
        <Link href="/lab?c=ringless" className="label border border-ink px-4 py-2.5 text-[0.78rem] hover:bg-wood">Build a five in the Roster Lab →</Link>
      </section>
    </div>
  );
}

/** The latest champion, and a way to play them. */
function Reigning({ L, now, today }: { L: League; now: number; today: number }) {
  const reigning = champions(L, Math.floor(now / 60_000) * 60_000).at(-1);
  if (!reigning) return null;
  return (
    <div className="mt-5 border-t border-ink pt-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="label text-muted">{reigning.day === today ? "Today's champions" : "Reigning champions"}</span>
        <TeamTag L={L} id={reigning.champion} />
      </div>
      <div className="mt-1 text-[0.82rem] text-muted">{reigning.theme.title}, No. {cupNumber(reigning.day)}</div>
      <Link href="/lab?c=ringless" className="label mt-2 inline-block text-[0.68rem] text-accent hover:underline">Build a five and challenge them →</Link>
    </div>
  );
}

/** The break between games: what just happened, who goes through, and the next matchup with a pick. */
function Interval({ L, base, T, now, last, next }: { L: League; base: League; T: Tournament; now: number; last: Game | null; next: Game | null }) {
  const champ = championAt(T, now);
  const st = last ? story(L, last) : null;
  // after the final, the next thing on the floor is tomorrow's first game
  const tomorrow = !next ? cup(base, T.day + 1) : null;
  const upcoming = next ?? tomorrow?.games[0] ?? null;
  return (
    <>
      {last && st && (
        <Link href={`/league?g=${last.id}`} className="group mt-3 block border border-ink bg-sheet p-4 hover:bg-wood/40">
          <div className="label flex flex-wrap items-baseline justify-between gap-2 text-[0.68rem] text-muted">
            <span>Just finished · {ROUND_GAME[last.round]}{last.result.overtimes ? " · OT" : ""}</span>
            <span className="text-accent">{STORY_LABEL[st.kind]}</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2">
            {[last.away, last.home].map((id) => (
              <span key={id} className={`flex items-baseline gap-3 ${last.winner === id ? "" : "text-muted"}`}>
                <TeamTag L={L} id={id} size="lg" link={false} />
                <CountUp key={last.id} to={id === last.home ? last.homeScore : last.awayScore} from={Math.max(0, (id === last.home ? last.homeScore : last.awayScore) - 30)} className={`num text-[1.8rem] leading-none ${last.winner === id ? "font-semibold" : ""}`} />
              </span>
            ))}
            <FlowThumb L={L} g={last} className="h-10 min-w-[8rem] flex-1 border border-rule" />
          </div>
          <p className="display mt-3 text-[1.35rem] leading-[1.1]">{st.headline}.</p>
          <p key={last.id} className="advance mt-2 text-[0.95rem] text-ink-2">
            {champ
              ? <>The {nickname(L, champ)} are the champions of {T.theme.id === "open" ? "the Open Cup" : `the ${T.theme.title} cup`}.</>
              : <>The <span className="font-semibold">{nickname(L, last.winner)}</span> go through to the {ROUND_NAMES[last.round + 1].toLowerCase()}.</>}
            <span className="label ml-3 text-[0.68rem] text-accent group-hover:underline">Replay →</span>
          </p>
        </Link>
      )}
      {upcoming && (
        <div className="mt-6">
          <div className="label text-muted">
            {tomorrow ? `Next: cup No. ${cupNumber(tomorrow.day)}, ${tomorrow.theme.title}` : "Next on the floor"}
          </div>
          <h2 className="display mt-1 text-[2rem] leading-[1.02] md:text-[2.6rem]">{nickname(base, upcoming.away)} at {nickname(base, upcoming.home)}</h2>
          <div className="mt-5"><GameStage key={upcoming.id} L={tomorrow ? base : L} T={tomorrow ?? T} g={upcoming} now={now} /></div>
        </div>
      )}
    </>
  );
}
