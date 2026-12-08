"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useShelf, useUniverse } from "@/lib/store";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/league", label: "The League" },
  { href: "/lab", label: "Roster Lab" },
  { href: "/time-machine", label: "Time Machine" },
  { href: "/arena", label: "Matchup Arena" },
  { href: "/tournament", label: "Tournament Room" },
  { href: "/shelf", label: "Your Shelf" },
  { href: "/methodology", label: "Methodology" },
];

export function Masthead() {
  const path = usePathname();
  const { U } = useUniverse();
  const { rosters: shelf } = useShelf();
  return (
    <header className="mx-auto max-w-[1440px] px-4 pt-6 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1 pb-3">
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
      <nav className="rule-heavy flex flex-wrap gap-x-8 gap-y-1.5 border-b border-rule py-2.5" aria-label="Primary">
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
              {n.href === "/shelf" && shelf.length > 0 && <span className="num ml-1 text-accent">{shelf.length}</span>}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
