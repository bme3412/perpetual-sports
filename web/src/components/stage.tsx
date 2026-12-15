"use client";
// The picture of a game in motion: the player in the play, large, beside a small court. A game is watched for its
// players, so the card is the picture and the court is context: it shows where the play was and keeps the game
// moving between cards. Which plays get a card is decided by lib/feature.ts; the rest pass on the court and in
// the caption under it.
import { nickname, type Game, type League } from "@/lib/league";
import { MOMENT_LABEL } from "@/lib/moments";
import type { Placed, Timeline } from "@/lib/pace";
import { lastName, playLine } from "@/lib/story";
import { seasonLabel } from "@/lib/types";
import { CourtFloor, kits, type Clock } from "./floor";
import { Portrait } from "./Portrait";
import { CountUp } from "./ui";

const one = (v: number | null) => (v == null ? "–" : v.toFixed(1));

/** What a player has done in this game through play `k`. */
function lineThrough(g: Game, side: number, id: string, k: number) {
  let pts = 0, reb = 0, ast = 0, last = 0;
  for (let i = 0; i <= k && i < g.result.plays.length; i++) {
    const p = g.result.plays[i];
    if (p.side === side && p.by === id) { pts += p.pts; if (i === k) last = p.pts; }
    if (p.side === side && p.ast === id) ast++;
    if (p.reb === id && (p.oreb ? p.side : 1 - p.side) === side) reb++;
  }
  return { pts, reb, ast, last };
}

/**
 * `k` is the play on the card (an index into result.plays), or -1 before the first. `pending`: the shot is in
 * the air (a held shot late in a close game), so the card names the shooter and waits.
 */
export function PlayCard({ L, g, tl, k, pending = false }: { L: League; g: Game; tl: Timeline; k: number; pending?: boolean }) {
  const kit = kits(L, g);
  const p = k >= 0 ? g.result.plays[k] : null;
  const s = p ? L.U.stintById.get(p.by) : null;
  if (!p || !s) {
    return (
      <div className="flex h-full min-h-[11rem] flex-col justify-center border border-ink bg-sheet p-5">
        <div className="kicker">Tip-off</div>
        <p className="display mt-2 text-[1.7rem] leading-[1.05] md:text-[2.2rem]">{nickname(L, g.away)} at {nickname(L, g.home)}</p>
      </div>
    );
  }
  const name = (id: string) => lastName(L.U.stintById.get(id)?.player.name ?? "");
  const color = kit[p.side];
  const team = nickname(L, p.side === 0 ? g.home : g.away);
  const through = lineThrough(g, p.side, p.by, pending ? k - 1 : k);
  const line = playLine(L, g, p, k > 0 ? g.result.plays[k - 1].home - g.result.plays[k - 1].away : 0);
  const moment: Placed | undefined = pending ? undefined : tl.moments.find((m) => m.play === k && m.kind !== "quarter");
  const three = p.kind === "three" || p.kind === "miss3";
  const action = pending ? (three ? "For three…" : "Puts it up…")
    : p.kind === "three" ? "Three!"
    : p.kind === "two" ? "Scores."
    : p.kind === "ft" ? (p.pts === 2 ? "Both free throws." : "One of two at the line.")
    : line.text;
  const round = !pending && [20, 30, 40, 50, 60].find((n) => through.pts - through.last < n && through.pts >= n);
  return (
    <div key={`${k}-${pending}`} className="land flex h-full min-h-[11rem] gap-4 border border-ink bg-sheet p-3 md:gap-5 md:p-4" style={{ boxShadow: `inset 6px 0 0 ${color}` }}>
      <Portrait pid={s.pid} name={s.player.name} color={color} size={132} className="ml-1.5 self-center md:ml-2" />
      <div className="flex min-w-0 flex-1 flex-col justify-center">
        <div className="label flex flex-wrap items-baseline gap-x-2 text-[0.68rem] text-muted">
          <span>{team} · {seasonLabel(s.season)}</span>
          {moment && <span className="bg-accent px-1 py-px text-paper">{MOMENT_LABEL[moment.kind]} · {moment.title}</span>}
          {round && <span className="bg-ink px-1 py-px text-paper">{round} points</span>}
        </div>
        <div className="display mt-1 truncate text-[1.6rem] leading-[1.02] md:text-[2.3rem]">{s.player.name}</div>
        <p className="mt-1.5 text-[1.15rem] leading-tight md:text-[1.4rem]">
          <span className={`font-semibold ${pending ? "animate-pulse text-accent" : ""}`}>{action}</span>
          {!pending && p.ast && <span className="text-ink-2"> From {name(p.ast)}.</span>}
          {!pending && line.state && <span className={line.key ? " font-semibold text-accent" : " text-ink-2"}> {line.state}</span>}
        </p>
        <dl className="mt-3 flex items-end gap-5">
          <div>
            <dd className="num text-[2rem] leading-none md:text-[2.6rem]"><CountUp key={k} from={through.pts - through.last} to={through.pts} ms={500} /></dd>
            <dt className="label mt-1 text-[0.68rem] text-muted">Points</dt>
          </div>
          <div><dd className="num text-[1.2rem] leading-none">{through.reb}</dd><dt className="label mt-1 text-[0.68rem] text-muted">Reb</dt></div>
          <div><dd className="num text-[1.2rem] leading-none">{through.ast}</dd><dt className="label mt-1 text-[0.68rem] text-muted">Ast</dt></div>
          <div className="ml-auto text-right" title="His real average that season">
            <dd className="num text-[1.2rem] leading-none text-ink-2">{one(s.ppg)}</dd>
            <dt className="label mt-1 text-[0.68rem] text-muted">Real season ppg</dt>
          </div>
        </dl>
      </div>
    </div>
  );
}

/** The card and the court side by side (stacked on a narrow screen), with the score over them. */
export function Showcase({ L, g, clock, k, pending, moment, bug }: {
  L: League; g: Game; clock: Clock; k: number; pending?: boolean; moment?: Placed | null; bug: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex justify-center">{bug}</div>
      <div className="mt-2 grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:items-stretch">
        <PlayCard L={L} g={g} tl={clock.tl} k={k} pending={pending} />
        <CourtFloor L={L} g={g} mode="play" compact clock={clock} moment={moment} note={false} />
      </div>
    </div>
  );
}
