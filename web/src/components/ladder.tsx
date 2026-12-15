"use client";
// The Ladder on screen: this browser's team, the rungs around it, and its games (lib/ladder.ts, lib/useLadder.ts).
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  CALLS_PER_DAY, RECORD_LABEL, SCHEDULED_PER_DAY, bookOf, rankOfIndex, replayGame, type LadderEntry, type LadderState, type RecordKey,
} from "@/lib/ladder";
import { story } from "@/lib/story";
import { seasonLabel } from "@/lib/types";
import { CountUp, fmt } from "./ui";
import { GUEST_ID, nickname, type League } from "@/lib/league";
import type { LeagueTeam } from "@/lib/leagueDef";
import type { useLadder } from "@/lib/useLadder";
import { FlowThumb, GameStage } from "./game";
import { Countdown, TeamTag, tipText } from "./league";

type Ladder = ReturnType<typeof useLadder>;

export const LADDER_LABEL = "Ladder game";
const dayText = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const moved = (e: LadderEntry) => (e.to < e.from ? `up ${e.from - e.to} to No. ${e.to}` : e.to > e.from ? `down ${e.to - e.from} to No. ${e.to}` : `still No. ${e.to}`);

/** "Won 112–104 at the ’86 Celtics · up 14 to No. 398" */
export function ResultLine({ base, e }: { base: League; e: LadderEntry }) {
  return (
    <span>
      <span className={e.won ? "font-semibold text-ok" : "font-semibold text-bad"}>{e.won ? "Won" : "Lost"}</span>{" "}
      <span className="num">{e.us}–{e.them}</span> {e.home ? "at home to" : "away to"} the {nickname(base, e.opp)}
      <span className="text-muted"> · {moved(e)}</span>
    </span>
  );
}

/** First visit: there is no team yet. */
export function StartTeam({ total, compact = false }: { total: number | null; compact?: boolean }) {
  // under the live game on Home: one line and a way in
  if (compact) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border border-ink bg-sheet px-5 py-4">
        <p className="min-w-0 text-[1.05rem] leading-snug text-ink-2">
          <span className="display mr-2 text-[1.35rem] text-ink">Build a team. Climb past every team in history.</span>
          Twelve player-seasons, the bottom rung{total ? ` of ${total}` : ""}, {SCHEDULED_PER_DAY} games a day.
        </p>
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          <Link href="/lab" className="label bg-ink px-4 py-2.5 text-[0.8rem] text-paper hover:bg-accent">Build your team →</Link>
          <Link href="/ladder" className="label text-[0.75rem] text-accent hover:underline">See the ladder</Link>
        </div>
      </div>
    );
  }
  return (
    <div className="border border-ink bg-sheet p-5 md:p-7">
      <div className="kicker">The Ladder</div>
      <h1 className="display mt-2 text-[2.2rem] leading-[1.02] md:text-[3rem]">Build a team. Climb past every team in history.</h1>
      <p className="mt-3 max-w-2xl text-[1.08rem] leading-snug text-ink-2">
        Pick twelve player-seasons and they become your team. It starts on the bottom rung{total ? ` of ${total}` : ""}, plays {SCHEDULED_PER_DAY} scheduled
        games a day whether you are here or not, and you can call out {CALLS_PER_DAY} more teams a day yourself. Beat a team above you and you take its rung.
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Link href="/lab" className="label bg-ink px-4 py-2.5 text-[0.8rem] text-paper hover:bg-accent">Build your team in the Lab →</Link>
        <Link href="/ladder" className="label border border-ink px-4 py-2.5 text-[0.8rem] hover:bg-wood">See the ladder</Link>
      </div>
    </div>
  );
}

