"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import {
  PLAYOFF_ROUNDS, REG_DAYS, ROUND_NAMES, SEASON_DAYS, findGame, headlines, latestResults, leaders, nickname, pastChampions,
  phaseOf, rankConference, regularSchedule, seasonState, seriesLine, timeOfGameDay, upcoming, type League as LeagueT,
  type SeasonState, type Series,
} from "@/lib/league";
import { encodeRoster } from "@/lib/share";
import { useLeague } from "@/lib/useLeague";
import { seasonLabel } from "@/lib/types";
import { Loading, fmt } from "@/components/ui";
import { BoxScore, Countdown, FinalCard, HeadlineList, SimLabel, StandingsTable, TeamTag, UpcomingCard, eraName, phaseText } from "@/components/league";

export function League() {
  const { L, g, now, snapshot, leagueError, retryLeague } = useLeague();
  const params = useSearchParams();
  const team = params.get("t");
  const gameId = params.get("g");
  if (!L || g == null || now == null || !snapshot) return <Loading what="the league" failed={{ error: leagueError, retry: retryLeague }} />;
  const st = snapshot.state;
  if (gameId) return <GameView L={L} id={gameId} current={st} />;
  if (team && L.teamById.has(team)) return <TeamView L={L} id={team} st={st} />;

  const last = latestResults(st);
  const next = upcoming(L, st);
  const nextAt = timeOfGameDay(L.def, g + 1);
  const phase = phaseOf(st.daysPlayed);
  return (
    <div className="pt-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="kicker">The All-Time League</div>
          <h1 className="display mt-2 text-[2.6rem] md:text-[3.8rem]">{phaseText(st)}</h1>
          <p className="mt-2 max-w-2xl text-[1.05rem] text-ink-2">
            Every franchise&apos;s all-time roster, playing a simulated season that never stops. Four game days a day; home games are played
            under the home team&apos;s era rules.
          </p>
        </div>
        <div className="text-right">
          <div className="label text-muted">Next results in</div>
          <div className="display text-[2rem]"><Countdown to={nextAt} now={now} /></div>
          <SimLabel />
        </div>
      </div>

      <section className="rule-heavy mt-8 pt-6">
        <h2 className="display text-[1.8rem]">{last.length ? "Latest results" : "Opening night"}</h2>
        {last.length > 0 && (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {last.map((x) => <FinalCard key={x.id} L={L} g={x} showRecap={false} />)}
          </div>
        )}
        {next.length > 0 && (
          <>
            <h3 className="label mt-6 text-muted">Next game day · <Countdown to={nextAt} now={now} /></h3>
            <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
              {next.map((x, i) => <UpcomingCard key={i} L={L} {...x} />)}
            </div>
          </>
        )}
      </section>

      {phase !== "regular" && st.series.length > 0 && <Bracket L={L} st={st} />}

      <section className="rule-heavy mt-10 grid grid-cols-1 gap-10 pt-6 lg:grid-cols-2">
        {(["East", "West"] as const).map((conf) => (
          <div key={conf}>
            <h2 className="display text-[1.8rem]">{conf}ern Conference</h2>
            <div className="label mb-2 text-muted">Top eight make the playoffs</div>
            <StandingsTable L={L} rows={rankConference(L, st.records, conf)} />
          </div>
        ))}
      </section>

      <section className="rule-heavy mt-10 grid grid-cols-1 gap-10 pt-6 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <h2 className="display text-[1.8rem]">Storylines</h2>
          <div className="mt-3"><HeadlineList items={headlines(L, st)} /></div>
        </div>
        <div className="lg:col-span-5">
          <h2 className="display text-[1.8rem]">League leaders</h2>
          <div className="mt-3 grid grid-cols-1 gap-6 sm:grid-cols-3">
            {(["pts", "reb", "ast"] as const).map((k) => (
              <div key={k}>
                <div className="label mb-1 text-muted">{k === "pts" ? "Points" : k === "reb" ? "Rebounds" : "Assists"} per game</div>
                <ol className="space-y-1 text-[0.92rem]">
                  {leaders(L, st, k).map((x) => (
                    <li key={x.stint.id} className="flex justify-between gap-2 border-b border-rule pb-0.5">
                      <span className="truncate">{x.stint.player.name.split(" ").slice(-1)[0]} <span className="text-[0.75rem] text-muted">{nickname(L, x.team)}</span></span>
                      <span className="num">{fmt.one(x.value)}</span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </div>
        <div className="lg:col-span-3">
          <h2 className="display text-[1.8rem]">Champions</h2>
          <Champions L={L} season={st.season} />
        </div>
      </section>
    </div>
  );
}

function Champions({ L, season }: { L: LeagueT; season: number }) {
  const list = useMemo(() => pastChampions(L, season), [L, season]);
  if (!list.length) return <p className="mt-3 italic text-muted">Season {season} will crown the first champion.</p>;
  return (
    <ol className="mt-3 space-y-1.5">
      {[...list].reverse().map((c) => (
        <li key={c.season} className="flex items-baseline justify-between gap-2 border-b border-rule pb-1">
          <span className="label text-[0.65rem] text-muted">S{c.season}</span>
          <TeamTag L={L} id={c.champion} size="sm" />
          <span className="num text-xs text-muted">{Math.max(...c.finals)}–{Math.min(...c.finals)} {nickname(L, c.runnerUp)}</span>
        </li>
      ))}
    </ol>
  );
}

function Bracket({ L, st }: { L: LeagueT; st: SeasonState }) {
  const rounds = Array.from({ length: PLAYOFF_ROUNDS }, (_, r) => st.series.filter((s) => s.round === r));
  const card = (s: Series) => (
    <div key={s.id} className="border border-ink bg-sheet text-[0.92rem]">
      {[[s.high, s.highSeed, s.wins[0]], [s.low, s.lowSeed, s.wins[1]]].map(([id, seed, w]) => (
        <div key={id as string} className={`flex items-center justify-between gap-2 border-b border-rule px-2 py-1 last:border-b-0 ${s.winner && s.winner !== id ? "text-muted" : ""}`}>
          <span className="flex items-center gap-1.5"><span className="num text-[0.65rem] opacity-60">{seed}</span><TeamTag L={L} id={id as string} size="sm" /></span>
          <span className="num">{w}</span>
        </div>
      ))}
    </div>
  );
  return (
    <section className="rule-heavy mt-10 pt-6">
      <h2 className="display text-[1.8rem]">Playoffs</h2>
      <div className="mt-4 overflow-x-auto">
        <div className="grid min-w-[48rem] grid-cols-4 gap-6">
          {rounds.map((ss, r) => (
            <div key={r} className="flex flex-col justify-around gap-3">
              <div className="label text-muted">{ROUND_NAMES[r]}</div>
              {ss.length ? ss.map(card) : <div className="italic text-muted">To be decided</div>}
            </div>
          ))}
        </div>
      </div>
      {st.champion && (
        <p className="display mt-6 text-[1.6rem]">
          Champions: <TeamTag L={L} id={st.champion} size="lg" />
        </p>
      )}
    </section>
  );
}

function TeamView({ L, id, st }: { L: LeagueT; id: string; st: SeasonState }) {
  const t = L.teamById.get(id)!;
  const roster = L.rosters.get(id)!;
  const rec = st.records.get(id)!;
  const row = rankConference(L, st.records, t.conf).find((r) => r.id === id)!;
  const games = st.days.flat().filter((x) => x.home === id || x.away === id);
  const future = st.daysPlayed < REG_DAYS
    ? regularSchedule(L, st.season).slice(st.daysPlayed, st.daysPlayed + 6).map((d) => d.find((x) => x.home === id || x.away === id)!)
    : [];
  const share = encodeRoster({
    v: 1, c: null, o: "greatness", n: roster.length, ids: roster.map((s) => s.id), name: `All-Time ${nickname(L, id)}`,
    r: { candidate: [{ kind: "franchise", ids: [id] }], roster: [{ kind: "uniquePlayer" }], prefer: [] },
  });
  const series = st.series.filter((s) => s.high === id || s.low === id);
  return (
    <div className="pt-10">
      <Link href="/league" className="label text-[0.7rem] text-muted hover:text-ink">← The All-Time League</Link>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="kicker">{t.conf}ern Conference · {t.div}</div>
          <h1 className="display mt-2 text-[2.6rem] md:text-[3.8rem]" style={{ textDecoration: `underline ${t.c1}`, textUnderlineOffset: 10, textDecorationThickness: 4 }}>
            All-Time {t.name}
          </h1>
          <div className="label mt-3 text-muted">
            {phaseText(st)} · {rec.w}–{rec.l} · {row.seed}{row.seed === 1 ? "st" : row.seed === 2 ? "nd" : row.seed === 3 ? "rd" : "th"} in the {t.conf} · streak {row.streak} · home court: {eraName(t.homeEra).toLowerCase()} rules
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/lab?s=${share}`} className="label bg-ink px-3 py-2 text-[0.72rem] text-paper hover:bg-accent">Open roster in the Lab</Link>
          <Link href={`/arena?as=${share}`} className="label border border-ink px-3 py-2 text-[0.72rem] hover:bg-wood">Compare in the Arena</Link>
        </div>
      </div>

      <section className="rule-heavy mt-8 grid grid-cols-1 gap-10 pt-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <h2 className="display text-[1.7rem]">Roster</h2>
          <div className="overflow-x-auto">
            <table className="mt-3 w-full min-w-[32rem] text-[0.92rem]">
              <thead>
                <tr className="label border-b border-ink text-left text-[0.58rem] text-muted">
                  <th className="py-1 font-normal">Player</th>
                  <th className="py-1 font-normal">Season</th>
                  <th className="py-1 text-right font-normal">GRT</th>
                  <th className="py-1 text-right font-normal">GP</th>
                  <th className="py-1 text-right font-normal">MIN</th>
                  <th className="py-1 text-right font-normal">PTS</th>
                  <th className="py-1 text-right font-normal">REB</th>
                  <th className="py-1 text-right font-normal">AST</th>
                </tr>
              </thead>
              <tbody>
                {roster.map((s, i) => {
                  const b = st.box.get(s.id);
                  const pg = (v: number) => (b && b.gp ? fmt.one(v / b.gp) : "—");
                  return (
                    <tr key={s.id} className={`border-b border-rule ${i === 4 ? "border-b-ink" : ""}`}>
                      <td className="py-1.5"><Link href={`/time-machine?p=${s.pid}`} className="hover:underline">{s.player.name}</Link> <span className="label text-[0.58rem] text-muted">{s.pos ?? ""}</span></td>
                      <td className="num py-1.5 text-muted">{seasonLabel(s.season)}</td>
                      <td className="num py-1.5 text-right">{s.A.grt ?? "—"}</td>
                      <td className="num py-1.5 text-right text-muted">{b?.gp ?? 0}</td>
                      <td className="num py-1.5 text-right text-muted">{pg(b?.min ?? 0)}</td>
                      <td className="num py-1.5 text-right">{pg(b?.pts ?? 0)}</td>
                      <td className="num py-1.5 text-right">{pg(b?.reb ?? 0)}</td>
                      <td className="num py-1.5 text-right">{pg(b?.ast ?? 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-2 text-[0.82rem] italic text-muted">Regular-season simulated averages. Starters above the line; the last two reserves only play when the rotation needs them.</div>
        </div>
        <div className="lg:col-span-5">
          <h2 className="display text-[1.7rem]">Record by era</h2>
          <table className="mt-3 w-full text-[0.95rem]">
            <tbody>
              {Object.entries(rec.byEra).map(([era, [w, l]]) => (
                <tr key={era} className="border-b border-rule">
                  <td className="py-1.5">{eraName(era)}{era === t.homeEra && <span className="label ml-2 text-[0.58rem] text-muted">home</span>}</td>
                  <td className="num py-1.5 text-right">{w}–{l}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {series.length > 0 && (
            <>
              <h3 className="label mt-6 text-muted">Playoffs</h3>
              <ul className="mt-1 space-y-1">
                {series.map((s) => <li key={s.id} className="text-[0.95rem]">{ROUND_NAMES[s.round]} vs {nickname(L, s.high === id ? s.low : s.high)}: {seriesLine(L, s)}</li>)}
              </ul>
            </>
          )}
        </div>
      </section>

      <section className="rule-heavy mt-10 pt-6">
        <h2 className="display text-[1.7rem]">Results</h2>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {games.slice(-8).reverse().map((x) => <FinalCard key={x.id} L={L} g={x} />)}
          {!games.length && <p className="italic text-muted">No games played yet this season.</p>}
        </div>
        {future.length > 0 && (
          <>
            <h3 className="label mt-6 text-muted">Coming up</h3>
            <div className="mt-2 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
              {future.map((x) => <UpcomingCard key={x.id} L={L} home={x.home} away={x.away} era={x.era} label={`Day ${x.day + 1}`} />)}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function GameView({ L, id, current }: { L: LeagueT; id: string; current: SeasonState }) {
  const [season, day] = id.split("-").map(Number);
  // only games that are already final may be shown: never compute the future
  const final = season < current.season || (season === current.season && day < current.daysPlayed);
  const st = final ? (season === current.season ? current : seasonState(L, season, SEASON_DAYS)) : null;
  const game = st ? findGame(st, id) : null;
  return (
    <div className="pt-10">
      <Link href="/league" className="label text-[0.7rem] text-muted hover:text-ink">← The All-Time League</Link>
      {!game ? (
        <p className="mt-10 text-[1.2rem] italic text-muted">That game hasn&apos;t been played yet, or doesn&apos;t exist.</p>
      ) : (
        <>
          <div className="kicker mt-3">
            Season {season} · {game.playoff ? `${ROUND_NAMES[game.playoff.round]}, Game ${game.playoff.game}` : `Day ${day + 1}`}
          </div>
          <h1 className="display mt-2 flex flex-wrap items-baseline gap-x-4 text-[2.4rem] md:text-[3.4rem]">
            <span>{nickname(L, game.away)} {game.awayScore}</span>
            <span className="text-muted">at</span>
            <span>{nickname(L, game.home)} {game.homeScore}</span>
          </h1>
          <div className="mt-6"><BoxScore L={L} g={game} /></div>
        </>
      )}
    </div>
  );
}
