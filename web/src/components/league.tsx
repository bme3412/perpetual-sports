"use client";
import Link from "next/link";
import { RULE_SETS } from "@/lib/matchup";
import { ROUNDS, entrants, finalOf, nickname, statusOf, type Game, type League, type Tournament } from "@/lib/league";
import { gameStats, type PlayerLine, type TeamStats } from "@/lib/recap";
import { seasonLabel } from "@/lib/types";
import { TeamMark } from "./Mark";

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
  // the team's mark (components/Mark.tsx) stands where a swatch of its colors used to
  const body = (
    <span className="inline-flex max-w-full min-w-0 items-center gap-2">
      <TeamMark team={t} size={size === "lg" ? 34 : size === "sm" ? 20 : 24} />
      {/* a tag is a label, not a sentence: "Duke", where prose says "the Duke alumni" */}
      <span className={`display ${text} -mb-[0.14em] truncate pb-[0.14em] leading-none`}>{t.kind === "college" ? nickname(L, id).replace(/ alumni$/, "") : nickname(L, id)}</span>
    </span>
  );
  return link && !t.guest ? <Link href={`/league?t=${encodeURIComponent(id)}`} className="max-w-full min-w-0 hover:text-accent">{body}</Link> : body;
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

/**
 * Where a cup's day is heading: its Final, when it tips (in the reader's own time) and who is in it once the
 * semifinals are over. Nothing once the Final has been played.
 */
export function FinalNote({ L, T, now }: { L: League; T: Tournament; now: number }) {
  const f = finalOf(T);
  const s = statusOf(f, now);
  if (s === "final") return null;
  const [a, b] = entrants(T, ROUNDS - 1, 0, now);
  const who = a && b ? <>: the {nickname(L, a)} v the {nickname(L, b)}</> : null;
  if (s === "live") return <>The Final is on{who}</>;
  return <>The Final{who}{who ? "," : " tips"} at {tipText(f.tip)}, in <Countdown to={f.tip} now={now} /></>;
}

