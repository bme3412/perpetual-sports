"use client";
// The floor a game plays on: one court, the ten players on it as faces, and the ball. Where anyone stands is
// illustration (lib/choreo.ts): the engine knows who shot, from what range, who passed and who rebounded,
// not where they were. The players and the ball are moved every animation frame, straight on the DOM, from
// choreo's pure sceneAt(); React only redraws when a play lands (names, points, the shots on the floor).
import { useEffect, useMemo, useRef } from "react";
import { type Game, type League } from "@/lib/league";
import { MOMENT_LABEL } from "@/lib/moments";
import { COURT_H, COURT_W, choreo, landed, marker, sceneAt, standing, toFull, type Scene } from "@/lib/choreo";
import type { Placed, Timeline } from "@/lib/pace";
import { hotNow } from "@/lib/call";
import { shotSpots } from "@/lib/shots";
import { lineupsOf } from "@/lib/sim";
import { lastName } from "@/lib/story";
import type { Stint } from "@/lib/types";
import { FullCourtSvg } from "./Court";
import { Portrait } from "./Portrait";

/** Where playback is: the pacing map, the position in it (ms), real ms per playback ms, and whether it is paused. */
export interface Clock { tl: Timeline; ms: number; speed: number; paused?: boolean }

/**
 * The width of the court and of whatever is set in a column with it (the caption, Home's headline and strip).
 * Never so wide that the court is taller than the window leaves room for: court, caption and strip fit one screen.
 */
export const COURT_COLUMN: React.CSSProperties = { maxWidth: "min(70rem, max(34rem, calc((100vh - 21rem) * 1.88)))" };

/** Shots left on the floor while a game plays: the newest few, fading. */
const RECENT_SHOTS = 7;
/** The furthest the court runs ahead of the last clock tick it was given, in real ms. */
const MAX_AHEAD_MS = 600;

/** How far apart two colours are, 0 to about 440: the distance between them as RGB. */
function apart(a: string, b: string): number {
  const rgb = (c: string) => {
    const h = c.replace("#", "");
    const v = h.length === 3 ? h.split("").map((x) => x + x).join("") : h;
    return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) || 0);
  };
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}
/**
 * The colour each side is drawn in, [home, away]. The home team wears its first colour; the away team wears its
 * own first colour unless the two would be hard to tell apart (two red teams), then its second, then plain ink.
 */
export function kits(L: League, g: Game): [string, string] {
  const H = L.teamById.get(g.home)!, A = L.teamById.get(g.away)!;
  const CLASH = 110;
  const wood = "#e7d6b0";
  const ok = (c: string) => apart(c, H.c1) >= CLASH && apart(c, wood) >= 70;
  return [H.c1, ok(A.c1) ? A.c1 : ok(A.c2) ? A.c2 : apart("#17150f", H.c1) >= CLASH ? "#17150f" : "#f6f1e4"];
}

/** The band along the court's bottom edge on a moment (lib/moments.ts): under the play, not over it. */
function MomentBanner({ L, g, m }: { L: League; g: Game; m: Placed }) {
  const team = m.side != null ? L.teamById.get(m.side === 0 ? g.home : g.away) : null;
  return (
    <div key={`${m.play}-${m.kind}`} className="moment pointer-events-none absolute inset-x-0 bottom-0 z-20 border-t-2 border-ink bg-sheet/95 px-4 py-1.5 text-center"
      style={team ? { borderColor: team.c1 } : undefined} role="status">
      <span className="kicker mr-3">{MOMENT_LABEL[m.kind]}</span>
      <span className="display text-[1.1rem] leading-[1.05] md:text-[1.5rem]">{m.title}</span>
      <span className="num ml-3 hidden text-[0.8rem] text-ink-2 sm:inline">{m.sub}</span>
    </div>
  );
}

/**
 * `mode`
 *   play   the game in motion, driven by `clock`
 *   final  the game is over: both fives stand at the end they attacked, with their points and every shot
 *   intro  the game has not started: both fives stand at their ends
 * `compact` is the court as a supporting picture beside the play card (components/stage.tsx): it fills its column,
 * and only the player in the play is named.
 * `bug` is drawn over the top edge of the court (the score); `moment` is the banner across it, if one is up.
 * `lit`: the lamps over the floor are on (a game is being played), so the boards carry pools of light.
 * `reveal` (intro only) is how many of the ten have been called onto the floor so far, the away five first;
 * the rest are not drawn yet.
 */
