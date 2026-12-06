"use client";
// Half court, basket at the top. Drawn to scale (50 ft wide × 47 ft deep → 500 × 470 units).
export const SLOT_XY: [number, number][] = [
  [50, 83], // PG — top of the key
  [17, 60], // SG — left wing
  [83, 60], // SF — right wing
  [73, 29], // PF — right block
  [27, 24], // C  — left block
];

export function CourtSvg({ tint = "var(--wood)", line = "var(--wood-line)" }: { tint?: string; line?: string }) {
  return (
    <svg viewBox="0 0 500 470" className="absolute inset-0 h-full w-full" aria-hidden preserveAspectRatio="none">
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
