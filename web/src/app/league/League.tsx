"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import {
  HISTORY_DAYS, ROUND_GAME, ROUND_NAMES, champions, championAt, cup, cupNumber, cupRecords, findGame, finish, matchupKnown, nickname, standing, statusOf,
  teamBox, teamGames, wildcardSlot, type League as LeagueT, type Tournament,
  powerOf, powerText,
} from "@/lib/league";
import { cupOdds, oddsText } from "@/lib/odds";
import { ladderOrder, rankOfIndex } from "@/lib/ladder";
import { rosterFromShare } from "@/lib/resolveSlots";
import { useLadder } from "@/lib/useLadder";
import { useLeague, type Wildcard } from "@/lib/useLeague";
import { seasonLabel } from "@/lib/types";
import { Loading } from "@/components/ui";
import { Bracket, GameCard } from "@/components/bracket";
import { GameStage } from "@/components/game";
import { Countdown, FinalNote, SimLabel, TeamTag, eraName, tipText } from "@/components/league";
import { LineupCourt } from "@/components/Court";
import { KIND_LABEL, TeamFacts, Versus, labLink } from "@/components/team";
import { NumbersTable, PlayerCard, ScoutingReport } from "@/components/scout";
import { ScoutSheet } from "@/components/scoutsheet";
import { useTeamArt } from "@/lib/art";
import { ordinal, scoutTeam } from "@/lib/scout";
import { TIERS } from "@/components/climb";

export function League() {
  const { L, base, now, day, T, wildcard, setEntry, leagueError, retryLeague } = useLeague();
  const params = useSearchParams();
  const team = params.get("t");
  const gameId = params.get("g");
  const enter = params.get("enter");
  if (!L || !base || now == null || day == null || !T) return <Loading what="the cup" failed={{ error: leagueError, retry: retryLeague }} />;
  if (enter) return <EnterView base={base} now={now} share={enter} setEntry={setEntry} />;
  if (gameId) return <GameView L={L} id={gameId} now={now} today={T} />;
  if (team && L.teamById.has(team)) return <TeamView L={L} base={base} id={team} T={T} now={now} />;

  // any cup in recent history: ?d=
  const asked = params.get("d") == null ? NaN : Number(params.get("d"));
  const shown = Number.isInteger(asked) && asked >= Math.max(0, day - HISTORY_DAYS) && asked < day ? asked : day;
  return (
    <>
      {shown === day && wildcard && <WildcardBanner L={L} T={T} now={now} name={wildcard.name} leave={() => setEntry(null)} />}
      <CupView L={shown === day ? L : base} T={shown === day ? T : cup(base, shown)} now={now} today={day} />
    </>
  );
}

/** Shown wherever this browser's private copy of the cup is on screen. */
export function WildcardBanner({ L, T, now, name, leave }: { L: LeagueT; T: Tournament; now: number; name: string; leave: () => void }) {
  const id = T.wildcard!.id;
  const s = standing(T, id, now);
  const nextGame = teamGames(T, id, now).find((g) => g.end > now);
  return (
    <div className="mt-6 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-l-4 border-accent-2 bg-sheet px-4 py-3">
      <p className="text-[1rem] leading-snug">
        <span className="font-semibold">Your bracket.</span> {name} is playing as the {T.wildcard!.seed} seed. Games on its path are yours alone;
        everyone else sees the cup without it.{" "}
        {s.state === "champion" ? "It won the cup."
          : s.state === "out" ? `It went out in the ${ROUND_NAMES[s.round].toLowerCase()} to the ${nickname(L, s.by!)}.`
          : nextGame ? <Link href={`/league?g=${nextGame.id}`} className="underline decoration-accent underline-offset-2">{statusOf(nextGame, now) === "live" ? "It is on the floor now." : `Its next game tips off at ${tipText(nextGame.tip)}.`}</Link>
          : `It is through to the ${ROUND_NAMES[s.round].toLowerCase()}; its opponent is not decided yet.`}
      </p>
      <button type="button" onClick={leave} className="label border border-ink px-3 py-1.5 text-[0.68rem] hover:bg-wood">Leave the cup</button>
    </div>
  );
}

