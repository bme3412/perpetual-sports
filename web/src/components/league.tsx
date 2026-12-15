"use client";
import Link from "next/link";
import { RULE_SETS } from "@/lib/matchup";
import { nickname, type Game, type League } from "@/lib/league";
import type { BoxLine } from "@/lib/sim";
import { seasonLabel } from "@/lib/types";

export const eraName = (id: string) => RULE_SETS.find((r) => r.id === id)?.label ?? id;

/** Every simulated number carries this label. */
export function SimLabel({ className = "" }: { className?: string }) {
  return (
    <Link href="/methodology#league" className={`label text-[0.68rem] text-muted underline decoration-dotted underline-offset-2 hover:text-ink ${className}`}>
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
      {/* a tag is a label, not a sentence: "Duke", where prose says "the Duke alumni" */}
      <span className={`display ${text} leading-none`}>{t.kind === "college" ? nickname(L, id).replace(/ alumni$/, "") : nickname(L, id)}</span>
    </span>
  );
  return link && !t.guest ? <Link href={`/league?t=${encodeURIComponent(id)}`} className="hover:text-accent">{body}</Link> : body;
}

/** "2h 05m" far out, "4m 12s" inside ten minutes. */
export function Countdown({ to, now }: { to: number; now: number }) {
  const ms = Math.max(0, to - now);
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const sec = Math.floor((ms % 60_000) / 1000);
  const text = d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : m >= 10 ? `${m}m` : `${m}m ${String(sec).padStart(2, "0")}s`;
  return <span className="num">{text}</span>;
}

/** A tip-off time in the reader's own time zone: "3:30 PM". Every game of a cup is within one day. */
export const tipText = (tip: number) => new Date(tip).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export function BoxScore({ L, g }: { L: League; g: Game }) {
  const quarters = g.result.quarters[0].length;
  const side = (id: string, box: BoxLine[]) => (
    <div>
      <div className="mb-1 flex items-baseline justify-between"><TeamTag L={L} id={id} /><span className="num text-xl">{id === g.home ? g.homeScore : g.awayScore}</span></div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[30rem] text-[0.88rem]">
          <thead>
            <tr className="label border-b border-ink text-left text-[0.68rem] text-muted">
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
                    {s.player.name}{" "}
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
      <table className="num text-[0.9rem]">
        <thead>
          <tr className="label text-[0.68rem] text-muted">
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
    </div>
  );
}
