"use client";
// The picture of a game in motion: the court, with the ten players on it as faces, and beside it the running
// call of the game (lib/call.ts), each line with the face of the man in the play. The court sits in an arena:
// while a game is being played the surround is dark and the lamps over the floor are on; between games the
// house lights are up (components/channel.tsx).
import type { Game, League } from "@/lib/league";
import { callLines } from "@/lib/call";
import { landed } from "@/lib/choreo";
import type { Placed, Timeline } from "@/lib/pace";
import { lastName } from "@/lib/story";
import { CourtFloor, kits, type Clock } from "./floor";
import { Portrait } from "./Portrait";

/**
 * The court and the panel beside it (stacked on a narrow screen). `lit`: a game is on, so the surround is dark.
 * `lamps` is how many of the two banks over the floor are on: both while a game plays, coming on one after the
 * other before tip-off, none between games.
 */
export function Arena({ lit, lamps = lit ? 2 : 0, court, side }: { lit: boolean; lamps?: number; court: React.ReactNode; side: React.ReactNode }) {
  return (
    <div className={`p-2.5 transition-colors duration-700 md:p-3 ${lit ? "bg-[#2a2e35]" : "border border-rule bg-sheet"}`}>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <div className="min-w-0 self-center">
          <div className="mb-2 flex justify-center gap-[4%]" aria-hidden="true">
            {Array.from({ length: 6 }, (_, i) => {
              const on = i < 3 ? lamps >= 1 : lamps >= 2;
              return (
                <span key={i} className="h-1.5 w-[10%] transition-all duration-500"
                  style={{ background: on ? "#fffbe8" : lit ? "#4a505a" : "var(--rule)", boxShadow: on ? "0 0 16px 5px rgba(255,246,200,0.7)" : "none" }} />
              );
            })}
          </div>
          {court}
        </div>
        {/* beside the court the panel is exactly as tall as it; stacked under it, a fixed height */}
        <div className="relative min-h-[17rem] md:min-h-0">
          <div className="absolute inset-0 overflow-hidden bg-sheet">{side}</div>
        </div>
      </div>
    </div>
  );
}

/**
 * The running call: the latest plays, newest at the top. `n` plays have landed; `pending` is a shot in the air
 * (a held shot late in a close game), named before it falls. `every`: the game is at watching pace, so every
 * play has a line.
 */
export function Call({ L, g, tl, n, every, pending }: { L: League; g: Game; tl: Timeline; n: number; every: boolean; pending: number | null }) {
  const kit = kits(L, g);
  const lines = callLines(L, g, tl, n, every);
  const up = pending != null ? g.result.plays[pending] : null;
  const shooter = up ? L.U.stintById.get(up.by) : null;
  return (
    <div className="flex h-full flex-col px-3 py-2">
      <div className="flex items-baseline justify-between border-b border-ink pb-1.5">
        <span className="display text-[1.15rem]">The call</span>
        <span className="label text-[0.68rem] text-muted">Newest first</span>
      </div>
      <ol className="min-h-0 flex-1 overflow-hidden" aria-live="off">
        {up && shooter && (
          <li className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-2.5 border-b border-rule py-2">
            <Portrait pid={shooter.pid} name={shooter.player.name} color={kit[up.side]} size={40} className="rounded-full" />
            <p className="animate-pulse text-[1.05rem] font-semibold leading-snug text-accent">
              {lastName(shooter.player.name)} {up.kind === "three" || up.kind === "miss3" ? "for three…" : "puts it up…"}
            </p>
          </li>
        )}
        {lines.map((l, i) => (
          <li key={l.k} className={`grid grid-cols-[2.5rem_minmax(0,1fr)] gap-2.5 border-b border-rule py-2 ${i === 0 ? "land" : ""}`}>
            <span className="relative block self-start">
              {l.hot > 0 && <span className="flame" style={{ inset: "-55% -22% -12%" }} aria-hidden="true" />}
              <Portrait pid={l.pid} name={l.name} color={kit[l.side]} size={i === 0 && !up ? 40 : 34} className="relative rounded-full" />
            </span>
            <div className="min-w-0">
              <div className="num text-[0.68rem] text-muted">{l.clock} · {l.score}{l.hot > 0 && <span className="label ml-2 text-[0.62rem] text-accent">{l.hot} straight</span>}</div>
              <p className={`leading-snug ${l.big ? "text-[1.05rem] font-semibold" : "text-[0.95rem]"}`}>
                {l.text}
                {l.state && <span className={l.key ? " text-accent" : " font-normal text-ink-2"}> {l.state}</span>}
                {l.key === "lead" && <span className="label ml-2 text-[0.68rem] text-accent">Lead change</span>}
              </p>
              {l.say && <p className="mt-0.5 text-[0.88rem] italic leading-snug text-ink-2">{l.say}</p>}
            </div>
          </li>
        ))}
        {!up && lines.length === 0 && <li className="py-3 text-[1rem] italic text-muted">Tip-off.</li>}
      </ol>
    </div>
  );
}

/**
 * A game in motion: the score over the arena. `k` and `pending` are the play the clock is held on, if it is
 * (a shot in the air); `lit` is false for a reel of a game that is over, which plays with the house lights up.
 */
export function Showcase({ L, g, clock, k, pending, moment, bug, lit = true, every = false }: {
  L: League; g: Game; clock: Clock; k: number; pending?: boolean; moment?: Placed | null; bug: React.ReactNode; lit?: boolean; every?: boolean;
}) {
  const n = landed(clock.tl, clock.ms);
  return (
    <div>
      <div className="flex justify-center">{bug}</div>
      <div className="mt-2">
        <Arena lit={lit}
          court={<CourtFloor L={L} g={g} mode="play" compact clock={clock} moment={moment} note={false} lit={lit} />}
          side={<Call L={L} g={g} tl={clock.tl} n={n} every={every} pending={pending && k >= 0 ? k : null} />} />
      </div>
    </div>
  );
}
