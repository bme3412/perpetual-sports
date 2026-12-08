"use client";
import Link from "next/link";
import { RULE_SETS } from "@/lib/matchup";
import {
  PLAYOFF_ROUNDS, REG_DAYS, ROUND_DAYS, ROUND_NAMES, nickname, recap, type Headline, type League, type PlayedGame, type SeasonState, type StandingRow,
} from "@/lib/league";
import type { BoxLine } from "@/lib/sim";
import { seasonLabel } from "@/lib/types";

export const eraName = (id: string) => RULE_SETS.find((r) => r.id === id)?.label ?? id;

/** Every simulated number carries this label. */
export function SimLabel({ className = "" }: { className?: string }) {
  return (
    <Link href="/methodology#league" className={`label text-[0.62rem] text-muted underline decoration-dotted underline-offset-2 hover:text-ink ${className}`}>
      Exhibition simulation · unvalidated model
    </Link>
  );
}

export function TeamTag({ L, id, size = "md", link = true }: { L: League; id: string; size?: "sm" | "md" | "lg"; link?: boolean }) {
  const t = L.teamById.get(id)!;
  const text = size === "lg" ? "text-[1.6rem]" : size === "sm" ? "text-[0.95rem]" : "text-[1.15rem]";
  const body = (
    <span className="inline-flex items-center gap-2">
      <span className="inline-block h-3 w-3 shrink-0" style={{ background: t.c1, boxShadow: `inset -4px 0 0 ${t.c2}` }} aria-hidden="true" />
      <span className={`display ${text} leading-none`}>{nickname(L, id)}</span>
    </span>
  );
  return link ? <Link href={`/league?t=${id}`} className="hover:text-accent">{body}</Link> : body;
}

