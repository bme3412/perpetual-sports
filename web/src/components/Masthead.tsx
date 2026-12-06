"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useUniverse } from "@/lib/store";

const NAV = [
  { href: "/", label: "Discover" },
  { href: "/lab", label: "Roster Lab" },
  { href: "/time-machine", label: "Time Machine" },
  { href: "/arena", label: "Matchup Arena" },
  { href: "/tournament", label: "Tournament Room" },
];

export function Masthead() {
  const path = usePathname();
  const { U } = useUniverse();
  return (
    <header className="mx-auto max-w-[1440px] px-8 pt-6">
      <div className="flex items-end justify-between gap-6 pb-3">
        <Link href="/" className="group">
          <div className="display text-[2.1rem]">The Roster Almanac</div>
        </Link>
        <div className="label text-muted text-right leading-relaxed">
          {U ? (
            <>
              {U.players.size.toLocaleString()} players · {U.stints.length.toLocaleString()} player-seasons ·{" "}
              {U.meta.seasons[0] - 1}–{U.meta.seasons[1]}
            </>
          ) : (
            "Loading the archive…"
          )}
        </div>
      </div>
      <nav className="rule-heavy flex gap-8 border-b border-rule py-2.5" aria-label="Primary">
        {NAV.map((n) => {
          const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
          return (
            <Link
              key={n.href}
              href={n.href}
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
