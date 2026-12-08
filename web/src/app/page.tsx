"use client";
import Link from "next/link";
import { CATEGORIES, CHALLENGES, type Challenge } from "@/lib/challenges";
import { OBJECTIVES } from "@/lib/optimizer";
import { describe, describeRoster } from "@/lib/rules";
import { headlines, latestResults, rankConference, timeOfGameDay, upcoming, type League, type PlayedGame } from "@/lib/league";
import { useLeague } from "@/lib/useLeague";
import { useUniverse } from "@/lib/store";
import { Loading } from "@/components/ui";
import { Countdown, FinalCard, HeadlineList, SimLabel, StandingsTable, UpcomingCard, phaseText } from "@/components/league";
import type { Universe } from "@/lib/types";
import { seasonLabel } from "@/lib/types";

function rulesLine(c: Challenge, U: Universe | null) {
  const parts = [
    ...c.rules.candidate.map((r) => describe(r, U ?? undefined)),
    ...c.rules.roster.filter((r) => r.kind !== "uniquePlayer").map((r) => describeRoster(r, U ?? undefined)),
    ...c.rules.prefer.map((p) => `prefers ${p.label}`),
  ];
  const since = U ? seasonLabel(U.meta.seasons[0]) : "1951–52";
  return parts.length ? parts.join(" · ") : `Open to every season since ${since}`;
}

/** The latest games worth leading with: storyline games first, then the closest finishes. */
function featured(L: League, games: PlayedGame[], storyIds: string[], n: number): PlayedGame[] {
  const score = (g: PlayedGame) => (storyIds.includes(g.id) ? 100 : 0) + (g.result.overtimes ? 20 : 0) - Math.abs(g.homeScore - g.awayScore);
  return [...games].sort((a, b) => score(b) - score(a)).slice(0, n);
}

export default function Home() {
  const { U } = useUniverse();
  const { L, g, now, snapshot, leagueError, retryLeague } = useLeague();

  return (
    <div>
      {/* Lead story: the All-Time League, live */}
      {!L || g == null || now == null || !snapshot ? (
        <Loading what="the league" failed={{ error: leagueError, retry: retryLeague }} />
      ) : (
        <LeagueFront L={L} g={g} now={now} st={snapshot.state} />
      )}

      {/* Build your own */}
      <section className="rule-heavy mt-12 grid grid-cols-1 gap-8 pt-8 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <div className="kicker">Build your own</div>
          <h2 className="display mt-2 text-[2.2rem] leading-tight">Name the rules. The Lab builds the team.</h2>
          <p className="mt-3 max-w-md text-[1.05rem] text-ink-2">
            Every league roster comes from the same engine you can drive yourself: pick any constraints (a decade, a college, no MVPs,
            nobody over 6′6″) and get the best valid roster, with a reason for every pick.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link href="/lab?c=ringless" className="label bg-ink px-4 py-2.5 text-[0.78rem] text-paper hover:bg-accent">Open the Roster Lab →</Link>
            <Link href="/arena" className="label border border-ink px-4 py-2.5 text-[0.78rem] hover:bg-wood">Settle a matchup</Link>
            <Link href="/time-machine" className="label border border-ink px-4 py-2.5 text-[0.78rem] hover:bg-wood">Compare a player&apos;s seasons</Link>
          </div>
        </div>
        <div className="lg:col-span-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="display text-[1.5rem]">Or start from a challenge</h3>
            <div className="label text-muted">
              {CHALLENGES.filter((c) => c.status === "ready").length} ready · {CHALLENGES.filter((c) => c.status === "pending").length} awaiting data
            </div>
          </div>
          <div className="mt-3 border-t border-ink">
            {CATEGORIES.map((cat) => {
              const items = CHALLENGES.filter((c) => c.category === cat);
              return (
                <details key={cat} className="group border-b border-rule">
                  <summary className="flex cursor-pointer list-none items-baseline justify-between py-2.5 hover:text-accent">
                    <span className="display text-[1.2rem]">{cat}</span>
                    <span className="label text-[0.62rem] text-muted">{items.length} <span className="inline-block transition-transform group-open:rotate-90">›</span></span>
                  </summary>
                  <ul className="pb-3">
                    {items.map((c) => (
                      <li key={c.id} className="border-t border-rule py-2 pl-3">
                        {c.status === "ready" ? (
                          <Link href={`/lab?c=${c.id}`} className="group/item block">
                            <div className="flex items-baseline justify-between gap-3">
                              <span className="font-serif text-[1.05rem] group-hover/item:text-accent">{c.title}</span>
                              <span className="label text-[0.58rem] text-muted">{OBJECTIVES[c.objective].label}</span>
                            </div>
                            <div className="text-[0.88rem] leading-snug text-ink-2">{rulesLine(c, U)}</div>
                          </Link>
                        ) : (
                          <div>
                            <div className="font-serif text-[1.05rem] text-muted">{c.title}</div>
                            <div className="text-[0.85rem] italic text-muted">{c.pendingReason}</div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}

function LeagueFront({ L, g, now, st }: { L: League; g: number; now: number; st: import("@/lib/league").SeasonState }) {
  const stories = headlines(L, st);
  const last = latestResults(st);
  const lead = featured(L, last, stories.map((h) => h.gameId).filter((x): x is string => !!x), 3);
  const next = upcoming(L, st);
  const nextAt = timeOfGameDay(L.def, g + 1);
  return (
    <>
      <section className="grid grid-cols-1 gap-8 pt-10 lg:grid-cols-12 lg:gap-10">
        <div className="lg:col-span-4">
          <div className="kicker">The All-Time League</div>
          <h1 className="display mt-3 text-[2.6rem] leading-[1.02] md:text-[3.6rem]">Every franchise&apos;s all-time team. One league that never stops.</h1>
          <p className="mt-4 max-w-sm text-[1.08rem] leading-snug text-ink-2">
            Russell&apos;s Celtics host with no three-point line; the Thunder host under modern rules. Thirty all-time rosters, a full
            simulated season every four weeks, new results every six hours.
          </p>
          <div className="label mt-5 text-muted">{phaseText(st)}</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="label text-muted">Next results in</span>
            <span className="display text-[1.6rem]"><Countdown to={nextAt} now={now} /></span>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link href="/league" className="label bg-ink px-4 py-2.5 text-[0.8rem] text-paper hover:bg-accent">Standings &amp; scores →</Link>
            <SimLabel />
          </div>
        </div>
        <div className="lg:col-span-8">
          <div className="label mb-3 text-muted">{last.length ? "Latest results" : "Opening night"}</div>
          {lead.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {lead.map((x) => <FinalCard key={x.id} L={L} g={x} />)}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {next.slice(0, 6).map((x, i) => <UpcomingCard key={i} L={L} {...x} />)}
            </div>
          )}
          <div className="mt-8">
            <div className="label mb-2 text-muted">Storylines</div>
            <HeadlineList items={stories.filter((h) => !lead.some((x) => x.id === h.gameId)).slice(0, 4)} />
          </div>
        </div>
      </section>

      <section className="rule-heavy mt-10 grid grid-cols-1 gap-10 pt-6 md:grid-cols-2">
        {(["East", "West"] as const).map((conf) => (
          <div key={conf}>
            <div className="flex items-baseline justify-between">
              <h2 className="display text-[1.6rem]">{conf}</h2>
              <Link href="/league" className="label text-[0.65rem] text-accent hover:underline">Full standings →</Link>
            </div>
            <div className="mt-2"><StandingsTable L={L} rows={rankConference(L, st.records, conf).slice(0, 5)} compact /></div>
          </div>
        ))}
      </section>
    </>
  );
}
