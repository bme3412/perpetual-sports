"use client";
import type { Stint } from "@/lib/types";
import { POSITIONS, seasonLabel } from "@/lib/types";
// Half court, basket at the top. Drawn to scale (50 ft wide × 47 ft deep → 500 × 470 units).
export const SLOT_XY: [number, number][] = [
  [50, 83], // PG — top of the key
  [17, 60], // SG — left wing
  [83, 60], // SF — right wing
  [73, 29], // PF — right block
  [27, 24], // C  — left block
];

/** `depth` crops the court from half court up: 470 is the whole half, the replay shows less (lib/shots.ts). */
export function CourtSvg({ tint = "var(--wood)", line = "var(--wood-line)", depth = 470 }: { tint?: string; line?: string; depth?: number }) {
  return (
    <svg viewBox={`0 0 500 ${depth}`} className="absolute inset-0 h-full w-full" aria-hidden preserveAspectRatio="none">
      <rect x="0" y="0" width="500" height="470" fill={tint} />
      {/* floorboards */}
      {Array.from({ length: 24 }).map((_, i) => (
        <line key={i} x1={i * 21} y1="0" x2={i * 21} y2="470" stroke={line} strokeOpacity="0.12" strokeWidth="1" />
      ))}
      <g fill="none" stroke={line} strokeWidth="2.2">
        <rect x="1" y="1" width="498" height="468" />
        {/* lane 16ft wide, 19ft deep */}
        <rect x="170" y="0" width="160" height="190" fill="#e2d0a8" fillOpacity="0.55" />
        {/* free-throw circle */}
        <path d="M 190 190 A 60 60 0 0 0 310 190" />
        <path d="M 190 190 A 60 60 0 0 1 310 190" strokeDasharray="8 8" />
        {/* restricted area + rim + backboard */}
        <path d="M 210 52 A 40 40 0 0 0 290 52" />
        <line x1="220" y1="40" x2="280" y2="40" strokeWidth="3" />
        <circle cx="250" cy="52" r="7.5" />
        {/* three-point line: 22ft corners, 23.75ft arc */}
        <path d="M 30 0 L 30 140 A 237.5 237.5 0 0 0 470 140 L 470 0" />
        {/* half-court circle */}
        <path d="M 190 470 A 60 60 0 0 1 310 470" />
      </g>
    </svg>
  );
}

/** A starting five standing on the court, as name plates: the team at the moment it is sent out to play. */
export function LineupCourt({ roster, className = "" }: { roster: Stint[]; className?: string }) {
  return (
    <div className={`relative aspect-[500/380] w-full overflow-hidden border border-[#b49a6a] ${className}`}>
      <CourtSvg />
      {roster.slice(0, 5).map((s, i) => {
        const [x, y] = SLOT_XY[i];
        const names = s.player.name.split(" ");
        return (
          <div key={s.id} className="land absolute w-[27%] -translate-x-1/2 -translate-y-1/2 border border-ink bg-sheet px-2 py-1.5 shadow-[2px_2px_0_var(--ink)]"
            style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * 90}ms` }}>
            <div className="label flex items-baseline justify-between gap-1 text-[0.68rem] text-muted">
              <span>{POSITIONS[i]}</span>
              <span className="num normal-case tracking-normal">{seasonLabel(s.season)}</span>
            </div>
            <div className="display truncate text-[1.05rem] leading-tight">{names.length > 1 ? names.slice(1).join(" ") : names[0]}</div>
          </div>
        );
      })}
    </div>
  );
}
