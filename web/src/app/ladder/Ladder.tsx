"use client";
// The Ladder: this browser's team, the teams it can call out, the rungs and its games.
//   ?team=<share>  confirm making a Lab roster the team      ?g=<id>  one of its games (&new=1: just called)
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { CALLS_PER_DAY, LIVE_MS, SCHEDULED_PER_DAY, ladderLeague, newTeam, rankOfIndex, replayGame, scheduledGame, withRoster } from "@/lib/ladder";
import { GUEST_ID, nickname, type League } from "@/lib/league";
import { rosterFromShare } from "@/lib/resolveSlots";
import { useLadder } from "@/lib/useLadder";
import { useLeague } from "@/lib/useLeague";
import { Loading } from "@/components/ui";
import { GameStage } from "@/components/game";
import { GameLog, LADDER_LABEL, RecordBook, ResultLine, Standings, StartTeam, TeamPanel } from "@/components/ladder";
import { Countdown, SimLabel, TeamTag, eraName, tipText } from "@/components/league";
import { LineupCourt } from "@/components/Court";

type LadderT = ReturnType<typeof useLadder>;

export function Ladder() {
  const { base, now, leagueError, retryLeague } = useLeague();
  const ladder = useLadder(base, now);
  const params = useSearchParams();
  const router = useRouter();
  if (!base || now == null || !ladder.order) return <Loading what="the ladder" failed={{ error: leagueError, retry: retryLeague }} />;
  const adopt = params.get("team");
  const gameId = params.get("g");
  if (adopt) return <AdoptView base={base} now={now} share={adopt} ladder={ladder} />;
  if (gameId) return <GameView base={base} now={now} id={gameId} fresh={params.get("new") === "1"} ladder={ladder} />;
  const { team, live } = ladder;
  const can = !!team && ladder.callsLeft > 0 && !live;

  return (
    <div className="pt-8">
      {team && ladder.GL ? <TeamPanel ladder={ladder} base={base} now={now} onLadder /> : <StartTeam total={ladder.total} />}

      {team && ladder.GL && (
        <section id="call" className="rule-heavy mt-12 scroll-mt-6 pt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="display text-[1.9rem]">Call a game</h2>
            <span className="label text-[0.68rem] text-muted">{ladder.callsLeft} of {CALLS_PER_DAY} left today</span>
          </div>
          <p className="mt-2 max-w-2xl text-[1rem] text-ink-2">
            Call out a team above you and the game is played now, on their court. Win and you take their rung. Lose and you fall as many
            rungs as you were reaching for.
          </p>
          {ladder.options.length === 0 ? (
            <p className="mt-4 italic text-muted">You hold the top rung. Nobody is left to call out; the scheduled games are how you keep it.</p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
              {ladder.options.map((o) => (
                <div key={o.idx} className="flex flex-col border border-ink bg-sheet p-4">
                  <div className="label flex items-baseline justify-between text-[0.68rem] text-muted"><span>{o.label}</span><span>{team.pos + 1 - o.rank} {team.pos + 1 - o.rank === 1 ? "rung" : "rungs"} up</span></div>
                  <div className="mt-2 flex items-baseline gap-3"><span className="num text-[1.5rem] leading-none">{o.rank}</span><TeamTag L={base} id={o.team.id} /></div>
                  <div className="label mt-2 text-[0.68rem] text-muted">rating {o.team.rating.toFixed(1)} · {eraName(o.team.homeEra).toLowerCase()} rules</div>
                  <button type="button" disabled={!can} className="label mt-4 bg-ink px-3 py-2 text-[0.75rem] text-paper hover:bg-accent"
                    onClick={() => { const id = ladder.call(o.idx); if (id) router.push(`/ladder?g=${id}&new=1`); }}>
                    Play at the {nickname(base, o.team.id)}
                  </button>
                </div>
              ))}
            </div>
          )}
          {!can && ladder.options.length > 0 && (
            <p className="mt-3 text-[0.9rem] italic text-muted">{live ? "Your team is on the floor: call a game when this one is over." : "Today's called games are used. The allowance returns with the next cup."}</p>
          )}
        </section>
      )}

      {team && (
        <section className="rule-heavy mt-12 pt-6">
          <h2 className="display text-[1.9rem]">The record book</h2>
          <p className="mt-2 text-[0.92rem] text-muted">Your team&apos;s bests, kept from its first game on.</p>
          <div className="mt-4"><RecordBook base={base} team={team} /></div>
        </section>
      )}

      <section className="rule-heavy mt-12 grid grid-cols-1 gap-10 pt-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <h2 className="display text-[1.9rem]">The rungs</h2>
          <p className="mt-2 text-[0.92rem] text-muted">Every team in the pool, in rating order{team ? ", with your team where it stands" : ""}.</p>
          <div className="mt-3"><Standings base={base} order={ladder.order} team={team} /></div>
        </div>
        {team && (
          <div className="lg:col-span-7">
            <h2 className="display text-[1.9rem]">Your games</h2>
            <p className="mt-2 text-[0.92rem] text-muted">
              {SCHEDULED_PER_DAY} scheduled games a day against teams near you. Beat one above and you take its rung; lose to one below and you fall to its rung.
              Otherwise a win is one rung up and a loss one rung down.
            </p>
            <div className="mt-3"><GameLog base={base} team={team} /></div>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <SimLabel />
              <button type="button" className="label text-[0.68rem] text-muted underline decoration-dotted underline-offset-2 hover:text-bad"
                onClick={() => { if (window.confirm(`Disband ${team.name}? Its rank, record and games are deleted from this browser.`)) ladder.clear(); }}>
                Disband this team
              </button>
            </div>
          </div>
        )}
      </section>
      <p className="mt-8 max-w-2xl text-[0.88rem] italic text-muted">
        The ladder is kept in this browser only. There is no server, so nobody else sees your team, and it is not on anyone else&apos;s ladder.
      </p>
    </div>
  );
}