export function CourtFloor({ L, g, mode = "play", clock, moment, bug, note = true, compact = false, lit = false, reveal }: {
  L: League; g: Game; mode?: "play" | "final" | "intro"; clock?: Clock; moment?: Placed | null; bug?: React.ReactNode; note?: boolean; compact?: boolean;
  lit?: boolean; reveal?: number;
}) {
  // the fives the game was played with, stint by stint (lib/sim.ts: they depend on the game, not only on the roster)
  const lineups = useMemo<[Stint[][], Stint[][]]>(() => lineupsOf(g.result, L.rosters.get(g.home)!, L.rosters.get(g.away)!), [L, g]);
  const ch = useMemo(() => choreo(g, lineups), [g, lineups]);
  const spots = useMemo(() => shotSpots(g), [g]);
  const still = useMemo(() => standing(), []);
  const kit = useMemo(() => kits(L, g), [L, g]);
  const playing = mode === "play" && !!clock;
  const plays = g.result.plays;
  const n = mode === "final" ? plays.length : playing ? landed(clock.tl, clock.ms) : 0;
  const seg = mode === "final" ? lineups[0].length - 1 : n < plays.length ? plays[n].seg : plays.length ? plays[plays.length - 1].seg : 0;

  // points so far, keyed by marker (the same player-season can be on both teams)
  const pts = new Map<string, number>();
  for (let k = 0; k < n; k++) pts.set(`${plays[k].side}:${plays[k].by}`, (pts.get(`${plays[k].side}:${plays[k].by}`) ?? 0) + plays[k].pts);

  // who is on a run of makes: fire behind his face, more of it the longer the run
  const hot = mode === "play" ? hotNow(g, n) : null;

  const box = useRef<HTMLDivElement>(null);
  const els = useRef<(HTMLDivElement | null)[]>([]);
  const ballEl = useRef<HTMLDivElement>(null);
  const shadowEl = useRef<HTMLDivElement>(null);
  const size = useRef({ w: 0, h: 0 });
  const focus = useRef(-1);
  const redraw = useRef<() => void>(() => {});
  const clockRef = useRef<{ c: Clock | undefined; perf: number }>({ c: clock, perf: 0 });
  useEffect(() => {
    clockRef.current = { c: clock, perf: performance.now() };
  });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const place = (sc: Pick<Scene, "pos" | "ball" | "focus">) => {
      const kx = size.current.w / COURT_W, ky = size.current.h / COURT_H;
      for (let i = 0; i < 10; i++) {
        const m = els.current[i];
        if (m) m.style.transform = `translate(${(sc.pos[i].x * kx).toFixed(1)}px, ${(sc.pos[i].y * ky).toFixed(1)}px)`;
      }
      if (sc.focus !== focus.current) {
        els.current[focus.current]?.removeAttribute("data-on");
        els.current[sc.focus]?.setAttribute("data-on", "1");
        focus.current = sc.focus;
      }
      const b = ballEl.current, s = shadowEl.current;
      if (b && s) {
        const x = sc.ball.x * kx, y = sc.ball.y * ky;
        b.style.opacity = s.style.opacity = sc.ball.show ? "1" : "0";
        b.style.transform = `translate(${x.toFixed(1)}px, ${(y - sc.ball.h * 34).toFixed(1)}px) scale(${(1 + sc.ball.h * 0.5).toFixed(2)})`;
        s.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${(1 - sc.ball.h * 0.35).toFixed(2)})`;
      }
    };
    const draw = () => {
      const { c, perf } = clockRef.current;
      if (!playing || !c) return place({ pos: still, ball: { x: 0, y: 0, h: 0, show: false }, focus: -1 });
      const ahead = c.paused ? 0 : Math.min(MAX_AHEAD_MS, performance.now() - perf) / c.speed;
      place(sceneAt(ch, c.tl, c.ms + ahead, c.speed));
    };
    const measure = () => {
      size.current = { w: el.clientWidth, h: el.clientHeight };
      draw();
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    // with reduced motion the court is drawn once per clock tick (below) instead of every frame
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    if (playing && !calm) {
      const loop = () => {
        draw();
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    }
    redraw.current = draw;
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [ch, still, playing]);
  // a tick with no frame loop running (reduced motion, or a paused replay being dragged) still moves the court
  useEffect(() => {
    redraw.current();
  }, [clock?.ms, mode]);

  const marks = [];
  for (let k = mode === "final" ? 0 : Math.max(0, n - 40); k < n; k++) {
    const s = spots[k];
    if (!s) continue;
    marks.push({ k, s });
  }
  const shown = mode === "final" ? marks : marks.slice(-RECENT_SHOTS);

  return (
    <div className="@container relative mx-auto w-full" style={compact ? undefined : COURT_COLUMN}>
      {/* the score sits on the court's top edge when the court is wide enough to spare the room, and above it when not */}
      {bug && <div className="pointer-events-none z-10 flex justify-center @3xl:absolute @3xl:inset-x-0 @3xl:top-0">{bug}</div>}
      <div ref={box} className="relative w-full overflow-hidden border border-[#b49a6a]" style={{ aspectRatio: `${COURT_W} / ${COURT_H}` }} data-mode={mode}>
        <FullCourtSvg />
        {lit && (
          <div className="pointer-events-none absolute inset-0" aria-hidden="true" style={{
            background: [[22, 30, 0.5], [22, 72, 0.42], [50, 50, 0.36], [78, 30, 0.5], [78, 72, 0.42]]
              .map(([x, y, a]) => `radial-gradient(ellipse 30% 46% at ${x}% ${y}%, rgba(255,255,255,${a}), rgba(255,255,255,0) 100%)`).join(", "),
            boxShadow: "inset 0 0 60px rgba(60,40,10,0.4)",
          }} />
        )}
        <svg viewBox={`0 0 ${COURT_W} ${COURT_H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
          {shown.map(({ k, s }, i) => {
            const p = toFull(s.side, s.x, s.y);
            const fresh = mode === "play" && k === n - 1;
            const fade = mode === "final" ? 0.82 : 0.25 + 0.6 * ((i + 1) / shown.length);
            const c = kit[s.side];
            return s.made
              ? <circle key={k} cx={p.x} cy={p.y} r={fresh ? 6.5 : 5} fill="none" stroke={c} strokeWidth={fresh ? 3.4 : 2.6} opacity={fade} className={fresh ? "shot-new" : undefined} />
              : <path key={k} d={`M${p.x - 4.5} ${p.y - 4.5}l9 9m0 -9l-9 9`} stroke={fresh ? "var(--ink)" : "#7b6a4c"} strokeWidth={fresh ? 2.2 : 1.5} fill="none" opacity={fade} className={fresh ? "shot-new" : undefined} />;
          })}
        </svg>
        {[0, 1].map((side) => {
          return lineups[side][seg].map((s, slot) => {
            // the away five is called first, then the home five
            const called = reveal == null || (side === 1 ? slot : 5 + slot) < reveal;
            // 1 for three or four in a row, 2 for five or six, 3 from seven
            const run = hot?.get(`${side}:${s.id}`) ?? 0;
            const fire = run >= 7 ? 3 : run >= 5 ? 2 : run >= 3 ? 1 : 0;
            return (
              <div key={marker(side, slot)} ref={(el) => { els.current[marker(side, slot)] = el; }} className="player group pointer-events-none absolute left-0 top-0 z-[5] data-[on]:z-[8]">
                <div className="transition-[opacity,transform] duration-500 ease-out" style={{ opacity: called ? 1 : 0, transform: called ? "none" : "translateY(-2.5rem) scale(1.5)" }}>
                  <div className="absolute -translate-x-1/2 -translate-y-1/2 transition-transform duration-150 group-data-[on]:scale-[1.5] max-sm:scale-75 max-sm:group-data-[on]:scale-[1.15]">
                    {fire > 0 && (
                      <>
                        <span className="flame" style={{ inset: `${-58 - 14 * fire}% ${-22 - 4 * fire}% -14%` }} aria-hidden="true" />
                        <span className="flame" style={{ inset: `${-40 - 12 * fire}% ${-10 - 3 * fire}% -10%` }} aria-hidden="true" />
                      </>
                    )}
                    <span className="absolute -inset-1 hidden rounded-full border-2 group-data-[on]:block motion-safe:animate-ping" style={{ borderColor: kit[side] }} aria-hidden="true" />
                    <Portrait pid={s.pid} name={s.player.name} color={kit[side]} size={compact ? 30 : 36} className="rounded-full shadow-[0_0_0_2px_var(--ink),0_3px_5px_rgba(0,0,0,0.35)]" />
                  </div>
                  <div className={`absolute left-0 -translate-x-1/2 whitespace-nowrap px-1 font-serif text-[0.72rem] leading-[1.25] sm:text-[0.8rem] ${compact ? "top-[18px]" : "top-[21px]"} ${mode === "play" ? `hidden bg-sheet/80 group-data-[on]:top-[26px] group-data-[on]:block group-data-[on]:bg-ink group-data-[on]:text-paper ${compact ? "" : "sm:block"}` : "bg-sheet/90"}`}>
                    {lastName(s.player.name)}
                    <span className={`num ml-1.5 ${mode === "final" ? "" : mode === "play" ? "hidden group-data-[on]:inline" : "hidden"}`}>{pts.get(`${side}:${s.id}`) ?? 0}</span>
                  </div>
                </div>
              </div>
            );
          });
        })}
        <div ref={shadowEl} className="pointer-events-none absolute left-0 top-0 z-[6] -ml-[5px] -mt-[2px] h-[5px] w-[10px] rounded-[50%] bg-ink/30 opacity-0" aria-hidden="true" />
        <div ref={ballEl} className="pointer-events-none absolute left-0 top-0 z-[9] -ml-[6px] -mt-[6px] h-3 w-3 rounded-full border border-ink bg-[#c8641e] opacity-0 shadow-sm" aria-hidden="true" />
        {moment && mode === "play" && <MomentBanner L={L} g={g} m={moment} />}
      </div>
      {note && (
        <p className="mt-1.5 text-[0.75rem] italic text-muted">
          {mode === "final" ? "Every shot of the game, and the closing fives with their points. A ring is a make, a cross a miss. " : ""}
          Where players stand and shots are drawn is illustration: the simulation records who shot, from what range, who passed and who rebounded, not the spot.
        </p>
      )}
    </div>
  );
}
