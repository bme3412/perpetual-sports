// The honors of a season as small drawn marks: a trophy for a title, a medal for the MVP, a shield for defense,
// a star for an All-Star, and so on. They are this site's own drawings, not any league's or award's logo.
// Awards are the record's (universe.json): a man traded in mid-season has his listed as split, on no one club.
import type { Stint } from "@/lib/types";

export type AwardKey = "champion" | "mvp" | "dpoy" | "smoy" | "roy" | "allNba" | "allDef" | "allStar";
export interface Award { key: AwardKey; label: string; short: string; rank?: string }

const GOLD = "#e0a93b";
const RANK: Record<string, string> = { "1st": "1", "2nd": "2", "3rd": "3" };

/** A player-season's individual honors, biggest first. `ring`: include the title, for a page that is not already about a champion. */
export function awardsOf(s: Stint, ring = false): Award[] {
  const out: Award[] = [];
  if (s.mvp) out.push({ key: "mvp", label: "Most Valuable Player", short: "MVP" });
  if (s.dpoy) out.push({ key: "dpoy", label: "Defensive Player of the Year", short: "DPOY" });
  if (s.allNba) out.push({ key: "allNba", label: `All-NBA ${s.allNba} team`, short: `All-NBA ${s.allNba}`, rank: RANK[s.allNba] });
  if (s.allDef) out.push({ key: "allDef", label: `All-Defensive ${s.allDef} team`, short: `All-Defense ${s.allDef}`, rank: RANK[s.allDef] });
  if (s.allStar) out.push({ key: "allStar", label: "All-Star", short: "All-Star" });
  if (s.smoy) out.push({ key: "smoy", label: "Sixth Man of the Year", short: "Sixth Man" });
  if (s.roy) out.push({ key: "roy", label: "Rookie of the Year", short: "Rookie of the Year" });
  if (ring && s.ring) out.push({ key: "champion", label: "NBA champion", short: "Champion" });
  return out;
}

const STAR = "M12 2.2l2.9 6.2 6.7.8-5 4.6 1.4 6.7L12 17.1 5.9 20.5l1.4-6.7-5-4.6 6.7-.8z";
const SHIELD = "M12 2l8.5 2.8v6.4c0 5-3.6 8.7-8.5 10.8-4.9-2.1-8.5-5.8-8.5-10.8V4.8z";

/** One mark. `rank` is printed on it (All-NBA and All-Defensive teams); `dark` is the ink used for what is printed on the gold. */
export function AwardIcon({ k, rank, size = 22, title }: { k: AwardKey; rank?: string; size?: number; title?: string }) {
  const ink = "#17150f";
  const num = (y: number) => rank && <text x="12" y={y} textAnchor="middle" fontSize="9.5" fontWeight="800" fill={ink} style={{ fontFamily: "var(--font-barlow), sans-serif" }}>{rank}</text>;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true} className="flex-none">
      {title && <title>{title}</title>}
      {k === "champion" && (
        <g fill={GOLD} stroke={ink} strokeWidth="1" strokeLinejoin="round">
          <path d="M7 3h10v5.5a5 5 0 0 1-10 0z" />
          <path d="M7 4.5H3.8c0 3 1.3 4.7 3.5 5M17 4.5h3.2c0 3-1.3 4.7-3.5 5" fill="none" />
          <path d="M10.8 13.3h2.4v3.2h-2.4zM8 16.5h8l1 4H7z" />
        </g>
      )}
      {k === "mvp" && (
        <g stroke={ink} strokeWidth="1" strokeLinejoin="round">
          <path d="M8 2h3l1 5-2 2zM16 2h-3l-1 5 2 2z" fill="#b3261e" />
          <circle cx="12" cy="15" r="6.8" fill={GOLD} />
          <path d={STAR} fill={ink} stroke="none" transform="translate(7.2 10.3) scale(0.4)" />
        </g>
      )}
      {k === "dpoy" && (
        <g stroke={ink} strokeWidth="1" strokeLinejoin="round">
          <path d={SHIELD} fill={GOLD} />
          <path d="M8 9.5l8 6M16 9.5l-8 6" fill="none" strokeWidth="2" strokeLinecap="round" />
        </g>
      )}
      {k === "allDef" && (<g stroke={ink} strokeWidth="1" strokeLinejoin="round"><path d={SHIELD} fill="#c9d3dd" />{num(15)}</g>)}
      {k === "allNba" && (<g stroke={ink} strokeWidth="1" strokeLinejoin="round"><circle cx="12" cy="12" r="9.5" fill={GOLD} /><circle cx="12" cy="12" r="6.8" fill="#fff6dc" />{num(15.4)}</g>)}
      {k === "allStar" && <path d={STAR} fill={GOLD} stroke={ink} strokeWidth="1" strokeLinejoin="round" />}
      {k === "smoy" && (<g stroke={ink} strokeWidth="1"><rect x="3" y="3" width="18" height="18" rx="4" fill={GOLD} /><text x="12" y="16.5" textAnchor="middle" fontSize="13" fontWeight="800" fill={ink} stroke="none" style={{ fontFamily: "var(--font-barlow), sans-serif" }}>6</text></g>)}
      {k === "roy" && (<g stroke={ink} strokeWidth="1"><rect x="3" y="3" width="18" height="18" rx="9" fill="#bfe3b4" /><text x="12" y="16.5" textAnchor="middle" fontSize="12" fontWeight="800" fill={ink} stroke="none" style={{ fontFamily: "var(--font-barlow), sans-serif" }}>R</text></g>)}
    </svg>
  );
}

/** A player's honors as a row of marks with their names beside them. */
export function AwardRow({ s, ring = false, dark = false }: { s: Stint; ring?: boolean; dark?: boolean }) {
  const list = awardsOf(s, ring);
  if (!list.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5">
      {list.map((a) => (
        <li key={a.key} className="flex items-center gap-1.5" title={a.label}>
          <AwardIcon k={a.key} rank={a.rank} size={24} />
          <span className={`label text-[0.8rem]! ${dark ? "text-paper" : "text-ink"}`}>{a.short}</span>
        </li>
      ))}
    </ul>
  );
}

/** The marks alone, small, to sit on the corner of a portrait. */
export function AwardPips({ s, size = 18, className = "" }: { s: Stint; size?: number; className?: string }) {
  const list = awardsOf(s);
  if (!list.length) return null;
  return (
    <span className={`absolute bottom-0.5 left-0.5 flex gap-px drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)] ${className}`}>
      {list.map((a) => <AwardIcon key={a.key} k={a.key} rank={a.rank} size={size} title={a.label} />)}
    </span>
  );
}