/** The team at a glance: rank, record, the game on the floor or the last result, and what comes next. */
export function TeamPanel({ ladder, base, now, onLadder = false }: { ladder: Ladder; base: League; now: number; onLadder?: boolean }) {
  const { team, GL, order, live, upcoming, rank, total } = ladder;
  const index = useMemo(() => new Map((order ?? []).map((t, i) => [t.id, i])), [order]);
  if (!team || !GL || !order || rank == null || total == null) return null;
  const last = team.log[team.log.length - 1] ?? null;
  const opp = upcoming ? (upcoming.home === GUEST_ID ? upcoming.away : upcoming.home) : null;
  const streak = team.streak > 1 ? `W${team.streak}` : team.streak < -1 ? `L${-team.streak}` : null;
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div className="min-w-0">
          <div className="kicker">Your team · The Ladder</div>
          <h1 className="display mt-2 text-[2.2rem] leading-[1.02] md:text-[3.2rem]">{team.name}</h1>
        </div>
        <dl className="flex gap-7 text-right">
          <div>
            <dt className="label text-[0.68rem] text-muted">Rank</dt>
            <dd className="num text-[2.2rem] leading-none">{rank}</dd>
            <dd className="label mt-1 text-[0.68rem] text-muted">of {total}</dd>
          </div>
          <div>
            <dt className="label text-[0.68rem] text-muted">Record</dt>
            <dd className="num text-[2.2rem] leading-none">{team.w}–{team.l}</dd>
            <dd className="label mt-1 text-[0.68rem] text-muted">{streak ? `${streak} · ` : ""}best No. {Math.min(team.best, rank)}</dd>
          </div>
        </dl>
      </div>

      {live ? (
        <div className="mt-5">
          <GameStage key={live.id} L={GL} g={live} now={now} own={{ label: LADDER_LABEL, href: `/ladder?g=${live.id}` }} />
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-x-10 gap-y-4 border-t border-ink pt-4 md:grid-cols-2">
          <div>
            <div className="label text-[0.68rem] text-muted">Last game{last ? ` · ${dayText(last.t)}` : ""}</div>
            {last ? (
              <p className="mt-1 text-[1.05rem] leading-snug">
                <ResultLine base={base} e={last} />{" "}
                <Link href={`/ladder?g=${last.id}`} className="label ml-1 text-[0.68rem] text-accent hover:underline">Replay →</Link>
              </p>
            ) : (
              <p className="mt-1 text-[1.05rem] italic leading-snug text-muted">No games yet. The first one is on the timetable.</p>
            )}
          </div>
          <div>
            <div className="label text-[0.68rem] text-muted">Next game · {upcoming ? tipText(upcoming.tip) : ""}</div>
            {upcoming && opp && (
              <p className="mt-1 text-[1.05rem] leading-snug">
                {upcoming.home === GUEST_ID ? "At home to" : "Away to"} the {nickname(base, opp)}
                <span className="text-muted"> (No. {rankOfIndex(index.get(opp) ?? 0, team.pos)})</span> in <Countdown to={upcoming.tip} now={now} />
              </p>
            )}
          </div>
        </div>
      )}

      <TeamActions ladder={ladder} onLadder={onLadder} />
    </div>
  );
}

/** What can be done with the team from here: call a game, see the ladder, change the roster. */
function TeamActions({ ladder, onLadder = false }: { ladder: Ladder; onLadder?: boolean }) {
  const { team, live } = ladder;
  if (!team) return null;
  return (
    <div className="mt-5 flex flex-wrap items-center gap-3">
      {ladder.options.length > 0 && (
        <Link href="/ladder#call" className={`label px-3 py-2 text-[0.75rem] ${ladder.callsLeft > 0 && !live ? "bg-ink text-paper hover:bg-accent" : "border border-rule text-muted"}`}>
          Call a game · {ladder.callsLeft} left today
        </Link>
      )}
      {!onLadder && <Link href="/ladder" className="label border border-ink px-3 py-2 text-[0.75rem] hover:bg-wood">The ladder &amp; your games →</Link>}
      <Link href={`/lab?s=${team.rosters[team.cur]}&team=1`} className="label border border-ink px-3 py-2 text-[0.75rem] hover:bg-wood">Change the roster</Link>
    </div>
  );
}

const REPORT_MAX = 5;
const sinceText = (since: number, now: number) =>
  now - since < 20 * 3_600_000 ? tipText(since) : new Date(since).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });

