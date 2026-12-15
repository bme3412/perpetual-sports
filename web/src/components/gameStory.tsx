"use client";
// A finished game told as a story (lib/recap.ts feature()): headline and dek, three numbers in big type, the three
// stars of the game, and the recap.
import Link from "next/link";
import { useMemo } from "react";
import type { Game, League, Tournament } from "@/lib/league";
import { feature } from "@/lib/recap";
import { stakes } from "@/lib/story";
import { seasonLabel } from "@/lib/types";
import { Portrait } from "./Portrait";

export function GameFeature({ L, g, T, now }: { L: League; g: Game; T?: Tournament; now: number }) {
  const f = useMemo(() => feature(L, g, !!T), [L, g, T]);
  const color = (side: "w" | "l") => L.teamById.get(side === "w" ? g.winner : g.loser)?.c1 ?? "#34373c";
  return (
    <article className="mt-6">
      <div className="kicker">{f.kicker}</div>
      <h2 className="display mt-2 max-w-5xl text-[2.1rem] leading-[1.02] md:text-[3rem]">{f.headline}</h2>
      <p className="mt-3 max-w-4xl text-[1.15rem] leading-snug text-ink-2 md:text-[1.3rem]">{f.dek}</p>

      <div className="mt-7 grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <dl className="grid grid-cols-3 gap-4 border-y border-ink py-4">
            {f.callouts.map((c) => (
              <div key={c.small}>
                <dd className="display text-[2.2rem] leading-none md:text-[2.8rem]">{c.big}</dd>
                <dt className="label mt-1.5 text-[0.65rem] leading-snug text-muted">{c.small}</dt>
              </div>
            ))}
          </dl>
          <div className="mt-6 space-y-4 text-[1.1rem] leading-relaxed text-ink-2">
            {f.paragraphs.map((p, i) => (
              <p key={i} className={i === 0 ? "text-ink first-letter:float-left first-letter:mr-2 first-letter:font-serif first-letter:text-[3.4rem] first-letter:leading-[0.85]" : ""}>{p}</p>
            ))}
            {T && <p className="border-l-4 border-accent pl-3 text-ink">{stakes(L, T, g, now)}</p>}
          </div>
        </div>

        <aside className="lg:col-span-5">
          <h3 className="label text-[0.72rem] text-muted">Stars of the game</h3>
          <ol className="mt-2 space-y-2">
            {f.stars.map((s, i) => {
              const st = L.U.stintById.get(s.id)!;
              const team = s.side === "w" ? g.winner : g.loser;
              return (
                <li key={s.id} className="flex items-center gap-3 bg-sheet p-2.5" style={{ boxShadow: `inset 4px 0 0 ${color(s.side)}` }}>
                  <span className="num w-5 flex-none text-center text-[1.3rem] text-muted">{i + 1}</span>
                  <Portrait pid={st.pid} name={st.player.name} color={color(s.side)} size={64} />
                  <div className="min-w-0">
                    <div className="display text-[1.15rem] leading-tight">{st.player.name}</div>
                    <div className="label mt-0.5 text-[0.62rem] text-muted">
                      {seasonLabel(st.season)} · <Link href={`/league?t=${encodeURIComponent(team)}`} className="hover:text-accent">{L.teamById.get(team)?.short ?? team}</Link>{s.side === "l" ? " · in defeat" : ""}
                    </div>
                    <div className="num mt-1 text-[0.85rem]">{s.note}</div>
                  </div>
                </li>
              );
            })}
          </ol>
        </aside>
      </div>
    </article>
  );
}
