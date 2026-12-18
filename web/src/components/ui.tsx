"use client";
import Link from "next/link";
import { useLayoutEffect, useRef } from "react";
import type { AttrKey, Stint, Universe } from "@/lib/types";
import { ATTR_LABEL, heightLabel, seasonLabel } from "@/lib/types";
import { useUniverse } from "@/lib/store";
import { creditName, useFaces } from "@/lib/faces";
import { Portrait } from "@/components/Portrait";

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A number that counts to its value when it appears or changes: a result landing. Still under reduced motion. */
export function CountUp({ to, from = 0, ms = 900, className }: { to: number; from?: number; ms?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const text = ref.current?.firstChild; // the text node React owns: only its value is touched
    if (!text || from === to || reducedMotion()) return;
    const t0 = performance.now();
    let raf = 0;
    text.nodeValue = String(from);
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      text.nodeValue = String(Math.round(from + (to - from) * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      text.nodeValue = String(to);
    };
  }, [to, from, ms]);
  return <span ref={ref} className={className}>{to}</span>;
}

export const fmt = {
  pct: (v: number | null) => (v == null ? "—" : v.toFixed(3).replace(/^0/, "")),
  one: (v: number | null) => (v == null ? "—" : v.toFixed(1)),
  int: (v: number | null) => (v == null ? "—" : String(Math.round(v))),
  signed: (v: number | null, d = 1) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(d)}`),
};

/** `failed`: an extra load this page depends on (e.g. the league file), with its own retry. */
export function Loading({ what = "the archive", failed }: { what?: string; failed?: { error: string | null; retry: () => void } }) {
  const u = useUniverse();
  const error = u.error ?? failed?.error ?? null;
  const retry = u.error ? u.retry : failed?.retry ?? u.retry;
  if (error)
    return (
      <div className="py-32 text-center" role="alert">
        <div className="kicker text-bad">{u.error ? "The archive" : what.replace(/^the /, "The ")} did not load</div>
        <div className="display mt-3 text-3xl italic text-muted">{error}</div>
        <button type="button" onClick={retry} className="label mt-6 border border-ink px-4 py-2 text-[0.8rem] hover:bg-wood">
          Try again
        </button>
      </div>
    );
  return (
    <div className="py-32 text-center" role="status" aria-live="polite">
      <div className="kicker">One moment</div>
      <div className="display mt-3 text-3xl italic text-muted">Opening {what}…</div>
    </div>
  );
}

export function franchiseColor(U: Universe, fr: string) {
  return U.franchiseById.get(fr)?.c1 ?? "#6b6b6b";
}

export type Era = "archive" | "colorblock" | "modern";
export const eraOf = (season: number): Era => (season < 1980 ? "archive" : season < 2000 ? "colorblock" : "modern");

/** Provenance marker: a tiny typographic label, not a badge. */
const PROV_TEXT = {
  observed: "Observed: copied from the source (Basketball-Reference) as recorded.",
  calculated: "Calculated: a fixed formula applied to observed data.",
  estimated: "Estimated: output of the attribute model, with a confidence value.",
  subjective: "Subjective: a judgement rule (e.g. recommended roles), not a measurement.",
} as const;

export function Prov({ kind }: { kind: "observed" | "calculated" | "estimated" | "subjective" }) {
  const map = { observed: "Obs.", calculated: "Calc.", estimated: "Est.", subjective: "Subj." };
  return (
    <Link
      href={`/methodology#${kind}`}
      className="label text-[0.68rem] text-muted underline decoration-dotted underline-offset-2 hover:text-accent"
      title={PROV_TEXT[kind]}
    >
      {map[kind]}
    </Link>
  );
}