/** Confirm entering a Lab roster (a share string) into a cup as this browser's wildcard. */
function EnterView({ base, now, share, setEntry }: { base: LeagueT; now: number; share: string; setEntry: (w: Wildcard | null) => void }) {
  const router = useRouter();
  const own = useMemo(() => rosterFromShare(base.U, share), [base, share]);
  const minute = Math.floor(now / 60_000);
  const slot = useMemo(() => wildcardSlot(base, minute * 60_000 + 60_000), [base, minute]); // a minute's grace before a tip-off
  const T = cup(base, slot.day);
  const seed = slot.seed ?? T.seeds.length;
  const first = T.games.find((g) => g.awaySeed === seed || g.homeSeed === seed);
  const today = slot.seed != null;
  if (!own || own.roster.length < 5) {
    return <p className="mt-16 max-w-xl text-[1.2rem] italic text-muted">That roster can&apos;t be entered: a team needs at least five players. <Link href="/lab" className="underline">Back to the Lab</Link></p>;
  }
  const away = first ? first.awaySeed === seed : false;
  const bench = own.roster.slice(5);
  return (
    <div className="pt-10">
      <Link href={`/lab?s=${share}`} className="label text-[0.7rem] text-muted hover:text-ink">← Back to the Lab</Link>
      <div className="mt-3 grid grid-cols-1 gap-x-12 gap-y-8 lg:grid-cols-12">
        <div className="lg:col-span-6">
          <div className="kicker">Enter the cup · {today ? "today" : "tomorrow"}</div>
          <h1 className="display mt-2 text-[2.2rem] leading-[1.02] md:text-[3.2rem]">{own.name} in {today ? "today's" : "tomorrow's"} {T.theme.title.replace(/^The /, "")}</h1>
          <p className="mt-4 text-[1.1rem] leading-relaxed text-ink-2">
            Your roster takes the place of the {seed} seed{first ? <>, the {nickname(base, away ? first.away : first.home)}</> : null}.
            {!today && " Today's first round is already over, so the entry is for the next cup."}
          </p>
          {first && (
            <div className="mt-6 border border-ink bg-sheet p-4">
              <div className="label flex items-baseline justify-between gap-3 text-[0.68rem] text-muted">
                <span>First game · {tipText(first.tip)}{today ? "" : " tomorrow"}</span>
                <span>{away ? "Away" : "At home"}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                <span className="flex items-baseline gap-3">
                  <span className="num text-[1.5rem] leading-none text-muted">{away ? first.homeSeed : first.awaySeed}</span>
                  <TeamTag L={base} id={away ? first.home : first.away} size="lg" />
                </span>
                <span className="text-right">
                  <span className="label block text-[0.68rem] text-muted">Tips off in</span>
                  <span className="display text-[1.6rem]"><Countdown to={first.tip} now={now} /></span>
                </span>
              </div>
              <p className="mt-2 text-[0.9rem] text-muted">The {away ? first.homeSeed : first.awaySeed} seed. Lose and you are out; win and the bracket is yours to follow.</p>
            </div>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" onClick={() => { setEntry({ day: slot.day, seed: slot.seed, share }); router.replace("/league"); }} className="label bg-ink px-5 py-3 text-[0.85rem] text-paper hover:bg-accent">
              Enter {today ? "today's" : "tomorrow's"} cup →
            </button>
            <Link href={`/lab?s=${share}`} className="label border border-ink px-5 py-3 text-[0.85rem] hover:bg-wood">Not now</Link>
          </div>
          <p className="mt-4 text-[0.92rem] leading-relaxed text-muted">
            This happens in this browser only. There is no server, so nobody else sees your team: its games are played for you, and if it
            wins, your bracket differs from everyone else&apos;s from that point on. Entering replaces any roster you entered before.
          </p>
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

function CupView({ L, T, now, today }: { L: LeagueT; T: Tournament; now: number; today: number }) {
  const champ = championAt(T, now);
  const played = T.games.filter((g) => g.end <= now).length;
  // each team's chance of winning the cup from here (lib/odds.ts): recomputed when a tie finishes
  const odds = useMemo(() => cupOdds(L, T, now), [L, T, played]); // eslint-disable-line react-hooks/exhaustive-deps
  // a field of 128 is a long way to scroll on a phone: the top seeds are shown and the rest opens on a tap
  const [wholeField, setWholeField] = useState(false);
  return (
    <div className="pt-6 md:pt-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="kicker">The Daily Cup · No. {cupNumber(T.day)}</div>
          <h1 className="display mt-2 text-[2.3rem] sm:text-[2.6rem] md:text-[3.8rem]">{T.theme.title}</h1>
          <p className="mt-2 max-w-2xl text-[1.05rem] text-ink-2">
            {T.theme.blurb} {T.seeds.length} teams, knocked out game by game until a champion is crowned.
          </p>
        </div>
        <div className="max-sm:w-full sm:text-right">
          <div className="label text-muted">{champ ? "Champions" : `${played} of ${T.games.length} games played`}</div>
          {!champ && T.day === today && <div className="mt-1 text-[0.95rem] text-ink-2"><FinalNote L={L} T={T} now={now} /></div>}
          {champ && <div className="mt-1"><TeamTag L={L} id={champ} size="lg" /></div>}
          <div className="mt-2 flex gap-4 max-sm:justify-between sm:justify-end">
            {T.day > Math.max(0, today - HISTORY_DAYS) && <Link href={`/league?d=${T.day - 1}`} className="label text-[0.7rem] text-accent hover:underline">← No. {cupNumber(T.day - 1)}</Link>}
            {T.day < today && <Link href={T.day + 1 === today ? "/league" : `/league?d=${T.day + 1}`} className="label text-[0.7rem] text-accent hover:underline">{T.day + 1 === today ? "Today's cup" : `No. ${cupNumber(T.day + 1)}`} →</Link>}
          </div>
        </div>
      </div>

      <section className="rule-heavy mt-8 pt-6">
        <Bracket key={T.day} L={L} T={T} now={now} />
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-[0.85rem] italic text-muted">
          <span>Each finished game shows its score-margin line. Click any game to watch it.</span>
          <SimLabel />
        </div>
      </section>

      <section className="rule-heavy mt-10 grid grid-cols-1 gap-10 pt-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <h2 className="display text-[1.8rem]">The field</h2>
          {/* one list flowed into columns: three is as many as fit a name like "1980s Trail Blazers" beside its status */}
          <ol className="mt-3 columns-1 gap-x-6 sm:columns-2 xl:columns-3">
            {T.seeds.map((id, i) => {
              const s = standing(T, id, now);
              return (
                <li key={id} className={`flex break-inside-avoid items-center justify-between gap-2 border-b border-rule py-1 ${i >= FIELD_SHORT && !wholeField ? "max-sm:hidden" : ""}`}>
                  <span className="flex min-w-0 items-center gap-2 whitespace-nowrap"><span className="num w-6 shrink-0 text-right text-xs text-muted">{i + 1}</span><TeamTag L={L} id={id} size="sm" /></span>
                  <span className={`label shrink-0 text-[0.68rem] ${s.state === "out" ? "text-muted" : "text-ink"}`}>
                    {s.state === "champion" ? "Champion" : s.state === "alive" ? `In · ${oddsText(odds.get(id)?.title ?? 0)}` : `Out · ${ROUND_NAMES[s.round].replace("Round of ", "R")}`}
                  </span>
                </li>
              );
            })}
          </ol>
          {T.seeds.length > FIELD_SHORT && (
            <button type="button" aria-expanded={wholeField} onClick={() => setWholeField(!wholeField)} className="label mt-3 w-full border border-ink px-4 py-2.5 text-[0.75rem] hover:bg-wood sm:hidden">
              {wholeField ? `Show the top ${FIELD_SHORT} seeds only` : `Show all ${T.seeds.length} teams`}
            </button>
          )}
        </div>
        <div className="lg:col-span-4">
          <h2 className="display text-[1.8rem]">Champions</h2>
          <Champions L={L} now={now} />
        </div>
      </section>

      <section className="rule-heavy mt-10 pt-6">
        <h2 className="display text-[1.8rem]">The record book</h2>
        <p className="mt-2 text-[0.92rem] text-muted">Single-game bests in every cup of the last two weeks.</p>
        <CupRecords L={L} now={now} />
      </section>
    </div>
  );
}

/** how many of the field a phone shows before the rest is asked for */
const FIELD_SHORT = 16;

const CUP_RECORDS = [
  ["pts", "Points in a game"], ["reb", "Rebounds in a game"], ["ast", "Assists in a game"], ["tpm", "Threes in a game"],
  ["team", "Team points in a game"], ["margin", "Biggest win"], ["upset", "Biggest upset"],
] as const;

function CupRecords({ L, now }: { L: LeagueT; now: number }) {
  const minute = Math.floor(now / 60_000); // a record can only fall on a final whistle
  const book = useMemo(() => cupRecords(L, minute * 60_000), [L, minute]);
  const rows = CUP_RECORDS.filter(([k]) => book[k]);
  if (!rows.length) return <p className="mt-3 italic text-muted">The book opens with the first finished game.</p>;
  return (
    <table className="mt-3 w-full max-w-4xl text-[0.95rem]">
      <tbody>
        {rows.map(([k, label]) => {
          const m = book[k]!;
          const who = m.who ? L.U.stintById.get(m.who) : null;
          return (
            <tr key={k} className="border-b border-rule align-baseline">
              <td className="label w-[5.5rem] py-2 pr-2 text-[0.68rem] text-muted sm:w-44">{label}</td>
              <td className="num whitespace-nowrap py-2 pr-3 text-[1.25rem] leading-none sm:w-32">{k === "margin" ? `+${m.v}` : k === "upset" ? `${m.v} seeds` : m.v}</td>
              <td className="py-2">
                {who && <span className="font-semibold">{who.player.name} <span className="num text-[0.7rem] font-normal text-muted">{seasonLabel(who.season)}</span>, </span>}
                the {nickname(L, m.team)} <span className="text-muted">v the {nickname(L, m.opp)}</span>
                {/* on a phone the link sits under the line it belongs to, not in a column of its own */}
                <Link href={`/league?g=${m.gameId}`} className="label mt-0.5 block text-[0.68rem] text-accent hover:underline sm:hidden">No. {cupNumber(m.day)} · game →</Link>
              </td>
              <td className="py-2 text-right max-sm:hidden">
                <Link href={`/league?g=${m.gameId}`} className="label text-[0.68rem] text-muted hover:text-accent">No. {cupNumber(m.day)} · game →</Link>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Champions({ L, now }: { L: LeagueT; now: number }) {
  const minute = Math.floor(now / 60_000); // a champion is only ever crowned on a game's final whistle
  const list = useMemo(() => champions(L, minute * 60_000), [L, minute]);
  if (!list.length) return <p className="mt-3 italic text-muted">The first cup will crown the first champion.</p>;
  return (
    <ol className="mt-3 space-y-2">
      {[...list].reverse().map((c) => (
        <li key={c.day} className="border-b border-rule pb-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <Link href={`/league?d=${c.day}`} className="label text-[0.68rem] text-muted hover:text-accent">No. {cupNumber(c.day)} · {c.theme.title}</Link>
            <Link href={`/league?g=${c.gameId}`} className="num text-xs text-muted hover:text-accent">{c.score[0]}–{c.score[1]}</Link>
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2">
            <TeamTag L={L} id={c.champion} size="sm" />
            <span className="truncate text-[0.8rem] text-muted">beat the {nickname(L, c.runnerUp)}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}

function TeamView({ L, base, id, T, now }: { L: LeagueT; base: LeagueT; id: string; T: Tournament; now: number }) {
  const router = useRouter();
  const t = L.teamById.get(id)!;
  const roster = L.rosters.get(id)!;
  // a team set as a feature (components/feature.tsx) says what it is in its own hero
  const feature = !!useTeamArt(id) && !!t.real;
  const inField = T.seedOf.has(id);
  const ladder = useLadder(base, now);
  const order = useMemo(() => ladderOrder(base), [base]);
  const rung = useMemo(() => order.findIndex((x) => x.id === id), [order, id]);
  const games = inField ? teamGames(T, id, now) : [];
  const s = inField ? standing(T, id, now) : null;
  const final = games.filter((g) => g.end <= now).length;
  const box = useMemo(() => (inField ? teamBox(T, id, now) : new Map()), [T, id, final, inField]); // eslint-disable-line react-hooks/exhaustive-deps
  // where it finished in the cups of the last two weeks
  const past = useMemo(
    () => Array.from({ length: Math.min(T.day, HISTORY_DAYS) }, (_, i) => cup(base, T.day - 1 - i)).filter((P) => P.seedOf.has(id)),
    [base, T.day, id],
  );
  const own = ladder.team ? ladder.team.pos + 1 : null;
  const total = order.length + (ladder.team ? 1 : 0);
  const where = !s ? null
    : s.state === "champion" ? "Champions of today's cup" : s.state === "alive" ? `Alive in the ${ROUND_NAMES[s.round].toLowerCase()} of today's cup` : `Out of today's cup in the ${ROUND_NAMES[s.round].toLowerCase()}, beaten by the ${nickname(L, s.by!)}`;
  const callOut = (idx: number) => { const g = ladder.call(idx); if (g) router.push(`/ladder?g=${g}&new=1`); };
  // a guest (the viewer's own wildcard) is not on the ladder, so it cannot be ranked against it
  const sc = useMemo(() => (t.guest || rung < 0 ? null : scoutTeam(base, order, id)), [base, order, id, rung, t.guest]);
  const rank = rung >= 0 ? rankOfIndex(rung, ladder.team ? ladder.team.pos : Infinity) : null;
  const tier = rank == null ? null : TIERS.find((x) => rank <= x.to) ?? TIERS[TIERS.length - 1];
  const rot = sc?.rotation ?? [];
  return (
    <div className="pt-6 md:pt-10">
      {/* a team is reached from the ladder, the bracket, a game: go back to wherever that was */}
      <button type="button" onClick={() => (window.history.length > 1 ? router.back() : router.push("/league"))} className="label text-[0.7rem] text-muted hover:text-ink">← Back</button>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          {!feature && <div className="kicker">{KIND_LABEL[t.kind]}</div>}
          <h1 className="display mt-2 text-[2.1rem] sm:text-[2.6rem] md:text-[3.8rem]" style={{ textDecoration: `underline ${t.c1}`, textUnderlineOffset: 10, textDecorationThickness: 4 }}>
            {t.name}
          </h1>
          {t.about && <p className="mt-3 max-w-[60ch] text-[1.02rem] leading-snug text-ink-2">{t.about}.</p>}
          <div className={`label mt-3 text-muted ${feature ? "hidden" : ""}`}>
            Strength {powerText(powerOf(L, t))}
            {rank != null && <> · <Link href="/ladder" className="hover:text-accent">No. {rank} of {total} on the ladder{tier ? `, ${tier.name.toLowerCase()}` : ""}</Link>{own != null && <span className="text-accent"> · your team is No. {own}</span>}</>}
            {" "}· home court: {eraName(t.homeEra).toLowerCase()} rules{where ? ` · ${where}` : ""}
          </div>
        </div>
        {!t.guest && <Link href={labLink(t, roster)} className="label border border-ink px-3 py-2 text-[0.72rem] hover:bg-wood">Open the roster in the Lab</Link>}
      </div>

      {!t.guest && <div className="mt-7"><TeamFacts L={L} id={id} /></div>}

      {/* on a phone the sheet runs to both edges of the screen, so its columns get the whole width */}
      {sc && <div className="-mx-4 mt-8 border-y border-rule sm:mx-0 sm:border-x"><ScoutSheet base={base} t={t} sc={sc} rung={rank} page /></div>}

      {sc && !feature && <ScoutingReport t={t} sc={sc} />}

      {sc && (
        <>
          <section className="rule-heavy mt-10 pt-6">
            <h2 className="display text-[1.7rem]">The starting five</h2>
            <div className="mt-4 grid grid-cols-1 gap-3 xl:grid-cols-2">
              {rot.slice(0, 5).map((r) => <PlayerCard key={r.s.id} t={t} r={r} cup={box.get(r.s.id)} />)}
            </div>
          </section>
          {rot.length > 5 && (
            <section className="rule-heavy mt-10 pt-6">
              <div className="flex flex-wrap items-baseline justify-between gap-x-6">
                <h2 className="display text-[1.7rem]">The bench</h2>
                <span className="label text-[0.68rem] text-muted">{sc.bench.rank != null ? `${ordinal(sc.bench.rank)} best second unit of ${sc.n}` : ""}</span>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {rot.slice(5).map((r) => <PlayerCard key={r.s.id} t={t} r={r} cup={box.get(r.s.id)} compact />)}
              </div>
            </section>
          )}
          <section className="rule-heavy mt-10 pt-6">
            <h2 className="display text-[1.7rem]">The numbers</h2>
            <NumbersTable rot={rot} box={box} />
          </section>
        </>
      )}

      <section className="rule-heavy mt-10 grid grid-cols-1 gap-10 pt-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          {!t.guest && (
            <>
              <h2 className="display text-[1.7rem]">Against your team</h2>
              <div className="mt-3"><Versus ladder={ladder} base={base} id={id} onCall={callOut} /></div>
            </>
          )}
        </div>
        <div className="lg:col-span-5">
          <h2 className="display text-[1.7rem]">In the cup</h2>
          {inField && <p className="mt-2 text-[0.98rem] text-ink-2">{T.theme.title}, seed {T.seedOf.get(id)}. {where}.</p>}
          {past.length === 0 ? <p className="mt-3 italic text-muted">{inField ? "Not in any earlier cup of the last two weeks." : "Not in today's field, or any cup of the last two weeks."}</p> : (
            <ol className="mt-3 border-t border-rule">
              {past.map((P) => {
                // every game of a past cup is over, so how it went can be told in full
                const lost = P.games.find((g) => g.loser === id);
                const wins = P.games.filter((g) => g.winner === id).length;
                const score = (g: (typeof P.games)[number]) => `${Math.max(g.homeScore, g.awayScore)}–${Math.min(g.homeScore, g.awayScore)}`;
                const final = P.games.find((g) => g.round === ROUND_NAMES.length - 1);
                return (
                  <li key={P.day} className="border-b border-rule py-2.5">
                    <div className="flex items-baseline justify-between gap-3">
                      <Link href={`/league?d=${P.day}`} className="label text-[0.68rem] text-muted hover:text-accent">No. {cupNumber(P.day)} · {P.theme.title} · seed {P.seedOf.get(id)}</Link>
                      <span className={`text-[0.98rem] ${P.champion === id ? "font-semibold text-accent" : ""}`}>{P.champion === id ? "Champions" : finish(P, id) === "Runner-up" ? "Runners-up" : `Out in the ${finish(P, id).toLowerCase()}`}</span>
                    </div>
                    <p className="mt-1 text-[0.95rem] leading-snug text-ink-2">
                      {wins > 0 && <>Won {wins} {wins === 1 ? "game" : "games"}{lost ? ", then " : ". "}</>}
                      {lost ? (
                        <>
                          {wins > 0 ? "lost" : "Lost"} {score(lost)} to the{" "}
                          <Link href={`/league?t=${encodeURIComponent(lost.winner)}`} className="underline decoration-rule underline-offset-4 hover:text-accent">{nickname(base, lost.winner)}</Link>
                          {" "}(seed {lost.winner === lost.home ? lost.homeSeed : lost.awaySeed}).{" "}
                          <Link href={`/league?g=${lost.id}`} className="label ml-1 text-[0.68rem] text-accent hover:underline">That game →</Link>
                        </>
                      ) : final && (
                        <>Beat the {nickname(base, final.loser)} {score(final)} in the final. <Link href={`/league?g=${final.id}`} className="label ml-1 text-[0.68rem] text-accent hover:underline">That game →</Link></>
                      )}
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </section>

      {inField && (
        <section className="rule-heavy mt-10 pt-6">
          <h2 className="display text-[1.7rem]">Today&apos;s games</h2>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[...games].reverse().map((g) => <GameCard key={g.id} L={L} g={g} now={now} />)}
            {!games.length && <p className="italic text-muted">A bye in the first round: its opponent is not decided yet.</p>}
          </div>
        </section>
      )}
      <div className="mt-8"><SimLabel /></div>
    </div>
  );
}

function GameView({ L, id, now, today }: { L: LeagueT; id: string; now: number; today: Tournament }) {
  const found = useMemo(() => findGame(L, id, today.day, today), [L, id, today]);
  // only games whose matchup the clock has revealed may be shown: never the future
  const ok = found && matchupKnown(found.T, found.g, now);
  return (
    <div className="pt-10">
      <Link href={found && found.T.day !== today.day ? `/league?d=${found.T.day}` : "/league"} className="label text-[0.7rem] text-muted hover:text-ink">← The bracket</Link>
      {!found || !ok ? (
        <p className="mt-10 text-[1.2rem] italic text-muted">That game isn&apos;t set yet, or doesn&apos;t exist.</p>
      ) : (
        <>
          <div className="kicker mt-3">{found.T.theme.title} · No. {cupNumber(found.T.day)} · {ROUND_GAME[found.g.round]}{statusOf(found.g, now) === "live" ? " · Live" : ""}</div>
          <h1 className="display mt-2 text-[2.2rem] md:text-[3.2rem]">{nickname(L, found.g.away)} at {nickname(L, found.g.home)}</h1>
          <div className="mt-6"><GameStage key={found.g.id} L={L} T={found.T} g={found.g} now={now} full /></div>
        </>
      )}
    </div>
  );
}