export function BoxScore({ L, g }: { L: League; g: Game }) {
  const S = gameStats(L, g);
  const quarters = g.result.quarters[0].length;
  const pc = (m: number, a: number) => (a ? `${Math.round((m / a) * 100)}%` : "–");
  const side = (t: TeamStats) => {
    const starters = t.lines.filter((l) => l.starter), bench = t.lines.filter((l) => !l.starter);
    const row = (b: PlayerLine) => {
      const s = L.U.stintById.get(b.id)!;
      return (
        <tr key={b.id} className="border-b border-rule">
          <td className="py-1 pr-2">
            <Link href={`/league?t=${encodeURIComponent(t.id)}`} className="hover:text-accent">{s.player.name}</Link>{" "}
            <span className="label text-[0.6rem] text-muted">{s.pos ?? ""}</span>{" "}
            <span className="num text-[0.68rem] text-muted">{seasonLabel(s.season).slice(2)}</span>
          </td>
          <td className="num py-1 text-right text-muted">{b.min}</td>
          <td className="num py-1 text-right font-semibold">{b.pts}</td>
          <td className="num py-1 text-right text-muted">{b.fgm}-{b.fga}</td>
          <td className="num py-1 text-right text-muted">{b.tpm}-{b.tpa}</td>
          <td className="num py-1 text-right text-muted">{b.ftm}-{b.fta}</td>
          <td className="num py-1 text-right text-muted">{b.oreb}</td>
          <td className="num py-1 text-right">{b.reb}</td>
          <td className="num py-1 text-right">{b.ast}</td>
          <td className="num py-1 text-right text-muted">{b.tov}</td>
          <td className={`num py-1 text-right ${b.pf >= 6 ? "font-semibold text-bad" : "text-muted"}`} title={b.pf >= 6 ? "Fouled out" : undefined}>{b.pf}</td>
          <td className={`num py-1 text-right ${b.pm == null ? "text-muted" : b.pm > 0 ? "text-ok" : b.pm < 0 ? "text-bad" : "text-muted"}`}>{b.pm == null ? "–" : b.pm > 0 ? `+${b.pm}` : b.pm}</td>
        </tr>
      );
    };
    const head = (label: string) => (
      <tr className="label border-b border-ink text-left text-[0.62rem] text-muted">
        <th className="py-1 font-normal">{label}</th>
        {["MIN", "PTS", "FG", "3P", "FT", "OREB", "REB", "AST", "TO", "PF", "+/−"].map((h) => <th key={h} className="py-1 text-right font-normal">{h}</th>)}
      </tr>
    );
    return (
      <div>
        <div className="mb-1 flex items-baseline justify-between"><TeamTag L={L} id={t.id} /><span className="num text-xl">{t.pts}</span></div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-[0.86rem]">
            <thead>{head("Starters")}</thead>
            <tbody>{starters.map(row)}</tbody>
            {bench.length > 0 && <tbody>{head("Bench")}{bench.map(row)}</tbody>}
            <tbody>
              {t.dnp.map((id) => (
                <tr key={id} className="border-b border-rule text-muted">
                  <td className="py-1 pr-2">{L.U.stintById.get(id)?.player.name}</td>
                  <td colSpan={11} className="label py-1 text-right text-[0.62rem]">Did not play</td>
                </tr>
              ))}
              <tr className="border-t-2 border-ink font-semibold">
                <td className="label py-1.5 text-[0.65rem]">Totals</td>
                <td />
                <td className="num py-1.5 text-right">{t.pts}</td>
                <td className="num py-1.5 text-right">{t.fgm}-{t.fga}</td>
                <td className="num py-1.5 text-right">{t.tpm}-{t.tpa}</td>
                <td className="num py-1.5 text-right">{t.ftm}-{t.fta}</td>
                <td className="num py-1.5 text-right">{t.oreb}</td>
                <td className="num py-1.5 text-right">{t.reb}</td>
                <td className="num py-1.5 text-right">{t.ast}</td>
                <td className="num py-1.5 text-right">{t.tov}</td>
                <td className="num py-1.5 text-right">{t.lines.reduce((s, l) => s + l.pf, 0)}</td>
                <td />
              </tr>
              <tr className="text-muted">
                <td />
                <td />
                <td />
                <td className="num py-0.5 text-right text-[0.78rem]">{pc(t.fgm, t.fga)}</td>
                <td className="num py-0.5 text-right text-[0.78rem]">{pc(t.tpm, t.tpa)}</td>
                <td className="num py-0.5 text-right text-[0.78rem]">{pc(t.ftm, t.fta)}</td>
                <td colSpan={6} />
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    );
  };
  const rows: [string, (t: TeamStats) => string][] = [
    ["Field goals", (t) => `${t.fgm}-${t.fga} · ${pc(t.fgm, t.fga)}`],
    ["Threes", (t) => `${t.tpm}-${t.tpa} · ${pc(t.tpm, t.tpa)}`],
    ["Free throws", (t) => `${t.ftm}-${t.fta} · ${pc(t.ftm, t.fta)}`],
    ["Rebounds (offensive)", (t) => `${t.reb} (${t.oreb})`],
    ["Assists", (t) => String(t.ast)],
    ["Turnovers", (t) => String(t.tov)],
    ["Second-chance points", (t) => String(t.second)],
    ["Points off turnovers", (t) => String(t.offTov)],
    ["Bench points", (t) => String(t.bench)],
    ["Biggest lead", (t) => (t.bigLead > 0 ? String(t.bigLead) : "–")],
    ["Longest run", (t) => `${t.bestRun}–0`],
  ];
  return (
    <div>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="lg:col-span-5">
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
          <p className="mt-3 text-[0.85rem] text-muted">
            Lead changes {S.leadChanges} · times tied {S.ties}
          </p>
        </div>
        <div className="lg:col-span-7">
          <table className="w-full text-[0.88rem]">
            <thead>
              <tr className="label border-b border-ink text-[0.65rem] text-muted">
                <th className="py-1 text-left font-normal">Team stats</th>
                <th className="py-1 text-right font-normal">{nickname(L, g.away)}</th>
                <th className="py-1 text-right font-normal">{nickname(L, g.home)}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, f]) => (
                <tr key={label} className="border-b border-rule">
                  <td className="py-1 text-ink-2">{label}</td>
                  <td className="num py-1 text-right">{f(S.away)}</td>
                  <td className="num py-1 text-right">{f(S.home)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="mt-8 grid grid-cols-1 gap-8 xl:grid-cols-2">
        {side(S.away)}
        {side(S.home)}
      </div>
      <p className="mt-3 text-[0.8rem] italic text-muted">
        Simulated. Minutes follow what each man really played, bent by the game: starters close a tight one, benches empty in a rout, and fouls sit a man down. +/− is the score while he was on the floor.
      </p>
    </div>
  );
}
