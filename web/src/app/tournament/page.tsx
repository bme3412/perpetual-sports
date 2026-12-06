"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { challengeById, type Challenge } from "@/lib/challenges";
import { OBJECTIVES, evaluate, generate } from "@/lib/optimizer";
import { SIMULATION_ENGINES } from "@/lib/matchup";
import { useUniverse } from "@/lib/store";
import type { Stint } from "@/lib/types";
import { Loading } from "@/components/ui";

// Tournament architecture: an Entry is any generated roster; a Bracket is seeded entries;
// a Result is decided by an Adjudicator. Today the only adjudicator is the user. A registered
// SimulationEngine (lib/matchup.ts) would slot in as a second adjudicator without UI changes.
const PRESETS: { id: string; title: string; entries: string[] }[] = [
  { id: "decades", title: "Battle of the Decades", entries: ["allstars-1980s", "allstars-1990s", "allstars-2000s", "allstars-2010s"] },
  {
    id: "franchise", title: "All-Time Franchise Championship",
    entries: ["franchise-bos", "franchise-lal", "franchise-chi", "franchise-sas", "franchise-gsw", "franchise-phi", "franchise-nyk", "franchise-det"],
  },
  { id: "draft", title: "Draft Class Wars", entries: ["draft-1984", "draft-1996", "draft-2003", "draft-class-wars"] },
  { id: "achievements", title: "The Outsiders Cup", entries: ["ringless", "forgotten-elite", "unsung", "undrafted", "second-round", "mercenaries", "sixth-men", "last-dance"] },
];

interface Entry { c: Challenge; roster: Stint[]; rating: number }

export default function Tournament() {
  const { U } = useUniverse();
  const [presetId, setPresetId] = useState("decades");
  const [winners, setWinners] = useState<Record<string, string>>({}); // matchKey -> challenge id
  const preset = PRESETS.find((p) => p.id === presetId)!;

  const entries = useMemo<Entry[] | null>(() => {
    if (!U) return null;
    return preset.entries
      .map((id) => challengeById(id)!)
      .map((c) => {
        const res = generate({ rules: c.rules, objective: c.objective, size: c.size }, U);
        // seeding rating: same objective for every entry so seeds are comparable
        const overall = OBJECTIVES.overall;
        const scores = new Map(res.roster.map((s) => [s.id, s.A.ovr ?? 50]));
        return { c, roster: res.roster, rating: evaluate(res.roster.slice(0, 10), scores, overall).value };
      })
      .sort((a, b) => b.rating - a.rating);
  }, [U, preset]);

  if (!U || !entries) return <Loading what="the tournament room" />;

  // standard seeding: 1v8, 4v5, 2v7, 3v6 (or 1v4, 2v3)
  const order = entries.length === 8 ? [0, 7, 3, 4, 1, 6, 2, 5] : [0, 3, 1, 2];
  const rounds: (Entry | null)[][] = [order.map((i) => entries[i])];
  while (rounds[rounds.length - 1].length > 1) {
    const prev = rounds[rounds.length - 1];
    const r = rounds.length - 1;
    const next: (Entry | null)[] = [];
    for (let i = 0; i < prev.length; i += 2) {
      const w = winners[`${presetId}:${r}:${i / 2}`];
      next.push([prev[i], prev[i + 1]].find((e) => e && e.c.id === w) ?? null);
    }
    rounds.push(next);
  }
  const champion = rounds[rounds.length - 1][0];
  const seedOf = (e: Entry) => entries.indexOf(e) + 1;
  const pick = (r: number, m: number, id: string) => {
    const next = { ...winners, [`${presetId}:${r}:${m}`]: id };
    // clear downstream picks that depended on a changed result
    for (const k of Object.keys(next)) {
      const [p, rr] = k.split(":");
      if (p === presetId && Number(rr) > r) delete next[k];
    }
    setWinners(next);
  };

  return (
    <div className="pt-10">
      <div className="grid grid-cols-12 gap-8">
        <div className="col-span-7">
          <div className="kicker">Tournament Room</div>
          <h1 className="display mt-2 text-[3.6rem]">{preset.title}</h1>
          <div className="mt-4 flex flex-wrap gap-5">
            {PRESETS.map((p) => (
              <button key={p.id} type="button" onClick={() => setPresetId(p.id)} className={`label text-[0.75rem] ${p.id === presetId ? "text-ink underline decoration-accent decoration-2 underline-offset-4" : "text-muted hover:text-ink"}`}>{p.title}</button>
            ))}
          </div>
        </div>
        <div className="col-span-5 self-end text-[0.92rem] italic text-muted">
          Seeds come from each roster&apos;s overall profile rating. Results are yours to call — open any pairing in the Matchup Arena first.
          {SIMULATION_ENGINES.length === 0 && " No simulation engine is connected yet."}
        </div>
      </div>

      <section className="rule-heavy mt-8 grid gap-8 pt-8" style={{ gridTemplateColumns: `repeat(${rounds.length}, minmax(0, 1fr))` }}>
        {rounds.map((round, r) => (
          <div key={r} className="flex flex-col justify-around gap-6">
            <div className="label text-muted">{r === rounds.length - 1 ? "Champion" : round.length === 2 ? "Final" : round.length === 4 && rounds[0].length === 8 ? "Semifinals" : rounds[0].length === 4 && r === 0 ? "Semifinals" : "Quarterfinals"}</div>
            {r < rounds.length - 1
              ? Array.from({ length: round.length / 2 }).map((_, m) => {
                  const pair = [round[m * 2], round[m * 2 + 1]];
                  const w = winners[`${presetId}:${r}:${m}`];
                  return (
                    <div key={m} className="border border-ink bg-sheet">
                      {pair.map((e, k) => (
                        <button key={k} type="button" disabled={!pair[0] || !pair[1]} onClick={() => e && pick(r, m, e.c.id)}
                          className={`flex w-full items-baseline justify-between gap-3 px-3 py-2.5 text-left ${k === 0 ? "border-b border-rule" : ""} ${e && w === e.c.id ? "bg-ink text-paper" : "hover:bg-wood/60"}`}>
                          {e ? (
                            <>
                              <span><span className="num mr-2 text-xs opacity-60">{seedOf(e)}</span><span className="display text-[1.15rem]">{e.c.title.replace("Franchise Royalty: ", "")}</span></span>
                              <span className="num text-xs opacity-70">{e.roster[0]?.player.name.split(" ").slice(-1)[0]}, {e.roster[1]?.player.name.split(" ").slice(-1)[0]}…</span>
                            </>
                          ) : <span className="italic text-muted">Awaiting result</span>}
                        </button>
                      ))}
                      {pair[0] && pair[1] && (
                        <Link href={`/arena?ac=${pair[0].c.id}&bc=${pair[1].c.id}`} className="label block border-t border-rule px-3 py-1.5 text-[0.65rem] text-accent hover:underline">Analyze matchup →</Link>
                      )}
                    </div>
                  );
                })
              : (
                <div className="border-2 border-ink p-5 text-center">
                  {champion ? (
                    <>
                      <div className="kicker">Your champion</div>
                      <div className="display mt-2 text-[2rem]">{champion.c.title.replace("Franchise Royalty: ", "")}</div>
                      <div className="mt-2 text-[0.9rem] italic text-muted">{champion.roster.slice(0, 5).map((s) => s.player.name).join(" · ")}</div>
                    </>
                  ) : <div className="italic text-muted">Call each matchup to crown a champion.</div>}
                </div>
              )}
          </div>
        ))}
      </section>
    </div>
  );
}