/** Home for a returning team: what it did while this browser was away, each game with its margin line and its story. */
export function MorningReport({ ladder, base, now, fresh, since }: { ladder: Ladder; base: League; now: number; fresh: LadderEntry[]; since: number }) {
  const { team, order, upcoming, rank, total } = ladder;
  const index = useMemo(() => new Map((order ?? []).map((t, i) => [t.id, i])), [order]);
  const shown = useMemo(() => fresh.slice(-REPORT_MAX).reverse(), [fresh]);
  // each game again with the roster that played it, for its margin line and its story
  const games = useMemo(
    () => new Map(team ? shown.map((e) => [e.id, replayGame(base, team, e)] as const) : []),
    [base, team?.rosters, shown], // eslint-disable-line react-hooks/exhaustive-deps
  );
  if (!team || rank == null || total == null || !fresh.length) return null;
  const was = fresh[0].from;
  const w = fresh.filter((e) => e.won).length;
  const l = fresh.length - w;
  const opp = upcoming ? (upcoming.home === GUEST_ID ? upcoming.away : upcoming.home) : null;
  const move = rank < was ? `up ${was - rank} ${was - rank === 1 ? "rung" : "rungs"} to No. ${rank}` : rank > was ? `down ${rank - was} ${rank - was === 1 ? "rung" : "rungs"} to No. ${rank}` : `still No. ${rank}`;
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div className="min-w-0">
          <div className="kicker">{team.name} · since you left, {sinceText(since, now)}</div>
          <h1 className="display mt-2 text-[2.2rem] leading-[1.02] md:text-[3.2rem]">
            {w}–{l} while you were away, <span className={rank < was ? "text-ok" : rank > was ? "text-bad" : ""}>{move}</span>.
          </h1>
        </div>
        <dl className="flex gap-7 text-right">
          <div>
            <dt className="label text-[0.68rem] text-muted">Rank</dt>
            <dd className="num text-[2.2rem] leading-none"><CountUp key={`${was}-${rank}`} from={was} to={rank} ms={1400} /></dd>
            <dd className="label mt-1 text-[0.68rem] text-muted">was {was} · of {total}</dd>
          </div>
          <div>
            <dt className="label text-[0.68rem] text-muted">Record</dt>
            <dd className="num text-[2.2rem] leading-none">{team.w}–{team.l}</dd>
            <dd className="label mt-1 text-[0.68rem] text-muted">best No. {Math.min(team.best, rank)}</dd>
          </div>
        </dl>
      </div>

      <ol className="mt-5 border-t border-ink">
        {shown.map((e, i) => {
          const played = games.get(e.id);
          const st = played ? story(played.GL, played.g) : null;
          return (
            <li key={e.id} className="land grid grid-cols-[auto_1fr_auto] items-center gap-x-5 gap-y-1 border-b border-rule py-3 md:grid-cols-[10.5rem_1fr_13rem_auto]" style={{ animationDelay: `${150 + i * 110}ms` }}>
              <div className="flex items-baseline gap-2.5">
                <span className={`label w-8 text-[0.72rem] ${e.won ? "text-ok" : "text-bad"}`}>{e.won ? "Won" : "Lost"}</span>
                <span className="num text-[1.5rem] leading-none"><CountUp to={e.us} from={Math.max(0, e.us - 30)} />–<CountUp to={e.them} from={Math.max(0, e.them - 30)} /></span>
              </div>
              <div className="min-w-0">
                {st && <p className="display text-[1.12rem] leading-[1.15]">{st.headline}.</p>}
                <p className="mt-0.5 text-[0.9rem] text-muted">
                  {e.home ? "At home to" : "Away to"} the {nickname(base, e.opp)} · {moved(e)} · {dayText(e.t)}, {tipText(e.t)}
                  {e.kind === "called" && " · called"}
                  {e.rec?.length ? <span className="label ml-2 bg-accent px-1 py-px text-[0.68rem] text-paper" title={e.rec.map((k) => RECORD_LABEL[k]).join(", ")}>team record</span> : null}
                </p>
              </div>
              {played ? <FlowThumb L={played.GL} g={played.g} className="hidden h-10 w-full border border-rule md:block" /> : <span className="hidden md:block" />}
              <Link href={`/ladder?g=${e.id}`} className="label text-[0.7rem] text-accent hover:underline">Replay →</Link>
            </li>
          );
        })}
      </ol>
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1 text-[1rem]">
        {upcoming && opp ? (
          <p>
            <span className="label mr-2 text-[0.68rem] text-muted">Next · {tipText(upcoming.tip)}</span>
            {upcoming.home === GUEST_ID ? "At home to" : "Away to"} the {nickname(base, opp)}
            <span className="text-muted"> (No. {rankOfIndex(index.get(opp) ?? 0, team.pos)})</span> in <Countdown to={upcoming.tip} now={now} />
          </p>
        ) : <span />}
        {fresh.length > shown.length && <Link href="/ladder" className="label text-[0.7rem] text-accent hover:underline">and {fresh.length - shown.length} earlier {fresh.length - shown.length === 1 ? "game" : "games"} →</Link>}
      </div>
      <TeamActions ladder={ladder} />
    </div>
  );
}

