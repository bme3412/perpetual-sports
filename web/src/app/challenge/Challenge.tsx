"use client";
// Challenge the champion: a roster built in the Lab plays the reigning tournament champion in an exhibition.
// Every game is a new one (a fresh seed), so the thing to aim at is the running record, kept in this browser.
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { GUEST_ID, champions, cup, cupNumber, exhibition, nickname, withGuest, type Game } from "@/lib/league";
import { rosterFromShare } from "@/lib/resolveSlots";
import { hashSeed } from "@/lib/sim";
import { usePersistent } from "@/lib/store";
import { useLeague } from "@/lib/useLeague";
import { Loading } from "@/components/ui";
import { GameStage } from "@/components/game";
import { TeamTag, eraName } from "@/components/league";

type Records = Record<string, [number, number]>; // `${tournament}:${champion}:${roster hash}` -> [wins, losses]
const NO_RECORDS: Records = {};
const isRecords = (v: unknown): v is Records =>
  !!v && typeof v === "object" && !Array.isArray(v) &&
  Object.values(v).every((x) => Array.isArray(x) && x.length === 2 && x.every((k) => Number.isInteger(k) && k >= 0));
const newSeed = () => Math.floor(Math.random() * 2 ** 31);

export function Challenge() {
  const { base: L, now, day, leagueError, retryLeague } = useLeague();
  const params = useSearchParams();
  const s = params.get("s");
  const mine = useMemo(() => (L ? rosterFromShare(L.U, s) : null), [L, s]);
  const [seed, setSeed] = useState(newSeed);
  const [records, setRecords] = usePersistent("rosterlab.challenge.v2", NO_RECORDS, isRecords);
  const counted = useRef(new Set<string>());
  const shared = mine?.shared ?? null;
  const roster = mine?.roster ?? null;
  // a champion is only ever crowned on a final whistle, so looking once a minute is enough
  const minute = now == null ? null : Math.floor(now / 60_000);
  const reigning = useMemo(() => (L && minute != null ? champions(L, minute * 60_000).at(-1) ?? null : null), [L, minute]);
  // before the first final there is no champion yet: today's top seed stands in
  const champId = reigning?.champion ?? (L && day != null ? cup(L, day).seeds[0] : null);
  const name = mine?.name ?? "Your roster";
  const league = useMemo(() => (L && roster && roster.length >= 5 ? withGuest(L, name, roster) : null), [L, roster, name]);
  const game = useMemo(() => (league && champId ? exhibition(league, champId, GUEST_ID, seed) : null), [league, champId, seed]);

  if (!L || now == null || day == null) return <Loading what="the challenge" failed={{ error: leagueError, retry: retryLeague }} />;
  const back = <Link href={s ? `/lab?${params.toString()}` : "/lab"} className="label text-[0.7rem] text-muted hover:text-ink">← Back to the Lab</Link>;
  if (!league || !game || !champId || !roster) {
    return (
      <div className="pt-10">
        {back}
        <p className="mt-10 max-w-xl text-[1.2rem] italic text-muted">
          {shared ? "A game needs five players. Add to this roster in the Lab, then challenge the champion." : "There is no roster here to play. Build one in the Lab, then choose “Play this team”, “The champions”."}
        </p>
      </div>
    );
  }

  const champ = L.teamById.get(champId)!;
  const key = `${reigning?.day ?? -1}:${champId}:${hashSeed(...roster.map((p) => p.id)).toString(36)}`;
  const [w, l] = records[key] ?? [0, 0];
  const onFinish = (g: Game) => {
    if (counted.current.has(g.id)) return; // watching the same game again does not count twice
    counted.current.add(g.id);
    const won = g.winner === GUEST_ID;
    setRecords({ ...records, [key]: [w + (won ? 1 : 0), l + (won ? 0 : 1)] });
  };

  return (
    <div className="pt-10">
      {back}
      <div className="mt-3 flex flex-wrap items-end justify-between gap-6">
        <div>
          <div className="kicker">Challenge the champion</div>
          <h1 className="display mt-2 text-[2.2rem] md:text-[3.2rem]">{name} at the {nickname(L, champId)}</h1>
          <p className="mt-2 max-w-2xl text-[1.05rem] text-ink-2">
            An exhibition against {reigning ? <>the winners of the latest cup (No. {cupNumber(reigning.day)}, {reigning.theme.title})</> : <>today&apos;s top seed (no champion has been crowned yet)</>}, on
            their court, under {eraName(champ.homeEra).toLowerCase()} rules. Every game is a new one; the record is what counts.
          </p>
        </div>
        <div className="text-right">
          <div className="label text-muted">Your record against the <TeamTag L={L} id={champId} size="sm" /></div>
          <div className="num mt-1 text-[2.4rem] leading-none">{w}–{l}</div>
          <div className="label mt-1 text-[0.68rem] text-muted">{w + l === 0 ? "First game" : `${w + l} ${w + l === 1 ? "game" : "games"} · kept in this browser`}</div>
        </div>
      </div>
      <div className="rule-heavy mt-6 pt-6">
        <GameStage key={game.id} L={league} g={game} now={now} full exhibition={{ onFinish, again: () => setSeed(newSeed()) }} />
      </div>
    </div>
  );
}