export function Countdown({ to, now }: { to: number; now: number }) {
  const ms = Math.max(0, to - now);
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return <span className="num">{h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`}</span>;
}

/** A final score, with a one-line recap and a link to the box score. */
export function FinalCard({ L, g, showRecap = true }: { L: League; g: PlayedGame; showRecap?: boolean }) {
  const row = (id: string, score: number, isHome: boolean) => (
    <div className={`flex items-baseline justify-between gap-3 ${g.winner === id ? "" : "text-muted"}`}>
      <span className="flex items-baseline gap-2">
        <TeamTag L={L} id={id} />
        {isHome && <span className="label text-[0.55rem] text-muted">home</span>}
      </span>
      <span className={`num text-[1.25rem] ${g.winner === id ? "font-semibold" : ""}`}>{score}</span>
    </div>
  );
  return (
    <div className="border border-[#cbbfa6] bg-sheet px-3 py-2.5">
      <div className="label mb-1.5 flex justify-between gap-2 text-[0.58rem] text-muted">
        <span>{g.playoff ? `Game ${g.playoff.game}` : "Final"}{g.result.overtimes ? ` · ${g.result.overtimes > 1 ? `${g.result.overtimes}OT` : "OT"}` : ""}</span>
        <span>{eraName(g.era)}</span>
      </div>
      {row(g.away, g.awayScore, false)}
      {row(g.home, g.homeScore, true)}
      {showRecap && <p className="mt-2 border-t border-rule pt-1.5 text-[0.85rem] italic leading-snug text-ink-2">{recap(L, g)}</p>}
      <Link href={`/league?g=${g.id}`} className="label mt-1 inline-block text-[0.6rem] text-accent hover:underline">Box score →</Link>
    </div>
  );
}

export function UpcomingCard({ L, home, away, era, label }: { L: League; home: string; away: string; era: string; label?: string }) {
  return (
    <div className="border border-dashed border-[#cbbfa6] px-3 py-2.5">
      <div className="label mb-1.5 flex justify-between gap-2 text-[0.58rem] text-muted">
        <span>{label ?? "Next up"}</span>
        <span>{eraName(era)}</span>
      </div>
      <div className="flex flex-col gap-1">
        <TeamTag L={L} id={away} />
        <span className="flex items-baseline gap-2"><TeamTag L={L} id={home} /><span className="label text-[0.55rem] text-muted">home</span></span>
      </div>
    </div>
  );
}

export function StandingsTable({ L, rows, compact = false, highlight }: { L: League; rows: StandingRow[]; compact?: boolean; highlight?: string }) {
  return (
    <table className="w-full text-[0.95rem]">
      <thead>
        <tr className="label border-b border-ink text-left text-[0.6rem] text-muted">
          <th className="py-1 pr-2 font-normal">#</th>
          <th className="py-1 font-normal">Team</th>
          <th className="py-1 text-right font-normal">W</th>
          <th className="py-1 text-right font-normal">L</th>
          <th className="py-1 text-right font-normal">GB</th>
          {!compact && (
            <>
              <th className="hidden py-1 text-right font-normal sm:table-cell">Home</th>
              <th className="hidden py-1 text-right font-normal sm:table-cell">L10</th>
              <th className="py-1 text-right font-normal">Strk</th>
              <th className="hidden py-1 text-right font-normal md:table-cell">Diff</th>
            </>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const gp = r.w + r.l;
          return (
            <tr key={r.id} className={`border-b border-rule ${r.seed === 8 && !compact ? "border-b-ink" : ""} ${highlight === r.id ? "bg-wood/50" : ""}`}>
              <td className="num py-1.5 pr-2 text-xs text-muted">{r.seed}</td>
              <td className="py-1.5"><TeamTag L={L} id={r.id} size="sm" /></td>
              <td className="num py-1.5 text-right">{r.w}</td>
              <td className="num py-1.5 text-right">{r.l}</td>
              <td className="num py-1.5 text-right text-muted">{r.gb === 0 ? "—" : r.gb.toFixed(1)}</td>
              {!compact && (
                <>
                  <td className="num hidden py-1.5 text-right text-muted sm:table-cell">{r.hw}-{r.hl}</td>
                  <td className="num hidden py-1.5 text-right text-muted sm:table-cell">{r.last10}</td>
                  <td className="num py-1.5 text-right">{r.streak}</td>
                  <td className={`num hidden py-1.5 text-right md:table-cell ${r.pf - r.pa >= 0 ? "text-ok" : "text-bad"}`}>{gp ? `${r.pf - r.pa >= 0 ? "+" : ""}${((r.pf - r.pa) / gp).toFixed(1)}` : "—"}</td>
                </>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function HeadlineList({ items }: { items: Headline[] }) {
  if (!items.length) return <p className="italic text-muted">The season is just getting started.</p>;
  return (
    <ul className="space-y-2.5">
      {items.map((h, i) => (
        <li key={i} className={`border-l-2 pl-3 text-[1.02rem] leading-snug ${h.kind === "champion" ? "border-accent font-semibold" : h.kind === "upset" ? "border-accent" : "border-ink"}`}>
          {h.gameId ? <Link href={`/league?g=${h.gameId}`} className="hover:underline">{h.text}</Link> : h.text}
        </li>
      ))}
    </ul>
  );
}

export function BoxScore({ L, g }: { L: League; g: PlayedGame }) {
  const quarters = g.result.quarters[0].length;
  const side = (id: string, box: BoxLine[]) => (
    <div>
      <div className="mb-1 flex items-baseline justify-between"><TeamTag L={L} id={id} /><span className="num text-xl">{id === g.home ? g.homeScore : g.awayScore}</span></div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-[0.88rem]">
          <thead>
            <tr className="label border-b border-ink text-left text-[0.58rem] text-muted">
              <th className="py-1 font-normal">Player</th>
              {["MIN", "PTS", "REB", "AST", "FG", "3P", "FT", "TO"].map((h) => <th key={h} className="py-1 text-right font-normal">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {box.map((b, i) => {
              const s = L.U.stintById.get(b.id)!;
              return (
                <tr key={b.id} className={`border-b border-rule ${i === 4 ? "border-b-ink" : ""}`}>
                  <td className="py-1">
                    <Link href={`/time-machine?p=${s.pid}`} className="hover:underline">{s.player.name}</Link>{" "}
                    <span className="num text-[0.7rem] text-muted">{seasonLabel(s.season)}</span>
                  </td>
                  <td className="num py-1 text-right text-muted">{b.min}</td>
                  <td className="num py-1 text-right font-semibold">{b.pts}</td>
                  <td className="num py-1 text-right">{b.reb}</td>
                  <td className="num py-1 text-right">{b.ast}</td>
                  <td className="num py-1 text-right text-muted">{b.fgm}-{b.fga}</td>
                  <td className="num py-1 text-right text-muted">{b.tpm}-{b.tpa}</td>
                  <td className="num py-1 text-right text-muted">{b.ftm}-{b.fta}</td>
                  <td className="num py-1 text-right text-muted">{b.tov}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
  return (
    <div>
      <p className="text-[1.15rem] italic text-ink-2">{recap(L, g)}</p>
      <table className="num mt-4 text-[0.9rem]">
        <thead>
          <tr className="label text-[0.58rem] text-muted">
            <th />
            {Array.from({ length: quarters }, (_, i) => <th key={i} className="px-2 font-normal">{i < 4 ? `Q${i + 1}` : `OT${quarters > 5 ? i - 3 : ""}`}</th>)}
            <th className="px-2 font-normal">T</th>
          </tr>
        </thead>
        <tbody>
          {([[g.away, g.result.quarters[1], g.awayScore], [g.home, g.result.quarters[0], g.homeScore]] as const).map(([id, qs, t]) => (
            <tr key={id}>
              <td className="pr-3 font-serif">{nickname(L, id)}</td>
              {qs.map((q, i) => <td key={i} className="px-2 text-center">{q}</td>)}
              <td className="px-2 text-center font-semibold">{t}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-2">
        {side(g.away, g.result.boxB)}
        {side(g.home, g.result.boxA)}
      </div>
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-[0.85rem] italic text-muted">
        <span>Played under {eraName(g.era).toLowerCase()} rules (the home team&apos;s era).</span>
        <SimLabel />
      </div>
    </div>
  );
}

/** "Season 3 · Day 41 of 82", "Season 3 · Conference finals", "Season 3 · Offseason" */
export function phaseText(st: SeasonState) {
  const d = st.daysPlayed;
  if (d < REG_DAYS) return `Season ${st.season} · Day ${d + 1} of ${REG_DAYS}`;
  if (d < REG_DAYS + ROUND_DAYS * PLAYOFF_ROUNDS && !st.champion) return `Season ${st.season} · ${ROUND_NAMES[Math.floor((d - REG_DAYS) / ROUND_DAYS)]}`;
  return `Season ${st.season} · Offseason`;
}
