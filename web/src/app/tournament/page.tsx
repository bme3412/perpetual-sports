"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { challengeById } from "@/lib/challenges";
import { OBJECTIVES, evaluate, generate } from "@/lib/optimizer";
import { ADJUDICATORS, RULE_SETS } from "@/lib/matchup";
import { hashSeed } from "@/lib/sim";
import { SimLabel } from "@/components/league";
import { usePersistent, useShelf, useUniverse } from "@/lib/store";
import { resolveSlots } from "@/lib/resolveSlots";
import type { Stint } from "@/lib/types";
import { Loading, Prov } from "@/components/ui";

// Tournament architecture: an Entry is any roster (a challenge roster or one from the user's shelf); a
// Bracket is seeded entries; each pairing is decided by an Adjudicator (lib/matchup.ts): the user, or the
// registered simulation engine (possession-v0, unvalidated) via "Simulate the rest".
const PRESETS: { id: string; title: string; entries: string[] }[] = [
  { id: "decades", title: "Battle of the Decades", entries: ["allstars-1980s", "allstars-1990s", "allstars-2000s", "allstars-2010s"] },
  {
    id: "franchise", title: "All-Time Franchise Championship",
    entries: ["franchise-bos", "franchise-lal", "franchise-chi", "franchise-sas", "franchise-gsw", "franchise-phi", "franchise-nyk", "franchise-det"],
  },
  { id: "draft", title: "Draft Class Wars", entries: ["draft-1984", "draft-1996", "draft-2003", "undrafted"] },
  { id: "achievements", title: "The Outsiders Cup", entries: ["ringless", "forgotten-elite", "unsung", "undrafted", "second-round", "mercenaries", "sixth-men", "last-dance"] },
];

const DEFAULT_PRESET = "decades";
const NO_PICKS: Record<string, string> = {};
const isStr = (v: unknown): v is string => typeof v === "string";
const isPicks = (v: unknown): v is Record<string, string> =>
  !!v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string");

interface Entry { id: string; title: string; roster: Stint[]; rating: number; arena: string }

