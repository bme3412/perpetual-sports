"use client";
import Link from "next/link";
import { useState } from "react";
import { challengeById } from "@/lib/challenges";
import { OBJECTIVES } from "@/lib/optimizer";
import { resolve, useShelf, useUniverse } from "@/lib/store";
import { seasonLabel } from "@/lib/types";
import { Loading } from "@/components/ui";

const SHELF_LIMIT = 40; // lib/store.tsx keeps the 40 most recent saves

export default function Shelf() {
  const { U } = useUniverse();
  const { rosters, remove } = useShelf();
  const [confirming, setConfirming] = useState<string | null>(null);

  if (!U) return <Loading what="your shelf" />;

  return (
    <div className="pt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="kicker">Your shelf</div>
          <h1 className="display mt-2 text-[2.4rem] md:text-[3.6rem]">Saved rosters</h1>
        </div>
        <div className="label text-muted">
          {rosters.length} of {SHELF_LIMIT} · stored in this browser only
          {rosters.length >= SHELF_LIMIT - 5 && " · the oldest is dropped when the shelf is full"}
        </div>
      </div>

      {rosters.length === 0 ? (
        <div className="rule-heavy mt-8 pt-8 text-[1.1rem] italic text-muted">
          Nothing saved yet. Open any challenge from{" "}
          <Link href="/" className="text-ink underline decoration-accent underline-offset-4">Discover</Link>, then press{" "}
          <span className="not-italic">Save roster</span> in the Lab. Saved rosters can be compared in the Matchup Arena,
          and four or more unlock your own bracket in the Tournament Room.
        </div>
      ) : (
        <ul className="rule-heavy mt-8">
          {rosters.map((r) => {
            const roster = resolve(U, r.stintIds);
            const challenge = r.challengeId ? challengeById(r.challengeId) : undefined;
            const lost = r.stintIds.length - roster.length;
            return (
              <li key={r.id} className="grid grid-cols-1 gap-3 border-b border-rule py-4 md:grid-cols-12 md:items-center md:gap-6">
                <div className="md:col-span-4">
                  <Link href={`/lab?r=${r.id}&c=${r.challengeId ?? ""}`} className="display text-[1.4rem] hover:text-accent">{r.name}</Link>
                  <div className="label mt-0.5 text-[0.65rem] text-muted">
                    {challenge?.category ?? "Custom"} · {OBJECTIVES[r.objective]?.label ?? r.objective} · {r.size} players · saved{" "}
                    {new Date(r.savedAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                  </div>
                </div>
                <div className="text-[0.95rem] text-ink-2 md:col-span-5">
                  {roster.slice(0, 5).map((s, i) => (
                    <span key={s.id}>
                      {i > 0 && " · "}
                      {s.player.name} <span className="num text-xs text-muted">{seasonLabel(s.season)}</span>
                    </span>
                  ))}
                  {lost > 0 && <div className="text-[0.85rem] italic text-bad">{lost} player-season{lost === 1 ? "" : "s"} missing from the current data</div>}
                </div>
                <div className="flex flex-wrap gap-2 md:col-span-3 md:justify-end">
                  {confirming === r.id ? (
                    <>
                      <span className="self-center text-[0.9rem]">Delete for good?</span>
                      <button type="button" autoFocus onClick={() => { remove(r.id); setConfirming(null); }} className="label bg-bad px-3 py-1.5 text-[0.72rem] text-paper">
                        Delete
                      </button>
                      <button type="button" onClick={() => setConfirming(null)} className="label border border-ink px-3 py-1.5 text-[0.72rem] hover:bg-wood">
                        Keep
                      </button>
                    </>
                  ) : (
                    <>
                      <Link href={`/lab?r=${r.id}&c=${r.challengeId ?? ""}`} className="label bg-ink px-3 py-1.5 text-[0.72rem] text-paper hover:bg-accent">Open in Lab</Link>
                      <Link href={`/arena?a=${r.id}`} className="label border border-ink px-3 py-1.5 text-[0.72rem] hover:bg-wood">Compare</Link>
                      <button type="button" onClick={() => setConfirming(r.id)} className="label border border-rule px-3 py-1.5 text-[0.72rem] text-muted hover:border-bad hover:text-bad">
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
