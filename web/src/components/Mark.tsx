// A team's mark: an emblem drawn by rule from what the pool holds about the team, for all of them alike. Nothing
// here is a league's or a college's logo.
//
//   shape      what kind of team it is: a roundel for a real season, a block for a franchise's decade, a pennant
//              for college alumni, a shield for an all-time roster, a hexagon for a themed one
//   lettering  when it played: one face for each of the four rule eras
//   colours    the team's own two
//   text       its code as it was at the time (SEA for the 1990s SuperSonics, read off the roster's seasons), with
//              the year or the decade under it when the mark is large enough to carry a second line
import type { LeagueTeam } from "@/lib/leagueDef";

type Shape = "circle" | "square" | "pennant" | "shield" | "hex";
const SHAPE: Record<string, Shape> = { season: "circle", decade: "square", college: "pennant", franchise: "shield", themed: "hex" };
const CLIP: Record<Shape, string> = {
  circle: "circle(50%)",
  square: "inset(0 round 14%)",
  pennant: "polygon(0 6%, 100% 50%, 0 94%)",
  shield: "polygon(0 0, 100% 0, 100% 60%, 50% 100%, 0 60%)",
  hex: "polygon(25% 3%, 75% 3%, 100% 50%, 75% 97%, 25% 97%, 0 50%)",
};
const PAD: Record<Shape, string> = { circle: "0", square: "0", pennant: "0 34% 0 10%", shield: "0 0 16% 0", hex: "0" };
const FACE: Record<string, { font: string; scale: number; italic?: boolean }> = {
  pre3: { font: "var(--font-slab), Georgia, serif", scale: 0.86 },
  handcheck: { font: "var(--font-barlow), 'Arial Narrow', sans-serif", scale: 1.12, italic: true },
  iso: { font: "var(--font-anton), 'Arial Narrow', sans-serif", scale: 1.05 },
  freedom: { font: "var(--font-outfit), Arial, sans-serif", scale: 0.92 },
};

/** Relative luminance of a "#rrggbb" colour. */
function lum(hex: string): number {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = (parseInt(h.slice(i, i + 2), 16) || 0) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const initials = (words: string[], n: number) => words.slice(0, n).map((w) => w[0]).join("");

/** What is written on the mark: the main line and, for a mark large enough, the line under it. */
export function markText(t: LeagueTeam): { main: string; sub: string } {
  const [, a, b] = t.id.split(":");
  if (t.kind === "college") {
    const words = t.short.replace(/ alumni$/, "").split(/[\s-]+/).filter(Boolean);
    const one = words[0] ?? "";
    // "Iowa State" and "Florida State" would both be two initials: a State keeps the start of its name
    const many = words[words.length - 1] === "State" && words.length === 2 ? `${one.slice(0, 4)} ST` : initials(words, 4);
    return { main: (words.length > 1 ? many : one.length <= 5 ? one : one.slice(0, 4)).toUpperCase(), sub: "" };
  }
  if (t.kind === "themed") {
    const words = t.short.replace(/^(The|All-Time) /, "").split(/[\s-]+/).filter((w) => /^[A-Za-z0-9]/.test(w));
    return { main: (words.length > 1 ? initials(words, 2) : (words[0] ?? "?").slice(0, 2)).toUpperCase(), sub: "" };
  }
  if (t.kind === "franchise") return { main: t.fr ?? a ?? "", sub: "ALL-TIME" };
  // a season or a decade: the code the franchise went by for most of that roster
  const codes = new Map<string, number>();
  for (const id of t.roster) {
    const code = id.split(":")[2];
    if (code) codes.set(code, (codes.get(code) ?? 0) + 1);
  }
  const code = [...codes].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0]?.[0] ?? t.fr ?? "";
  return { main: code, sub: t.kind === "season" ? `’${(a ?? "").slice(2)}` : `${b ?? ""}s` };
}

/** `size` in px. `label` names the mark for screen readers; leave it out where the team's name is written beside it. */
export function TeamMark({ team, size, label, className = "" }: { team: LeagueTeam; size: number; label?: string; className?: string }) {
  const shape = SHAPE[team.kind] ?? "hex";
  const face = FACE[team.homeEra] ?? FACE.iso;
  const text = markText(team);
  // a small pennant has room for three letters at most
  const main = shape === "pennant" && size < 28 ? text.main.replace(/ ST$/, "").slice(0, 3) : text.main;
  const sub = text.sub;
  const l1 = lum(team.c1), l2 = lum(team.c2);
  const fg = l1 > 0.3 ? "#17150f" : "#ffffff";
  // the rim is the second colour, unless the two are too alike to tell apart
  const ring = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05) >= 1.6 ? team.c2 : fg;
  const showSub = size >= 40 && !!sub && shape !== "pennant";
  const len = Math.max(2, main.length);
  const base = shape === "pennant" ? 0.86 / len : len <= 2 ? 0.44 : len === 3 ? 0.32 : 0.86 / len;
  return (
    <span className={`relative inline-block flex-none align-middle ${className}`} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      style={{ width: size, height: size, background: ring, clipPath: CLIP[shape] }}>
      <span className="absolute flex flex-col justify-center text-center" style={{
        inset: Math.max(1.5, size * 0.07), background: team.c1, clipPath: CLIP[shape], color: fg, padding: PAD[shape],
        alignItems: shape === "pennant" ? "flex-start" : "center", fontFamily: face.font, fontStyle: face.italic ? "italic" : "normal", fontWeight: face.italic ? 700 : undefined, lineHeight: 0.95,
      }}>
        <span style={{ fontSize: size * base * face.scale * (showSub ? 1 : 1.12), letterSpacing: team.homeEra === "freedom" ? "-0.02em" : "0.01em" }}>{main}</span>
        {showSub && <span style={{ fontSize: Math.max(7, size * 0.125), letterSpacing: "0.04em", marginTop: size * 0.035, opacity: 0.92 }}>{sub}</span>}
      </span>
    </span>
  );
}