export default function Tournament() {
  const { U } = useUniverse();
  const { rosters: shelf } = useShelf();
  // Both persisted, so a trip to the Matchup Arena ("Analyze matchup") or a refresh keeps the bracket.
  const [presetId, setPresetId] = usePersistent("rosterlab.bracket.preset.v1", DEFAULT_PRESET, isStr);
  const [winners, setWinners] = usePersistent("rosterlab.bracket.picks.v1", NO_PICKS, isPicks); // matchKey -> entry id
  const [simNote, setSimNote] = useState<string | null>(null);
  const presets = useMemo(() => {
    if (shelf.length < 4) return PRESETS;
    const entries = shelf.slice(0, shelf.length >= 8 ? 8 : 4).map((r) => `saved:${r.id}`);
    return [...PRESETS, { id: "shelf", title: "Your Shelf Invitational", entries }];
  }, [shelf]);
  const preset = presets.find((p) => p.id === presetId) ?? PRESETS[0];

  const entries = useMemo<Entry[] | null>(() => {
    if (!U) return null;
    // seeding rating: the same objective for every entry so seeds are comparable
    const rate = (roster: Stint[]) =>
      evaluate(roster.slice(0, 10), new Map(roster.map((s) => [s.id, s.A.ovr ?? 60])), OBJECTIVES.overall).value;
    return preset.entries
      .map((id): Entry | null => {
        if (id.startsWith("saved:")) {
          const r = shelf.find((x) => x.id === id.slice(6));
          if (!r) return null;
          const { roster } = resolveSlots(U, { rules: r.rules, objective: r.objective, size: r.size, ids: r.stintIds, excluded: [] });
          return { id, title: r.name, roster, rating: rate(roster), arena: `a=${r.id}` };
        }
        const c = challengeById(id)!;
        const roster = generate({ rules: c.rules, objective: c.objective, size: c.size }, U).roster;
        return { id, title: c.title, roster, rating: rate(roster), arena: `ac=${c.id}` };
      })
      .filter((e): e is Entry => e !== null)
      .sort((a, b) => b.rating - a.rating);
  }, [U, preset, shelf]);

  if (!U || !entries) return <Loading what="the tournament room" />;

  // standard seeding: 1v8, 4v5, 2v7, 3v6 (or 1v4, 2v3)
  const order = entries.length === 8 ? [0, 7, 3, 4, 1, 6, 2, 5] : [0, 3, 1, 2];
  const rounds: (Entry | null)[][] = [order.map((i) => entries[i])];
  while (rounds[rounds.length - 1].length > 1) {
    const prev = rounds[rounds.length - 1];
    const r = rounds.length - 1;
    const next: (Entry | null)[] = [];
    for (let i = 0; i < prev.length; i += 2) {
      const w = winners[`${preset.id}:${r}:${i / 2}`];
      next.push([prev[i], prev[i + 1]].find((e) => e && e.id === w) ?? null);
    }
    rounds.push(next);
  }
  const champion = rounds[rounds.length - 1][0];
  const seedOf = (e: Entry) => entries.indexOf(e) + 1;
  const pick = (r: number, m: number, id: string) => {
    const key = `${preset.id}:${r}:${m}`;
    if (winners[key] === id) return;
    const next = { ...winners, [key]: id };
    // clear only the picks downstream of this match: its path to the final
    for (let rr = r + 1, mm = m >> 1; rr < rounds.length - 1; rr++, mm >>= 1) delete next[`${preset.id}:${rr}:${mm}`];
    setWinners(next);
  };
  // Fill every undecided pairing with one simulated game (the higher seed hosts), keeping the user's own picks.
  const simulator = ADJUDICATORS.find((a) => a.id !== "user");
  const modern = RULE_SETS.find((r) => r.id === "freedom")!;
  const simulateRest = () => {
    if (!simulator) return;
    const next = { ...winners };
    const short = entries.filter((e) => e.roster.length < 5).map((e) => e.title);
    let field: (Entry | null)[] = order.map((i) => entries[i]);
    for (let r = 0; field.length > 1; r++) {
      const adv: (Entry | null)[] = [];
      for (let m = 0; m < field.length / 2; m++) {
        const [x, y] = [field[m * 2], field[m * 2 + 1]];
        const key = `${preset.id}:${r}:${m}`;
        if (x && y && !next[key]) {
          const [hi, lo] = seedOf(x) <= seedOf(y) ? [x, y] : [y, x];
          const d = simulator.decide(hi.roster, lo.roster, modern, hashSeed("bracket", preset.id, r, m, hi.id, lo.id));
          if (d) next[key] = d.winner === "a" ? hi.id : lo.id;
        }
        adv.push([x, y].find((e) => e && e.id === next[key]) ?? null);
      }
      field = adv;
    }
    setWinners(next);
    setSimNote(short.length ? `Not simulated: ${short.join(", ")} ${short.length === 1 ? "has" : "have"} fewer than five players. Pick those games yourself.` : null);
  };

  return (
    <div className="pt-10">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="lg:col-span-7">
          <div className="kicker">Tournament Room</div>
          <h1 className="display mt-2 text-[2.4rem] md:text-[3.6rem]">{preset.title}</h1>
          <div className="mt-4 flex flex-wrap gap-5">
            {presets.map((p) => (
              <button key={p.id} type="button" onClick={() => setPresetId(p.id)} aria-pressed={p.id === preset.id} className={`label text-[0.75rem] ${p.id === preset.id ? "text-ink underline decoration-accent decoration-2 underline-offset-4" : "text-muted hover:text-ink"}`}>{p.title}</button>
            ))}
            {Object.keys(winners).some((k) => k.startsWith(`${preset.id}:`)) && (
              <button
                type="button"
                onClick={() => setWinners(Object.fromEntries(Object.entries(winners).filter(([k]) => !k.startsWith(`${preset.id}:`))))}
                className="label text-[0.75rem] text-accent hover:underline"
              >
                Clear picks
              </button>
            )}
          </div>
        </div>
        <div className="self-end text-[0.92rem] italic text-muted lg:col-span-5">
          Seeds come from each roster&apos;s overall profile rating <Prov kind="calculated" />. Call each pairing yourself (open it in the Matchup
          Arena first), or let the simulation play the rest: one game each, higher seed at home, modern rules.
          {shelf.length < 4 && " Save four or more rosters in the Lab to run your own bracket."}
          {simulator && !champion && (
            <div className="mt-3 flex flex-wrap items-center gap-3 not-italic">
              <button type="button" onClick={simulateRest} className="label bg-ink px-3 py-1.5 text-[0.72rem] text-paper hover:bg-accent">Simulate the rest</button>
              <SimLabel />
            </div>
          )}
          {simNote && <p className="mt-2 not-italic text-bad" role="status">{simNote}</p>}
        </div>
      </div>

      <section className="rule-heavy mt-8 overflow-x-auto pt-8">
      <div className="grid min-w-[44rem] gap-8" style={{ gridTemplateColumns: `repeat(${rounds.length}, minmax(0, 1fr))` }}>
        {rounds.map((round, r) => (
          <div key={r} className="flex flex-col justify-around gap-6">
            <div className="label text-muted">{r === rounds.length - 1 ? "Champion" : round.length === 2 ? "Final" : round.length === 4 && rounds[0].length === 8 ? "Semifinals" : rounds[0].length === 4 && r === 0 ? "Semifinals" : "Quarterfinals"}</div>
            {r < rounds.length - 1
              ? Array.from({ length: round.length / 2 }).map((_, m) => {
                  const pair = [round[m * 2], round[m * 2 + 1]];
                  const w = winners[`${preset.id}:${r}:${m}`];
                  return (
                    <div key={m} className="border border-ink bg-sheet">
                      {pair.map((e, k) => (
                        <button key={k} type="button" disabled={!pair[0] || !pair[1]} onClick={() => e && pick(r, m, e.id)} aria-pressed={!!e && w === e.id}
                          className={`flex w-full items-baseline justify-between gap-3 px-3 py-2.5 text-left ${k === 0 ? "border-b border-rule" : ""} ${e && w === e.id ? "bg-ink text-paper" : "hover:bg-wood/60"}`}>
                          {e ? (
                            <>
                              <span><span className="num mr-2 text-xs opacity-60">{seedOf(e)}</span><span className="display text-[1.15rem]">{e.title.replace("Franchise Royalty: ", "")}</span></span>
                              <span className="num text-xs opacity-70">{e.roster[0]?.player.name.split(" ").slice(-1)[0]}, {e.roster[1]?.player.name.split(" ").slice(-1)[0]}…</span>
                            </>
                          ) : <span className="italic text-muted">Awaiting result</span>}
                        </button>
                      ))}
                      {pair[0] && pair[1] && (
                        <Link href={`/arena?${pair[0].arena}&${pair[1].arena.replace(/^a/, "b")}`} className="label block border-t border-rule px-3 py-1.5 text-[0.65rem] text-accent hover:underline">Analyze matchup →</Link>
                      )}
                    </div>
                  );
                })
              : (
                <div className="border-2 border-ink p-5 text-center">
                  {champion ? (
                    <>
                      <div className="kicker">Your champion</div>
                      <div className="display mt-2 text-[2rem]">{champion.title.replace("Franchise Royalty: ", "")}</div>
                      <div className="mt-2 text-[0.9rem] italic text-muted">{champion.roster.slice(0, 5).map((s) => s.player.name).join(" · ")}</div>
                    </>
                  ) : <div className="italic text-muted">Call each matchup to crown a champion.</div>}
                </div>
              )}
          </div>
        ))}
      </div>
      </section>
    </div>
  );
}
