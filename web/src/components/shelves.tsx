"use client";
// Shelves: rows of player-seasons to browse, one row per challenge, each card led by a line saying why that
// season is on the shelf (lib/shelves.ts, lib/cardStory.ts).
import { useMemo, useState } from "react";
import { CATEGORIES } from "@/lib/challenges";
import { OBJECTIVES } from "@/lib/optimizer";
import { FEATURED, type Shelf, type ShelfCard, type ShelfGroup, buildShelf, shelfChallenges } from "@/lib/shelves";
import type { Universe } from "@/lib/types";
import { seasonLabel } from "@/lib/types";
import { Portrait } from "@/components/Portrait";
import { eraOf, franchiseColor } from "@/components/ui";

const GROUPS: ShelfGroup[] = [FEATURED, ...CATEGORIES.filter((c) => shelfChallenges(c).length > 0)];
const FIRST = 4; // shelves shown before "more"

/** A player-season as a story: the line leads, the rating and portrait follow. */
export function StoryCard({ U, card, rank, short, picked, onRoster, onPick }: {
  U: Universe; card: ShelfCard; rank: number; short: string; picked: boolean; onRoster: boolean; onPick: () => void;
}) {
  const { s, score, line } = card;
  const archive = eraOf(s.season) === "archive";
  const color = archive ? "#6b5537" : franchiseColor(U, s.fr);
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={picked}
      className={`group flex h-full w-[15.5rem] flex-none snap-start flex-col border bg-sheet text-left transition-transform ${picked ? "-translate-y-0.5 border-ink shadow-[4px_4px_0_var(--ink)]" : "border-[#cbbfa6] shadow-[2px_2px_0_#cbbfa6] hover:-translate-y-0.5"}`}
      style={archive ? { background: "#efe5cf" } : undefined}
    >
      <span className="block h-[3px] w-full" style={{ background: color }} />
      <span className="flex flex-1 flex-col px-3 pb-3 pt-2.5">
        <span className="flex items-baseline justify-between gap-2">
          <span className="num text-[0.72rem]" style={{ color }}>
            <span className="text-muted">{rank}</span> · {seasonLabel(s.season)} · {s.team}
          </span>
          <span className="num text-[0.72rem] text-muted" title="The score this shelf is ordered by">
            <span className="text-[0.95rem] text-ink">{Math.round(score)}</span> {short}
          </span>
        </span>
        <span className="mt-2 flex items-center gap-2.5">
          <Portrait pid={s.pid} name={s.player.name} color={color} size={40} />
          <span className="display min-w-0 text-[1.25rem] leading-[1.05]">{s.player.name}</span>
        </span>
        <span className="mt-2.5 block text-[0.98rem] leading-snug text-ink-2">{line}</span>
        {onRoster && <span className="label mt-auto pt-2 text-[0.66rem] text-ok">On your roster</span>}
      </span>
    </button>
  );
}

function ShelfRow({ U, shelf, pickedId, rosterPids, onPick, onBuild }: {
  U: Universe; shelf: Shelf; pickedId: string | null; rosterPids: Set<string>;
  onPick: (card: ShelfCard, shelf: Shelf) => void; onBuild: (challengeId: string) => void;
}) {
  const c = shelf.challenge;
  const obj = OBJECTIVES[c.objective];
  return (
    <section aria-label={c.title} className="mt-7 first:mt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="display text-[1.55rem] leading-tight">{c.title}</h3>
        <div className="label text-[0.7rem] text-muted">
          {shelf.players.toLocaleString()} players · best season each, by {obj.label.toLowerCase()} ·{" "}
          <button type="button" onClick={() => onBuild(c.id)} className="label text-[0.7rem] text-ink underline decoration-accent decoration-2 underline-offset-4 hover:text-accent">
            Build this team →
          </button>
        </div>
      </div>
      {/* the strip scrolls sideways; padding keeps card shadows and the lift on hover from being clipped */}
      <div className="-mx-1 mt-2 flex snap-x gap-3 overflow-x-auto px-1 pb-3 pt-1" role="list">
        {shelf.cards.map((card, i) => (
          <div key={card.s.id} role="listitem" className="flex">
            <StoryCard
              U={U} card={card} rank={i + 1} short={obj.short}
              picked={pickedId === card.s.id} onRoster={rosterPids.has(card.s.pid)}
              onPick={() => onPick(card, shelf)}
            />
          </div>
        ))}
        {!shelf.cards.length && <p className="italic text-muted">No player-season qualifies.</p>}
      </div>
    </section>
  );
}

export function Shelves({ U, pickedId, rosterPids, onPick, onBuild }: {
  U: Universe; pickedId: string | null; rosterPids: Set<string>;
  onPick: (card: ShelfCard, shelf: Shelf) => void; onBuild: (challengeId: string) => void;
}) {
  const [group, setGroup] = useState<ShelfGroup>(FEATURED);
  const [all, setAll] = useState(false);
  const shelves = useMemo(() => shelfChallenges(group).map((c) => buildShelf(c, U)), [group, U]);
  const shown = all ? shelves : shelves.slice(0, FIRST);
  return (
    <section aria-labelledby="shelves-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 id="shelves-title" className="display text-[1.7rem]">Browse the archive</h2>
        <div className="flex flex-wrap gap-x-5 gap-y-1" role="group" aria-label="Shelf category">
          {GROUPS.map((g) => (
            <button
              key={g} type="button" aria-pressed={g === group}
              onClick={() => { setGroup(g); setAll(false); }}
              className={`label text-[0.75rem] ${g === group ? "text-ink underline decoration-accent decoration-2 underline-offset-[6px]" : "text-muted hover:text-ink"}`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>
      {shown.map((sh) => (
        <ShelfRow key={sh.challenge.id} U={U} shelf={sh} pickedId={pickedId} rosterPids={rosterPids} onPick={onPick} onBuild={onBuild} />
      ))}
      {shelves.length > FIRST && (
        <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all} className="label mt-4 border border-ink px-3 py-2 text-[0.75rem] hover:bg-wood">
          {all ? "Show fewer shelves" : `Show ${shelves.length - FIRST} more shelves`}
        </button>
      )}
    </section>
  );
}