/** What the home page opens on: the team, the invitation to start one, or a roster that can no longer be read. */
export function LadderHome({ ladder, base, now, since }: { ladder: Ladder; base: League; now: number; since: number | null }) {
  // games that finished since the last visit are the lead; a game on the floor now outranks them
  const log = ladder.team?.log;
  const fresh = useMemo(() => (log && since != null ? log.filter((e) => e.t > since) : []), [log, since]);
  if (!ladder.hasTeam) return <StartTeam total={ladder.total} compact />;
  if (!ladder.GL) {
    return (
      <p className="max-w-2xl text-[1.05rem] italic text-muted">
        Your team&apos;s roster can no longer be read with the current data. <Link href="/lab" className="underline">Build it again in the Lab</Link>; your rank and record are kept.
      </p>
    );
  }
  if (fresh.length && !ladder.live) return <MorningReport ladder={ladder} base={base} now={now} fresh={fresh} since={since!} />;
  return <TeamPanel ladder={ladder} base={base} now={now} />;
}

/** The rungs: the top of the ladder and the stretch around the viewer's team, or all of them. */
export function Standings({ base, order, team }: { base: League; order: LeagueTeam[]; team: LadderState | null }) {
  const [all, setAll] = useState(false);
  const pos = team ? team.pos : Infinity;
  const rows = useMemo(() => {
    const list: { rank: number; t: LeagueTeam | null }[] = order.map((t, i) => ({ rank: rankOfIndex(i, pos), t }));
    if (team) list.splice(team.pos, 0, { rank: team.pos + 1, t: null });
    return list;
  }, [order, team, pos]);
  const near = (rank: number) => rank <= 5 || (team ? Math.abs(rank - (team.pos + 1)) <= 6 : rank <= 15);
  const shown = all ? rows : rows.filter((r) => near(r.rank));
  return (
    <div>
      <table className="w-full text-[0.98rem]">
        <thead>
          <tr className="label border-b border-ink text-left text-[0.68rem] text-muted">
            <th className="w-14 py-1 font-normal">Rank</th>
            <th className="py-1 font-normal">Team</th>
            <th className="py-1 text-right font-normal">Rating</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={r.t?.id ?? "you"} className={`border-b border-rule ${i > 0 && r.rank - shown[i - 1].rank > 1 ? "border-t-2 border-t-ink" : ""} ${r.t ? "" : "bg-sheet"}`}>
              <td className="num py-1.5">{r.rank}</td>
              <td className="py-1.5">
                {r.t ? <TeamTag L={base} id={r.t.id} size="sm" /> : <span className="display text-[0.95rem] leading-none text-accent">{team!.name} <span className="label ml-1 text-[0.68rem]">your team</span></span>}
              </td>
              <td className="num py-1.5 text-right text-muted">{r.t ? r.t.rating.toFixed(1) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" onClick={() => setAll(!all)} className="label mt-3 text-[0.68rem] text-accent hover:underline">
        {all ? "Show only the top and the rungs near you" : `Show all ${rows.length} rungs`}
      </button>
    </div>
  );
}

/** The team's games, newest first. */
export function GameLog({ base, team, limit = 30 }: { base: League; team: LadderState; limit?: number }) {
  const games = [...team.log].reverse().slice(0, limit);
  if (!games.length) return <p className="italic text-muted">No games played yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[30rem] text-[0.95rem]">
        <tbody>
          {games.map((e) => (
            <tr key={e.id} className="border-b border-rule align-baseline">
              <td className="label w-28 py-1.5 text-[0.68rem] text-muted">{dayText(e.t)} · {tipText(e.t)}</td>
              <td className="py-1.5"><ResultLine base={base} e={e} />{e.kind === "called" && <span className="label ml-2 text-[0.68rem] text-muted">called</span>}{e.rec?.length ? <span className="label ml-2 bg-accent px-1 py-px text-[0.68rem] text-paper" title={e.rec.map((k) => RECORD_LABEL[k]).join(", ")}>team record</span> : null}</td>
              <td className="py-1.5 text-right"><Link href={`/ladder?g=${e.id}`} className="label text-[0.68rem] text-accent hover:underline">Replay →</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const RECORD_ORDER: RecordKey[] = ["pts", "reb", "ast", "tpm", "team", "margin", "upset"];
const markValue = (k: RecordKey, v: number) => (k === "margin" ? `+${v}` : k === "upset" ? `${v} ${v === 1 ? "rung" : "rungs"}` : String(v));

/** The team's record book: single-game bests, its longest run, and what every player has done in its games. */
export function RecordBook({ base, team }: { base: League; team: LadderState }) {
  const book = bookOf(team);
  const inLog = useMemo(() => new Set(team.log.map((e) => e.id)), [team.log]);
  const careers = useMemo(
    () => Object.entries(book.careers).map(([id, c]) => ({ s: base.U.stintById.get(id), c })).filter((x) => x.s && x.c[0] > 0).sort((a, b) => b.c[1] - a.c[1] || b.c[0] - a.c[0]).slice(0, 10),
    [book, base],
  );
  const set = RECORD_ORDER.filter((k) => book.marks[k]);
  if (!set.length) return <p className="italic text-muted">The book opens with the team&apos;s first game.</p>;
  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
      <div className="lg:col-span-6">
        <table className="w-full text-[0.95rem]">
          <tbody>
            {set.map((k) => {
              const m = book.marks[k]!;
              const who = m.who ? base.U.stintById.get(m.who) : null;
              return (
                <tr key={k} className="border-b border-rule align-baseline">
                  <td className="label w-40 py-2 text-[0.68rem] text-muted">{RECORD_LABEL[k]}</td>
                  <td className="num w-32 whitespace-nowrap py-2 text-[1.25rem] leading-none">{markValue(k, m.v)}</td>
                  <td className="py-2">
                    {who && <span className="font-semibold">{who.player.name} <span className="num text-[0.7rem] font-normal text-muted">{seasonLabel(who.season)}</span> </span>}
                    <span className="text-muted">v the {nickname(base, m.opp)}, {dayText(m.t)}</span>
                    {inLog.has(m.game) && <Link href={`/ladder?g=${m.game}`} className="label ml-2 text-[0.68rem] text-accent hover:underline">Replay →</Link>}
                  </td>
                </tr>
              );
            })}
            <tr className="border-b border-rule align-baseline">
              <td className="label py-2 text-[0.68rem] text-muted">Longest winning run</td>
              <td className="num py-2 text-[1.25rem] leading-none">{book.longest}</td>
              <td className="py-2 text-muted">{book.longest === 1 ? "game" : "games"}{team.streak > 0 && team.streak === book.longest ? ", and still going" : ""}</td>
            </tr>
            <tr className="border-b border-rule align-baseline">
              <td className="label py-2 text-[0.68rem] text-muted">Highest rung held</td>
              <td className="num py-2 text-[1.25rem] leading-none">{team.best}</td>
              <td className="py-2 text-muted">now No. {team.pos + 1}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="lg:col-span-6">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[26rem] text-[0.92rem]">
            <thead>
              <tr className="label border-b border-ink text-left text-[0.68rem] text-muted">
                <th className="py-1 font-normal">In your team&apos;s games</th>
                {["GP", "PTS", "PPG", "RPG", "APG", "3PM"].map((h) => <th key={h} className="py-1 text-right font-normal">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {careers.map(({ s, c }) => (
                <tr key={s!.id} className="border-b border-rule">
                  <td className="py-1.5">{s!.player.name} <span className="num text-[0.7rem] text-muted">{seasonLabel(s!.season)}</span></td>
                  <td className="num py-1.5 text-right text-muted">{c[0]}</td>
                  <td className="num py-1.5 text-right font-semibold">{c[1]}</td>
                  <td className="num py-1.5 text-right">{fmt.one(c[1] / c[0])}</td>
                  <td className="num py-1.5 text-right">{fmt.one(c[2] / c[0])}</td>
                  <td className="num py-1.5 text-right">{fmt.one(c[3] / c[0])}</td>
                  <td className="num py-1.5 text-right text-muted">{c[4]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[0.82rem] italic text-muted">The ten leading scorers, across every roster the team has used.</p>
      </div>
    </div>
  );
}
