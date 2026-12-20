"use client";
// The box score of a game still being played (lib/call.ts liveBox()): both teams' lines so far, with a mark for
// who is on the floor and the last scorer's row shaded. On Home it is folded into one bar under the court.
import { useEffect, useMemo, useRef } from "react";
import { liveBox, type LiveLine, type LiveTeam } from "@/lib/call";
import { landed } from "@/lib/choreo";
import type { Game, League } from "@/lib/league";
import { liveMs, timeline } from "@/lib/pace";
import { lastName, shortNames } from "@/lib/story";
import { seasonLabel } from "@/lib/types";
import { kits } from "./floor";

const HEADS = ["PTS", "FG", "3P", "FT", "REB", "AST", "TO", "+/−"];

function Side({ L, t, side, color, last }: { L: League; t: LiveTeam; side: number; color: string; last: string | null }) {
  const sum = (f: (l: LiveLine) => number) => t.lines.reduce((x, l) => x + f(l), 0);
  // on a phone a line is a last name and its figures, so all eight columns fit or nearly; the name stays put if they slide
  const short = shortNames(t.lines.flatMap((b) => { const s = L.U.stintById.get(b.id); return s ? [s] : []; }));
  return (
    <div className="min-w-0">
      <h3 className="display mb-1 flex items-baseline justify-between text-[1.15rem]">
        <span className="flex items-center gap-2"><span className="inline-block h-3 w-3 rounded-full border-2 border-ink" style={{ background: color }} aria-hidden="true" />{t.name}</span>
        <span className="num text-xl">{t.pts}</span>
      </h3>
      <div className="overflow-x-auto">
        <table className="w-full text-[0.8rem] sm:min-w-[27rem] sm:text-[0.86rem]">
          <thead>
            <tr className="label border-b border-ink text-left text-[0.62rem] text-muted">
              <th scope="col" className="sticky left-0 bg-sheet py-1 font-normal">Player</th>
              {HEADS.map((h) => <th key={h} scope="col" className="whitespace-nowrap py-1 pl-1.5 text-right font-normal last:pl-2.5">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {t.lines.map((b) => {
              const s = L.U.stintById.get(b.id);
              const hot = last === `${side}:${b.id}`;
              return (
                <tr key={b.id} className={`border-b border-rule ${hot ? "bg-[#f2ead7]" : "bg-sheet"}`}>
                  <th scope="row" className={`sticky left-0 whitespace-nowrap bg-inherit py-1 pr-1 text-left sm:pr-2 ${b.on ? "font-semibold" : "font-normal text-ink-2"}`}>
                    <span className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle ${b.on ? "bg-ink" : "bg-transparent"}`} title={b.on ? "On the floor" : undefined} aria-hidden="true" />
                    <span className="sm:hidden">{short.get(b.id) ?? b.id}</span><span className="max-sm:hidden">{s?.player.name ?? b.id} <span className="num text-[0.68rem] font-normal text-muted">{s ? seasonLabel(s.season).slice(2) : ""}</span></span>
                    {b.on && <span className="sr-only"> (on the floor)</span>}
                  </th>
                  <td className="num py-1 pl-1.5 text-right font-semibold">{b.pts}</td>
                  <td className="num py-1 pl-1.5 text-right text-muted">{b.fgm}-{b.fga}</td>
                  <td className="num py-1 pl-1.5 text-right text-muted">{b.tpm}-{b.tpa}</td>
                  <td className="num py-1 pl-1.5 text-right text-muted">{b.ftm}-{b.fta}</td>
                  <td className="num py-1 pl-1.5 text-right">{b.reb}</td>
                  <td className="num py-1 pl-1.5 text-right">{b.ast}</td>
                  <td className="num py-1 pl-1.5 text-right text-muted">{b.tov}</td>
                  <td className={`num py-1 pl-2.5 text-right ${b.pm > 0 ? "text-ok" : b.pm < 0 ? "text-bad" : "text-muted"}`}>{b.pm > 0 ? `+${b.pm}` : b.pm}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-ink font-semibold">
              <th scope="row" className="label sticky left-0 bg-sheet py-1 text-left text-[0.62rem]">Team</th>
              <td className="num py-1 pl-1.5 text-right">{t.pts}</td>
              <td className="num py-1 pl-1.5 text-right">{sum((l) => l.fgm)}-{sum((l) => l.fga)}</td>
              <td className="num py-1 pl-1.5 text-right">{sum((l) => l.tpm)}-{sum((l) => l.tpa)}</td>
              <td className="num py-1 pl-1.5 text-right">{sum((l) => l.ftm)}-{sum((l) => l.fta)}</td>
              <td className="num py-1 pl-1.5 text-right">{sum((l) => l.reb)}</td>
              <td className="num py-1 pl-1.5 text-right">{sum((l) => l.ast)}</td>
              <td className="num py-1 pl-1.5 text-right">{sum((l) => l.tov)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

/**
 * The box score of a game in motion, open from the start: its bar names the leading scorers so far and closes it.
 * A live game is placed by the clock (`now`); a replay passes how many plays have landed (`plays`).
 */
export function LiveBoxBar({ L, g, now, plays }: { L: League; g: Game; now?: number; plays?: number }) {
  const tl = useMemo(() => timeline(L, g), [L, g]);
  const n = plays ?? landed(tl, liveMs(tl, g, now ?? g.tip));
  const box = liveBox(L, g, n);
  const kit = kits(L, g);
  const leaders = [...box.home.lines, ...box.away.lines].filter((l) => l.pts > 0).sort((a, b) => b.pts - a.pts).slice(0, 4)
    .map((l) => `${lastName(L.U.stintById.get(l.id)?.player.name ?? "")} ${l.pts}`);
  // open from the start where there is room; on a phone it starts as its bar, so the rest of the page is not a long way down
  const el = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (el.current && window.matchMedia("(max-width: 639px)").matches) el.current.open = false;
  }, []);
  return (
    <details ref={el} open className="group mt-3 border border-ink bg-sheet">
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2.5 hover:bg-wood/40">
        <span className="display text-[1.1rem]">Live box score</span>
        <span className="num min-w-0 flex-1 truncate text-[0.8rem] text-ink-2">{leaders.join(" · ")}</span>
        <span className="label text-[0.68rem] text-accent"><span className="group-open:hidden">Open ↓</span><span className="hidden group-open:inline">Close ↑</span></span>
      </summary>
      <div className="grid grid-cols-1 gap-x-8 gap-y-5 border-t border-rule px-3 py-3 lg:grid-cols-2">
        <Side L={L} t={box.away} side={1} color={kit[1]} last={box.last} />
        <Side L={L} t={box.home} side={0} color={kit[0]} last={box.last} />
      </div>
      <p className="border-t border-rule px-3 py-2 text-[0.75rem] italic text-muted">The dot marks who is on the floor; the shaded row scored last. +/− is the score while he was on.</p>
    </details>
  );
}
