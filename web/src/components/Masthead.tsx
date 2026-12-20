"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { useUniverse } from "@/lib/store";
import { touchVisit, useLadderState } from "@/lib/useLadder";
import { useGamesPlayed } from "@/lib/useLeague";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/ladder", label: "The Ladder" },
  { href: "/league", label: "The Cup" },
  { href: "/lab", label: "Roster Lab" },
  { href: "/methodology", label: "Methodology" },
];

/** This browser's team on the Ladder, if it has one. Hidden while a game just called is playing, so it does not give the result away. */
function TeamChip() {
  const [team] = useLadderState();
  const fresh = useSearchParams().get("new") === "1";
  if (!team || fresh) return null;
  return (
    <Link href="/ladder" className="mb-0.5 block text-ink hover:text-accent">
      {team.name} · No. {team.pos + 1} · {team.w}–{team.l}
    </Link>
  );
}

export function Masthead() {
  const path = usePathname();
  const { U } = useUniverse();
  const played = useGamesPlayed();
  // every page opened keeps the visit going (lib/useLadder.ts)
  useEffect(() => {
    touchVisit();
  }, [path]);
  return (
    <header className="mx-auto max-w-[1440px] px-4 pt-6 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1 pb-3">
        <Link href="/" className="group">
          <div className="display text-[2.1rem]">Perpetual Sports</div>
        </Link>
        <div className="label text-muted leading-relaxed sm:text-right">
          <Suspense fallback={null}><TeamChip /></Suspense>
          {U ? (
            <>
              {U.players.size.toLocaleString()} players · {U.stints.length.toLocaleString()} player-seasons ·{" "}
              {U.meta.seasons[0] - 1}–{U.meta.seasons[1]}
            </>
          ) : (
            "Loading the archive…"
          )}
          {/* the line is held open while the pool loads, so nothing moves when the count arrives */}
          <Link href="/league" className="block tabular-nums hover:text-ink" title="Every Daily Cup game finished since the first cup">
            {played != null ? `${played.toLocaleString()} cup games played` : "\u00a0"}
          </Link>
        </div>
      </div>
      <nav className="rule-heavy flex flex-wrap gap-x-5 gap-y-1.5 border-b sm:gap-x-8 border-rule py-2.5" aria-label="Primary">
        {NAV.map((n) => {
          const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
          return (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active ? "page" : undefined}
              className={`label text-[0.8rem] transition-colors ${active ? "text-ink underline decoration-accent decoration-2 underline-offset-[6px]" : "text-muted hover:text-ink"}`}
            >
              {n.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
