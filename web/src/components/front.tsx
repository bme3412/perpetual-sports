"use client";
// The front page under the home court: the day's top story, the results so far, what is coming up, the best lines
// of the day, who is still alive and yesterday's champion. Everything is read from games already played (lib/recap.ts);
// nothing here runs the simulator.
import Link from "next/link";
import { useMemo } from "react";
import { DAY_MS, ROUND_GAME, cup, cupNumber, nickname, powerText, standing, statusOf, teamPower, type Game, type League, type Tournament } from "@/lib/league";
import { cupOdds, oddsText } from "@/lib/odds";
import { feature, gameStats, type Feature, type PlayerLine } from "@/lib/recap";
import { shortNames } from "@/lib/story";
import { seasonLabel } from "@/lib/types";
import { Countdown, TeamTag, tipText } from "./league";
import { Portrait } from "./Portrait";

const colorOf = (L: League, id: string) => L.teamById.get(id)?.c1 ?? "#34373c";

export function FrontPage({ L, base, T, now }: { L: League; base: League; T: Tournament; now: number }) {
  const minute = Math.floor(now / 60_000); // results only change on a final whistle
  const done = useMemo(() => T.games.filter((g) => g.end <= minute * 60_000), [T, minute]);
  // too early in the day for a story of its own: lead with yesterday's
  const Y = T.day > 0 ? cup(base, T.day - 1) : null;
  const pool = useMemo(() => (done.length >= 4 || !Y ? done : [...done, ...Y.games]), [done, Y]);
  const stories = useMemo(() => pool.map((g) => ({ g, f: feature(L, g, true) })).sort((a, b) => b.f.weight - a.f.weight), [L, pool]);
  const top = stories[0];
  if (!top) return null;
  const upcoming = T.games.filter((g) => statusOf(g, now) === "upcoming").slice(0, 4);

  // the morning after: for the first third of a day, the cup just won leads the page
  const morning = !!Y && now - T.start < DAY_MS / 3;

  return (
    <div className="mt-10 space-y-10">
      {Y && morning && <Champion L={base} T={Y} lead />}
      <section className="grid grid-cols-1 gap-x-10 gap-y-8 border-t-2 border-ink pt-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <TopStory L={L} g={top.g} f={top.f} today={top.g.day === T.day} />
          {stories.length > 1 && (
            <div className="mt-8 grid grid-cols-1 gap-6 border-t border-rule pt-5 sm:grid-cols-2">
              {stories.slice(1, 3).map(({ g, f }) => (
                <Link key={g.id} href={`/league?g=${g.id}`} className="group block">
                  <div className="kicker">{f.kicker}{g.day !== T.day ? " · yesterday" : ""}</div>
                  <h3 className="display mt-1 text-[1.35rem] leading-[1.08] group-hover:text-accent">{f.headline}</h3>
                  <p className="mt-1.5 line-clamp-3 text-[0.95rem] leading-snug text-ink-2">{f.dek}</p>
                </Link>
              ))}
            </div>
          )}
        </div>
        <aside className="lg:col-span-4">
          <Results L={L} T={T} items={stories.filter((x) => x.g.day === T.day).sort((a, b) => b.g.end - a.g.end).slice(0, 9)} total={done.length} />
        </aside>
      </section>

      <Leaders L={L} games={done.length >= 4 ? done : pool} today={done.length >= 4} />

      <section className="grid grid-cols-1 gap-x-10 gap-y-8 border-t border-ink pt-5 lg:grid-cols-12">
        <div className="lg:col-span-7"><ComingUp L={L} games={upcoming} now={now} /></div>
        <div className="lg:col-span-5"><StillAlive L={L} T={T} now={now} /></div>
      </section>

      {Y && !morning && <Champion L={base} T={Y} />}
    </div>
  );
}