/** Confirm making a Lab roster (a share string) this browser's team: the five on the court, and who they play first. */
function AdoptView({ base, now, share, ladder }: { base: League; now: number; share: string; ladder: LadderT }) {
  const router = useRouter();
  const own = useMemo(() => rosterFromShare(base.U, share), [base, share]);
  const [typed, setTyped] = useState<string | null>(null);
  const { team, total, order } = ladder;
  const minute = Math.floor(now / 60_000);
  // the team as it would stand with this roster, and the first game on its timetable
  const first = useMemo(() => {
    if (!order || !own || own.roster.length < 5) return null;
    const next = team ? withRoster(team, share, team.name) : newTeam(base.def, order.length, share, own.name, minute * 60_000);
    const GL = ladderLeague(base, next);
    if (!GL) return null;
    const { g, idx, home } = scheduledGame(GL, order, next, next.next);
    return { tip: g.tip, opp: order[idx], rank: rankOfIndex(idx, next.pos), home: home && g.home === GUEST_ID };
  }, [base, order, own, team, share, minute]);
  if (!own || own.roster.length < 5) {
    return <p className="mt-16 max-w-xl text-[1.2rem] italic text-muted">That roster can&apos;t be a team: it needs at least five players. <Link href="/lab" className="underline">Back to the Lab</Link></p>;
  }
  // a team keeps the name it has unless the Lab roster brings one of its own
  const name = (typed ?? (team && !own.shared.name ? team.name : own.name)).slice(0, 40);
  const back = `/lab?s=${share}${team ? "&team=1" : ""}`;
  const bench = own.roster.slice(5);
  return (
    <div className="pt-10">
      <Link href={back} className="label text-[0.7rem] text-muted hover:text-ink">← Back to the Lab</Link>
      <div className="mt-3 grid grid-cols-1 gap-x-12 gap-y-8 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <div className="kicker">{team ? "Change your roster" : "Start your team"}</div>
          <h1 className="display mt-2 text-[2.2rem] leading-[1.02] md:text-[3.2rem]">{team ? `A new roster for ${team.name}` : <>{name.trim() || "Your team"} take the floor.</>}</h1>
          <p className="mt-4 text-[1.1rem] leading-relaxed text-ink-2">
            {team
              ? <>Your team keeps its place, No. {team.pos + 1} of {total}, and its {team.w}–{team.l} record. Games from now on are played with this roster; past games replay with the one that played them.</>
              : <>They start on the bottom rung, No. {total} of {total}. Beat a team above and you take its rung.</>}
          </p>

          {first && (
            <div className="mt-6 border border-ink bg-sheet p-4">
              <div className="label flex items-baseline justify-between gap-3 text-[0.68rem] text-muted">
                <span>{team ? "Next game" : "First game"} · {tipText(first.tip)}</span>
                <span>{first.home ? "At home" : "Away"}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                <span className="flex items-baseline gap-3">
                  <span className="num text-[1.5rem] leading-none text-muted">{first.rank}</span>
                  <TeamTag L={base} id={first.opp.id} size="lg" />
                </span>
                <span className="text-right">
                  <span className="label block text-[0.68rem] text-muted">Tips off in</span>
                  <span className="display text-[1.6rem]"><Countdown to={first.tip} now={now} /></span>
                </span>
              </div>
              <p className="mt-2 text-[0.9rem] text-muted">
                Rating {first.opp.rating.toFixed(1)}. It is played whether or not you are here{team ? "" : "; you can also call out a team above you as soon as the team exists"}.
              </p>
            </div>
          )}

          <label className="mt-6 block">
            <span className="label text-[0.68rem] text-muted">Team name</span>
            <input value={name} onChange={(e) => setTyped(e.target.value)} maxLength={40} className="mt-1 block w-full border border-ink bg-sheet px-3 py-2 text-[1.1rem]" />
          </label>
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" disabled={!name.trim()} onClick={() => { ladder.setTeam(share, name.trim()); router.replace("/ladder"); }} className="label bg-ink px-5 py-3 text-[0.85rem] text-paper hover:bg-accent">
              {team ? "Use this roster" : "Start on the ladder →"}
            </button>
            <Link href={back} className="label border border-ink px-5 py-3 text-[0.85rem] hover:bg-wood">Not now</Link>
          </div>
          <p className="mt-4 text-[0.92rem] leading-relaxed text-muted">This happens in this browser only. There is no server, so nobody else sees your team.</p>
        </div>

        <div className="lg:col-span-6">
          <LineupCourt roster={own.roster} />
          {bench.length > 0 && (
            <p className="mt-3 text-[0.98rem] leading-relaxed text-ink-2">
              <span className="label mr-2 text-[0.68rem] text-muted">Bench</span>
              {bench.map((p) => p.player.name).join(" · ")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** One of the team's games: the one on the timetable, or a past one replayed with the roster that played it. */
function GameView({ base, now, id, fresh, ladder }: { base: League; now: number; id: string; fresh: boolean; ladder: LadderT }) {
  const { team, GL, upcoming } = ladder;
  const entry = team?.log.find((e) => e.id === id) ?? null;
  const past = useMemo(() => (team && entry ? replayGame(base, team, entry) : null), [base, team, entry]);
  const [done, setDone] = useState(!fresh);
  const back = <Link href="/ladder" className="label text-[0.7rem] text-muted hover:text-ink">← The ladder</Link>;
  // the game on the timetable, before it tips off or while it is live
  const current = !entry && GL && upcoming?.id === id ? { GL, g: upcoming } : null;
  const shown = past ?? current;
  if (!shown) {
    return <div className="pt-10">{back}<p className="mt-10 text-[1.2rem] italic text-muted">{ladder.hasTeam && !team ? "Loading the game…" : "That game isn't one of your team's, or it can no longer be replayed."}</p></div>;
  }
  const { g } = shown;
  const live = !entry && now >= g.tip;
  return (
    <div className="pt-10">
      {back}
      <div className="kicker mt-3">{entry?.kind === "called" ? "A game you called" : LADDER_LABEL}{live ? " · Live" : ""}{entry ? ` · ${new Date(entry.t).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : ""}</div>
      <h1 className="display mt-2 text-[2.2rem] md:text-[3.2rem]">{nickname(shown.GL, g.away)} at {nickname(shown.GL, g.home)}</h1>
      {entry && done && <p className="mt-3 text-[1.1rem]"><ResultLine base={base} e={entry} /></p>}
      <div className="mt-6">
        <GameStage key={g.id} L={shown.GL} g={g} now={entry ? Math.max(now, g.tip + LIVE_MS) : now} full
          own={{ label: entry?.kind === "called" ? "Called game" : LADDER_LABEL, href: `/ladder?g=${g.id}`, autoplay: fresh, onDone: () => setDone(true) }} />
      </div>
      {entry && done && (
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/ladder#call" className="label bg-ink px-3 py-2 text-[0.75rem] text-paper hover:bg-accent">Back to the ladder</Link>
          <Link href={`/league?t=${encodeURIComponent(entry.opp)}`} className="label border border-ink px-3 py-2 text-[0.75rem] hover:bg-wood">The {nickname(base, entry.opp)} →</Link>
        </div>
      )}
    </div>
  );
}