/** Attribute bars. Low-confidence estimates are drawn hatched, not solid. */
export function AttrBars({
  s, keys = ["sco", "sho", "pla", "reb", "def", "rim", "ath"], compare, dense = false,
}: { s: Stint; keys?: AttrKey[]; compare?: Stint | null; dense?: boolean }) {
  return (
    <div className={dense ? "space-y-1" : "space-y-1.5"}>
      {keys.map((k) => {
        const v = s.A[k];
        const c = s.C[k] ?? 1;
        const cv = compare?.A[k] ?? null;
        const low = c < 0.6;
        return (
          <div key={k} className="grid grid-cols-[7.5rem_1fr_2.2rem] items-center gap-3">
            <div className="label text-ink-2 normal-case tracking-normal text-[0.8rem] font-medium" style={{ textTransform: "none" }}>
              {ATTR_LABEL[k]}
            </div>
            <div className="relative h-[9px] bg-[#e6dfcf]">
              {v != null && (
                <div
                  className={`absolute inset-y-0 left-0 ${low ? "hatch text-ink" : "bg-ink"}`}
                  style={{ width: `${v}%` }}
                  title={low ? `Low confidence (${Math.round(c * 100)}% of inputs available)` : undefined}
                />
              )}
              {cv != null && <div className="absolute -top-[3px] h-[15px] w-[2px] bg-accent" style={{ left: `${cv}%` }} />}
              {[60, 80].map((t) => (
                <div key={t} className="absolute inset-y-0 w-px bg-paper/70" style={{ left: `${t}%` }} />
              ))}
            </div>
            <div className="num text-right text-sm">
              {v ?? <span className="text-muted">n/a</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function StatLine({ s }: { s: Stint }) {
  const cells: [string, string][] = [
    ["G", fmt.int(s.g)], ["MPG", fmt.one(s.mpg)], ["PTS", fmt.one(s.ppg)], ["REB", fmt.one(s.rpg)],
    ["AST", fmt.one(s.apg)], ["STL", fmt.one(s.spg)], ["BLK", fmt.one(s.bpg)], ["FG%", fmt.pct(s.fgp)],
    ["3P%", fmt.pct(s.fg3p)], ["FT%", fmt.pct(s.ftp)], ["TS%", fmt.pct(s.tsp)], ["PER", fmt.one(s.per)],
    ["WS/48", fmt.pct(s.ws48)], ["BPM", fmt.signed(s.bpm)],
  ];
  return (
    <div className="grid grid-cols-7 gap-y-3 border-y border-rule py-3">
      {cells.map(([k, v]) => (
        <div key={k}>
          <div className="label text-[0.68rem] text-muted">{k}</div>
          <div className="num text-[0.95rem]">{v}</div>
        </div>
      ))}
    </div>
  );
}

export function Accolades({ s }: { s: Stint }) {
  const a: string[] = [];
  if (s.mvp) a.push("MVP");
  if (s.ring) a.push("Champion");
  if (s.allNba) a.push(`All-NBA ${s.allNba}`);
  if (s.allDef) a.push(`All-Def ${s.allDef}`);
  if (s.dpoy) a.push("DPOY");
  if (s.smoy) a.push("6MOY");
  if (s.roy) a.push("ROY");
  if (s.allStar) a.push("All-Star");
  if (!a.length && !s.splitAwards?.length) return null;
  return (
    <div className="label text-[0.68rem] text-ink-2">
      {a.join(" · ")}
      {s.splitAwards?.length ? (
        <span className="text-muted" title="Season award of a traded player. The source does not record which team it belongs to, so it is not credited to this stint.">
          {a.length ? " · " : ""}Season, split across teams: {s.splitAwards.join(", ")}
        </span>
      ) : null}
    </div>
  );
}

/** The ink a player-season is printed in: the franchise colour, or sepia for the archive era. */
const inkOf = (U: Universe, s: Stint) => (eraOf(s.season) === "archive" ? "#6b5537" : franchiseColor(U, s.fr));

export function SeasonHead({ s, U, size = "md" }: { s: Stint; U: Universe; size?: "sm" | "md" | "lg" }) {
  const color = franchiseColor(U, s.fr);
  const big = size === "lg" ? "text-5xl" : size === "md" ? "text-3xl" : "text-xl";
  const credit = useFaces()?.get(s.pid);
  const px = size === "lg" ? 116 : size === "md" ? 76 : 0;
  return (
    <div className={px ? "flex items-start gap-4" : undefined}>
      {px > 0 && <Portrait pid={s.pid} name={s.player.name} color={inkOf(U, s)} size={px} label={`Portrait of ${s.player.name}`} className="mt-1" />}
      <div className="min-w-0">
        <div className="flex items-baseline gap-3">
          <span className="num text-sm" style={{ color }}>{seasonLabel(s.season)}</span>
          <span className="label text-muted">{s.teamName}{s.traded ? " · split season" : ""}</span>
        </div>
        <div className={`display ${big} mt-1`}>{s.player.name}</div>
        <div className="label mt-2 text-muted">
          {s.pos ?? "—"} · Age {fmt.int(s.age)} · {heightLabel(s.player.ht)} · {s.player.wt ? `${s.player.wt} lb` : "—"}
          {s.player.draft ? ` · ${s.player.draft.year} draft, #${fmt.int(s.player.draft.pick)}` : s.player.undrafted === true ? " · Undrafted" : s.player.undrafted === null ? " · Draft record unknown" : ""}
        </div>
        {px > 0 && credit && (
          <div className="mt-1.5 text-[0.72rem] text-muted">
            Photo: <a href={credit.u} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-2 hover:text-accent">{creditName(credit)}</a>
            {" · "}{credit.l} · {credit.x ? "abstracted" : credit.s ? "cropped and reduced to four tones" : "cropped and toned"} · <Link href="/credits" className="underline decoration-dotted underline-offset-2 hover:text-accent">all credits</Link>
          </div>
        )}
      </div>
    </div>
  );
}

/** The collectible season card — era-specific treatment, restrained franchise color. */
export function SeasonCard({
  s, U, selected, onClick, slotLabel, draggable, onDragStart, dim, compact, metric,
}: {
  s: Stint; U: Universe; selected?: boolean; onClick?: () => void; slotLabel?: string; draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void; dim?: boolean; compact?: boolean;
  /** the number the roster is ranked by (the objective's score); defaults to overall rating */
  metric?: { label: string; value: number | null; title?: string };
}) {
  const m = metric ?? { label: "OVR", value: s.A.ovr ?? null, title: "Overall rating (estimated, era-relative)" };
  const color = franchiseColor(U, s.fr);
  const era = eraOf(s.season);
  const last = s.player.name.split(" ").slice(1).join(" ") || s.player.name;
  const first = s.player.name.split(" ")[0];
  return (
    <button
      type="button"
      onClick={onClick}
      draggable={draggable}
      onDragStart={onDragStart}
      className={`group relative block w-full text-left transition-transform ${dim ? "opacity-40" : ""} ${selected ? "-translate-y-0.5" : "hover:-translate-y-0.5"}`}
      aria-pressed={selected}
    >
      <div
        className={`relative overflow-hidden border bg-sheet ${selected ? "border-ink shadow-[4px_4px_0_var(--ink)]" : "border-[#cbbfa6] shadow-[2px_2px_0_#cbbfa6]"}`}
        style={era === "archive" ? { background: "#efe5cf" } : undefined}
      >
        {era === "colorblock" && <div className="h-[6px]" style={{ background: color }} />}
        {era === "modern" && <div className="h-[2px]" style={{ background: color }} />}
        <div className={compact ? "px-2.5 py-2" : "px-3 py-2.5"}>
          <div className="flex items-start justify-between gap-2">
            {!compact && <Portrait pid={s.pid} name={s.player.name} color={inkOf(U, s)} size={44} className="mt-0.5" />}
            <div className="min-w-0 flex-1">
              <div className={`num ${compact ? "text-[0.68rem]" : "text-[0.72rem]"}`} style={{ color: era === "archive" ? "#6b5537" : color }}>
                {seasonLabel(s.season)} · {s.team}
              </div>
              <div className={`leading-tight ${compact ? "text-[0.78rem]" : "text-[0.82rem]"} text-ink-2 ${era === "archive" ? "italic" : ""}`}>{first}</div>
              <div className={`display truncate ${compact ? "text-[1.05rem]" : "text-[1.3rem]"} leading-none`}>{last}</div>
            </div>
            <div className="text-right">
              <div className={`num ${compact ? "text-lg" : "text-2xl"} leading-none`} title={m.title}>{m.value == null ? "—" : Math.round(m.value)}</div>
              <div className="label text-[0.68rem] text-muted">{m.label}</div>
            </div>
          </div>
          <div className="mt-1.5 flex items-center justify-between">
            <span className="label text-[0.68rem] text-muted">{slotLabel ?? s.pos ?? "—"}</span>
            <span className="num text-[0.68rem] text-ink-2">
              {fmt.one(s.ppg)}/{fmt.one(s.rpg)}/{fmt.one(s.apg)}
            </span>
          </div>
        </div>
      </div>
    </button>
  );
}

export function RuleChip({ text, onRemove, tone = "hard" }: { text: string; onRemove?: () => void; tone?: "hard" | "soft" }) {
  return (
    <span className={`inline-flex items-center gap-1.5 border px-2 py-0.5 text-[0.82rem] ${tone === "hard" ? "border-ink" : "border-dashed border-muted text-ink-2"}`}>
      {text}
      {onRemove && (
        <button type="button" onClick={onRemove} className="text-muted hover:text-accent" aria-label={`Remove ${text}`}>
          ×
        </button>
      )}
    </span>
  );
}