function TopStory({ L, g, f, today }: { L: League; g: Game; f: Feature; today: boolean }) {
  const winner = g.winner;
  return (
    <article>
      <div className="kicker">{today ? "Today's top story" : "Yesterday's top story"} · {f.kicker}</div>
      <Link href={`/league?g=${g.id}`} className="group block">
        <h2 className="display mt-2 text-[2rem] leading-[1.02] group-hover:text-accent md:text-[2.7rem]">{f.headline}</h2>
      </Link>
      <p className="mt-3 text-[1.1rem] leading-snug text-ink-2 md:text-[1.2rem]">{f.dek}</p>
      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {f.stars.map((s) => {
          const st = L.U.stintById.get(s.id)!;
          const c = colorOf(L, s.side === "w" ? winner : g.loser);
          return (
            <div key={s.id} className="flex items-center gap-3 bg-sheet p-2" style={{ boxShadow: `inset 0 3px 0 ${c}` }}>
              <Portrait pid={st.pid} name={st.player.name} color={c} size={56} />
              <div className="min-w-0">
                <div className="text-[0.95rem] font-semibold leading-tight">{st.player.name}</div>
                <div className="label text-[0.58rem] text-muted">{seasonLabel(st.season)}{s.side === "l" ? " · in defeat" : ""}</div>
                <div className="num mt-0.5 text-[0.75rem]">{s.note}</div>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-4 line-clamp-4 text-[1rem] leading-relaxed text-ink-2">{f.paragraphs[0]}</p>
      <Link href={`/league?g=${g.id}`} className="label mt-3 inline-block bg-ink px-4 py-2.5 text-[0.75rem] text-paper hover:bg-accent">
        The story, the replay and the box score →
      </Link>
    </article>
  );
}

function Results({ L, T, items, total }: { L: League; T: Tournament; items: { g: Game; f: Feature }[]; total: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <h3 className="label text-[0.72rem]">Today&apos;s results</h3>
        <Link href="/league" className="label text-[0.65rem] text-accent hover:underline">All {total} →</Link>
      </div>
      {items.length === 0 ? <p className="mt-3 italic text-muted">No games finished yet today.</p> : (
        <ol className="mt-2 border-t border-rule">
          {items.map(({ g, f }) => {
            const wHome = g.winner === g.home;
            return (
              <li key={g.id} className="border-b border-rule">
                <Link href={`/league?g=${g.id}`} className="group block py-2">
                  <div className="label flex justify-between text-[0.58rem] text-muted">
                    <span className={f.weight >= 45 ? "text-accent" : ""}>{f.kicker}</span>
                    <span>{ROUND_GAME[g.round]}</span>
                  </div>
                  <div className="mt-0.5 flex items-baseline justify-between gap-2 text-[0.95rem]">
                    <span className="truncate"><b className="font-semibold">{nickname(L, g.winner)}</b> <span className="num">{wHome ? g.homeScore : g.awayScore}</span></span>
                    <span className="truncate text-muted">{nickname(L, g.loser)} <span className="num">{wHome ? g.awayScore : g.homeScore}</span></span>
                  </div>
                  <div className="label text-[0.58rem] text-muted">seeds {T.seedOf.get(g.winner)} over {T.seedOf.get(g.loser)}</div>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** The day's best single-game lines: points, rebounds, assists and threes. */
function Leaders({ L, games, today }: { L: League; games: Game[]; today: boolean }) {
  const best = useMemo(() => {
    const lines: { g: Game; team: string; b: PlayerLine }[] = [];
    for (const g of games) {
      const S = gameStats(L, g);
      for (const t of [S.home, S.away]) for (const b of t.lines) lines.push({ g, team: t.id, b });
    }
    const pick = (k: "pts" | "reb" | "ast" | "tpm") => [...lines].sort((a, b) => b.b[k] - a.b[k] || b.b.pts - a.b.pts)[0];
    return lines.length ? ([["pts", "Points"], ["reb", "Rebounds"], ["ast", "Assists"], ["tpm", "Threes"]] as const).map(([k, label]) => ({ k, label, x: pick(k) })) : [];
  }, [L, games]);
  if (!best.length) return null;
  return (
    <section className="border-t border-ink pt-5">
      <h3 className="display text-[1.6rem]">{today ? "Best of the day" : "Best of the cup so far"}</h3>
      {/* two by two on a phone, with a smaller portrait */}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        {best.map(({ k, label, x }) => {
          const st = L.U.stintById.get(x.b.id)!;
          const c = colorOf(L, x.team);
          const opp = x.g.home === x.team ? x.g.away : x.g.home;
          return (
            <Link key={k} href={`/league?g=${x.g.id}`} className="group flex gap-2.5 bg-sheet p-2.5 pl-3 hover:bg-wood/40 sm:gap-3 sm:p-3" style={{ boxShadow: `inset 4px 0 0 ${c}` }}>
              <Portrait pid={st.pid} name={st.player.name} color={c} size={64} className="max-sm:!h-11 max-sm:!w-11" />
              <div className="min-w-0">
                <div className="label text-[0.6rem] text-muted">{label}</div>
                <div className="display text-[2rem] leading-none">{x.b[k]}</div>
                <div className="mt-1 text-[0.88rem] font-semibold leading-tight group-hover:text-accent sm:truncate">{st.player.name}</div>
                <div className="text-[0.75rem] leading-snug text-muted sm:truncate">{seasonLabel(st.season)}<span className="max-sm:hidden"> · v the {nickname(L, opp)}</span></div>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function ComingUp({ L, games, now }: { L: League; games: Game[]; now: number }) {
  return (
    <div>
      <h3 className="display text-[1.6rem]">Coming up</h3>
      {games.length === 0 ? <p className="mt-2 italic text-muted">The rest of today&apos;s cup is on the floor or finished.</p> : (
        <ol className="mt-2 border-t border-rule">
          {games.map((g, i) => (
            <li key={g.id} className="border-b border-rule">
              <Link href={`/league?g=${g.id}`} className="group grid grid-cols-[5.5rem_1fr] items-center gap-3 py-2.5">
                <span className="label text-[0.62rem] text-muted">
                  {i === 0 ? <>In <Countdown to={g.tip} now={now} /></> : tipText(g.tip)}
                  <span className="block">{ROUND_GAME[g.round]}</span>
                </span>
                <span className="min-w-0">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[1rem]"><span className="num mr-1.5 text-[0.75rem] text-muted">{g.awaySeed}</span>{nickname(L, g.away)}</span>
                    <span className="num text-[0.8rem] text-muted">{powerText(teamPower(L, g.away))}</span>
                  </span>
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[1rem]"><span className="num mr-1.5 text-[0.75rem] text-muted">{g.homeSeed}</span>at {nickname(L, g.home)}</span>
                    <span className="num text-[0.8rem] text-muted">{powerText(teamPower(L, g.home))}</span>
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-2 text-[0.78rem] italic text-muted">Seeds on the left, strength on the right (points over an average team). Open a game to pick a side before it tips off.</p>
    </div>
  );
}

/** The top seeds still standing, and the lowest seed still alive. */
function StillAlive({ L, T, now }: { L: League; T: Tournament; now: number }) {
  const alive = T.seeds.filter((id) => standing(T, id, now).state !== "out");
  // the lowest seed that has actually won a game: a team that has not played yet is not a story
  const longest = [...alive].reverse().find((id) => T.games.some((g) => g.winner === id && g.end <= now));
  const fallen = T.seeds.slice(0, 8).filter((id) => standing(T, id, now).state === "out");
  // each team's chance of winning the cup from here (lib/odds.ts): recomputed when a tie finishes
  const done = T.games.filter((g) => g.end <= now).length;
  const odds = useMemo(() => cupOdds(L, T, now), [L, T, done]); // eslint-disable-line react-hooks/exhaustive-deps
  const likely = [...alive].sort((a, b) => (odds.get(b)?.title ?? 0) - (odds.get(a)?.title ?? 0)).slice(0, 5);
  return (
    <div>
      <h3 className="display text-[1.6rem]">Still alive</h3>
      <p className="mt-1 text-[0.95rem] text-ink-2">{alive.length} of {T.seeds.length} teams left in {T.theme.title}. The likeliest to win it:</p>
      <ul className="mt-3 space-y-1.5">
        {likely.map((id) => {
          const p = odds.get(id)?.title ?? 0;
          return (
            <li key={id} className="grid grid-cols-[minmax(0,1fr)_5rem_3.4rem] items-center gap-3">
              <span className="flex min-w-0 items-baseline gap-2"><span className="num w-6 flex-none text-right text-[0.78rem] text-muted">{T.seedOf.get(id)}</span><TeamTag L={L} id={id} size="sm" /></span>
              <span className="relative h-2 bg-rule/60" aria-hidden="true"><span className="absolute inset-y-0 left-0 bg-ink" style={{ width: `${Math.min(100, p * 100)}%` }} /></span>
              <span className="num text-right text-[0.9rem]">{oddsText(p)}</span>
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-[0.78rem] italic text-muted">The chance of winning the cup, from each team&apos;s strength and the bracket in front of it. An estimate.</p>
      {longest && !likely.includes(longest) && (
        <div className="mt-4 border-l-4 border-accent bg-sheet px-3 py-2">
          <div className="label text-[0.6rem] text-accent">The longest shot still winning</div>
          <div className="mt-0.5 flex items-baseline gap-2"><span className="num text-[1.4rem] leading-none">{T.seedOf.get(longest)}</span><TeamTag L={L} id={longest} /></div>
        </div>
      )}
      {fallen.length > 0 && (
        <p className="mt-3 text-[0.88rem] text-muted">
          Already out from the top eight: {fallen.map((id) => `${nickname(L, id)} (${T.seedOf.get(id)})`).join(", ")}.
        </p>
      )}
    </div>
  );
}

/** `lead`: at the top of the page, the morning after, with how the final went (the line under its headline, which the score above already gives). */
function Champion({ L, T, lead = false }: { L: League; T: Tournament; lead?: boolean }) {
  const id = T.champion;
  const t = L.teamById.get(id);
  const roster = L.rosters.get(id);
  if (!t || !roster) return null;
  const final = T.games[T.games.length - 1];
  const score = `${Math.max(final.homeScore, final.awayScore)}–${Math.min(final.homeScore, final.awayScore)}`;
  const short = shortNames(roster.slice(0, 5));
  const how = lead ? feature(L, final, true) : null;
  return (
    <section className={lead ? "border-t-2 border-ink pt-5" : "border-t border-ink pt-5"}>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <div className="kicker">Yesterday&apos;s champions · cup No. {cupNumber(T.day)}, {T.theme.title}</div>
          <Link href={`/league?t=${encodeURIComponent(id)}`} className="display mt-1 block text-[1.9rem] hover:text-accent">{t.name}</Link>
          <p className="text-[0.95rem] text-ink-2">
            The {T.seedOf.get(id)} seed. Beat the {nickname(L, final.loser)} {score} in the final.{" "}
            <Link href={`/league?g=${final.id}`} className="label text-[0.65rem] text-accent hover:underline">The final →</Link>
          </p>
          {how && <p className="mt-2 max-w-3xl text-[1.02rem] leading-snug text-ink-2">{how.dek}</p>}
        </div>
      </div>
      {/* the five in one row on a phone too, named by last name */}
      <ol className="mt-4 grid grid-cols-5 gap-2 sm:gap-3">
        {roster.slice(0, 5).map((p) => (
          <li key={p.id} className="min-w-0">
            <Portrait pid={p.pid} name={p.player.name} color={t.c1} size={88} className="max-sm:!h-auto max-sm:!w-full max-sm:aspect-square" />
            <div className="mt-1 text-[0.8rem] font-semibold leading-tight max-sm:break-words sm:truncate sm:text-[0.88rem]"><span className="sm:hidden">{short.get(p.id)}</span><span className="max-sm:hidden">{p.player.name}</span></div>
            <div className="label text-[0.58rem] text-muted">{seasonLabel(p.season)}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}
