"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CATEGORIES, CHALLENGES, type Challenge } from "@/lib/challenges";
import { OBJECTIVES, generate } from "@/lib/optimizer";
import { describe, describeRoster } from "@/lib/rules";
import { useUniverse } from "@/lib/store";
import { Loading, SeasonCard } from "@/components/ui";
import type { Universe } from "@/lib/types";

function rulesLine(c: Challenge, U: Universe | null) {
  const parts = [
    ...c.rules.candidate.map((r) => describe(r, U ?? undefined)),
    ...c.rules.roster.filter((r) => r.kind !== "uniquePlayer").map((r) => describeRoster(r)),
  ];
  return parts.length ? parts.join(" · ") : "Open to every season since 1951–52";
}

const FEATURE_IDS = ["franchise-bos", "allstars-1980s", "draft-1996", "ringless"];

export default function Discover() {
  const { U } = useUniverse();
  const [feature, setFeature] = useState(FEATURE_IDS[0]);
  const fc = CHALLENGES.find((c) => c.id === feature)!;
  const roster = useMemo(() => (U ? generate({ rules: fc.rules, objective: fc.objective, size: fc.size }, U).roster : null), [U, fc]);

  return (
    <div>
      {/* Lead story: one challenge, solved */}
      <section className="grid grid-cols-12 gap-10 pt-12 pb-14">
        <div className="col-span-4">
          <div className="kicker">The lead challenge</div>
          <h1 className="display mt-3 text-[4.2rem]">{fc.title.replace("Franchise Royalty: ", "All-Time ")}</h1>
          <p className="mt-5 max-w-sm text-[1.15rem] leading-snug text-ink-2">{rulesLine(fc, U)}.</p>
          <div className="label mt-4 text-muted">
            Objective: {OBJECTIVES[fc.objective].label} · {fc.size} players · one season per player
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link href={`/lab?c=${fc.id}`} className="label bg-ink px-4 py-2.5 text-[0.8rem] text-paper hover:bg-accent">
              Open in the Roster Lab →
            </Link>
            <div className="flex gap-3">
              {FEATURE_IDS.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFeature(id)}
                  className={`label text-[0.68rem] ${id === feature ? "text-ink underline decoration-accent underline-offset-4" : "text-muted hover:text-ink"}`}
                >
                  {CHALLENGES.find((c) => c.id === id)!.title.replace("Franchise Royalty: ", "")}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="col-span-8">
          {!U || !roster ? (
            <Loading />
          ) : (
            <div>
              <div className="label mb-3 flex justify-between text-muted">
                <span>The generated starting five</span>
                <span>Bench: {roster.slice(5).map((s) => s.player.name.split(" ").slice(-1)[0]).join(", ")}</span>
              </div>
              <div className="grid grid-cols-5 gap-4">
                {roster.slice(0, 5).map((s, i) => (
                  <div key={s.id} style={{ marginTop: [28, 8, 0, 8, 28][i] }}>
                    <SeasonCard s={s} U={U} slotLabel={["PG", "SG", "SF", "PF", "C"][i]} />
                  </div>
                ))}
              </div>
              <div className="mt-6 border-t border-rule pt-3 text-[0.95rem] italic text-muted">
                Every card is one player in one season with one franchise: this is {roster[0].player.name} in{" "}
                {roster[0].season - 1}–{String(roster[0].season).slice(2)}, not a career average.
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Table of contents */}
      <section className="rule-heavy pt-8">
        <div className="flex items-baseline justify-between">
          <h2 className="display text-[2.2rem]">The Challenge Index</h2>
          <div className="label text-muted">
            {CHALLENGES.filter((c) => c.status === "ready").length} ready · {CHALLENGES.filter((c) => c.status === "pending").length} awaiting data
          </div>
        </div>
        <div className="mt-8 columns-3 gap-12">
          {CATEGORIES.map((cat) => (
            <div key={cat} className="mb-10 break-inside-avoid">
              <div className="kicker border-b border-ink pb-1.5">{cat}</div>
              <ul>
                {CHALLENGES.filter((c) => c.category === cat).map((c) => (
                  <li key={c.id} className="border-b border-rule py-3">
                    {c.status === "ready" ? (
                      <Link href={`/lab?c=${c.id}`} className="group block">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="display text-[1.3rem] group-hover:text-accent">{c.title}</span>
                          <span className="num text-xs text-muted">{c.size}</span>
                        </div>
                        <div className="mt-0.5 text-[0.92rem] leading-snug text-ink-2">{rulesLine(c, U)}</div>
                        <div className="label mt-1 text-[0.62rem] text-muted">Maximize {OBJECTIVES[c.objective].label.toLowerCase()}</div>
                      </Link>
                    ) : (
                      <div>
                        <div className="display text-[1.3rem] text-muted">{c.title}</div>
                        <div className="mt-0.5 text-[0.9rem] italic text-muted">{c.pendingReason}</div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
