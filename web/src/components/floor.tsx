"use client";
// The floor a game plays on: a half court for each team, the five on it as name tags, and every shot left
// where it was taken, so the game builds a shot chart as it goes. Shot positions are illustration
// (lib/shots.ts): the engine knows who shot and from what range, not where anyone stood. The ball follows
// the play log between the tags and the two rims.
import { useEffect, useMemo, useRef } from "react";
import { type Game, type League } from "@/lib/league";
import { MOMENT_LABEL } from "@/lib/moments";
import type { Placed, Timeline } from "@/lib/pace";
import { COURT_DEPTH, HOOP, shotSpots } from "@/lib/shots";
import { REGULATION_SECONDS, rotation, type Play } from "@/lib/sim";
import { lastName } from "@/lib/story";
import type { Stint } from "@/lib/types";
import { CourtSvg } from "./Court";
import { TeamTag } from "./league";

interface Line { pts: number; reb: number; ast: number; streak: number; sec: number }
type Mark = "made" | "shooting" | "rebound" | "assist" | "turnover";
const MARK_TEXT: Record<Mark, string> = { made: "Scores", shooting: "Shoots…", rebound: "Rebound", assist: "Assist", turnover: "Turnover" };

/** Where the five stand on their half court, PG to C, in court units. */
const TAG_XY: [number, number][] = [[250, 348], [84, 262], [416, 262], [362, 104], [138, 104]];
const pctX = (x: number) => `${(x / 500) * 100}%`;
const pctY = (y: number) => `${(y / COURT_DEPTH) * 100}%`;

/** Everything the floor shows at game second `t`: each player's line so far, who is on court, and what just happened. */
function floorAt(g: Game, lineups: [Stint[][], Stint[][]], t: number, hold: number | null) {
  const plays = g.result.plays;
  const lines = new Map<string, Line>(); // keyed `${side}:${stint id}`: the same player-season can be on both teams
  const get = (side: number, id: string) => {
    const k = `${side}:${id}`;
    let l = lines.get(k);
    if (!l) lines.set(k, (l = { pts: 0, reb: 0, ast: 0, streak: 0, sec: 0 }));
    return l;
  };
  let last: Play | null = null;
  let n = 0;
  for (const p of plays) {
    if (p.t > t) break;
    n++;
    const l = get(p.side, p.by);
    l.pts += p.pts;
    if (p.kind === "two" || p.kind === "three") l.streak++;
    else if (p.kind === "miss2" || p.kind === "miss3") l.streak = 0;
    if (p.ast) get(p.side, p.ast).ast++;
    if (p.reb) get(p.oreb ? p.side : 1 - p.side, p.reb).reb++;
    last = p;
  }
  // seconds on the floor: eight six-minute segments, and the closing five play any overtime
  for (const side of [0, 1]) {
    lineups[side].forEach((five, seg) => {
      const sec = Math.max(0, Math.min(360, t - seg * 360)) + (seg === 7 ? Math.max(0, t - REGULATION_SECONDS) : 0);
      if (sec > 0) for (const s of five) get(side, s.id).sec += sec;
    });
  }
  const held = hold != null ? plays[hold] : null;
  const seg = held?.seg ?? last?.seg ?? 0;
  // what the tags are showing: the shot in the air if the clock is held, otherwise the play that just happened.
  // A miss is only its mark on the court: the tags stay quiet for the routine.
  const marks = new Map<string, Mark>();
  if (held) marks.set(`${held.side}:${held.by}`, "shooting");
  else if (last) {
    if (last.kind === "tov") marks.set(`${last.side}:${last.by}`, "turnover");
    else if (last.pts > 0) marks.set(`${last.side}:${last.by}`, "made");
    if (last.ast) marks.set(`${last.side}:${last.ast}`, "assist");
    if (last.reb) marks.set(`${last.oreb ? last.side : 1 - last.side}:${last.reb}`, "rebound");
  }
  return { lines, seg, marks, n, ball: held?.side ?? last?.side ?? null };
}

/** One player on the court: his name and his points tonight. It lights when he is in the play. */
function PlayerTag({ s, slot, line, mark, color, at: place }: { s: Stint; slot: number; line: Line | undefined; mark: Mark | undefined; color: string; at: (el: HTMLElement | null) => void }) {
  const hot = (line?.streak ?? 0) >= 3;
  const tone =
    mark === "made" ? "bg-ink text-paper border-ink"
    : mark === "shooting" ? "bg-sheet border-accent ring-2 ring-accent animate-pulse"
    : mark === "turnover" ? "bg-paper/90 border-dashed border-ink text-muted"
    : mark ? "bg-wood border-ink"
    : "bg-sheet/90 border-[#8d7650]";
  const [x, y] = TAG_XY[slot];
  const note = mark && mark !== "made" ? MARK_TEXT[mark] : hot ? `${line!.streak} straight` : null;
  return (
    <div className="land absolute w-[27%] min-w-[4.6rem] -translate-x-1/2 -translate-y-1/2" style={{ left: pctX(x), top: pctY(y) }}>
      <div ref={place} className={`flex items-baseline justify-between gap-1.5 border px-1.5 py-1 transition-colors duration-200 ${tone}`} style={{ boxShadow: `inset 3px 0 0 ${color}` }}>
        <span className="truncate pl-1 font-serif text-[0.86rem] leading-tight sm:text-[0.95rem]">{lastName(s.player.name)}</span>
        <span className="num text-[1rem] leading-none sm:text-[1.15rem]">{line?.pts ?? 0}</span>
      </div>
      {note && (
        <div className={`label absolute left-1/2 top-full mt-0.5 -translate-x-1/2 whitespace-nowrap px-1 text-[0.68rem] ${mark === "shooting" || (!mark && hot) ? "bg-accent text-paper" : "bg-ink/80 text-paper"}`}>
          {note}
        </div>
      )}
    </div>
  );
}

type Pt = { x: number; y: number };
/** Where playback is, so the ball can be timed: the pacing map, the position in it (ms), real ms per playback ms, and whether it is paused. */
export interface Clock { tl: Timeline; ms: number; speed: number; paused?: boolean }

/**
 * The ball. It is illustration, not simulation. On each play it finishes the last one (through the hoop, or
 * off the rim to the rebounder) and then travels the next one (to the passer, to the shooter, up to that
 * team's rim), timed to arrive as that play lands. During a held shot it hangs above the rim. Off when
 * reduced motion is set.
 */
function useBall(
  g: Game, n: number, hold: number | null, clock: Clock | undefined, tags: React.RefObject<Map<string, HTMLElement>>,
  box: React.RefObject<HTMLDivElement | null>, hoops: React.RefObject<(HTMLDivElement | null)[]>, ball: React.RefObject<HTMLDivElement | null>,
) {
  const anim = useRef<Animation | null>(null);
  const clockRef = useRef(clock);
  useEffect(() => {
    clockRef.current = clock;
  });
  useEffect(() => {
    const c = clockRef.current;
    const b = ball.current, o = box.current?.getBoundingClientRect();
    if (!c || !b || !o || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const plays = g.result.plays;
    const hoop = (side: number): Pt | null => {
      const h = hoops.current?.[side]?.getBoundingClientRect();
      return h ? { x: h.left + h.width / 2 - o.left, y: h.top + h.height / 2 - o.top } : null;
    };
    const tag = (side: number, id: string | undefined): Pt | null => {
      const r = id ? tags.current?.get(`${side}:${id}`)?.getBoundingClientRect() : null;
      return r ? { x: r.left + r.width / 2 - o.left, y: r.top + r.height / 2 - o.top } : null;
    };
    const isShot = (p: Play) => p.kind !== "tov";
    // the path as legs: where to, how long it takes, and whether the ball is visible on arrival
    const legs: { to: Pt; ms: number; show: boolean; ease?: string }[] = [];
    let from: Pt | null = null;

    if (hold != null) {
      // the shot is in the air: rise from wherever the ball is to just above the rim, and hang there
      const H = hoop(plays[hold].side);
      const r = b.getBoundingClientRect();
      const shooter = tag(plays[hold].side, plays[hold].by);
      from = r.width && getComputedStyle(b).opacity !== "0" ? { x: r.left + r.width / 2 - o.left, y: r.top + r.height / 2 - o.top } : shooter;
      if (H) legs.push({ to: { x: H.x, y: H.y - 22 }, ms: 520, show: true, ease: "ease-out" });
    } else {
      const last = n > 0 ? plays[n - 1] : null;
      const next = plays[n] ?? null;
      const gap = next ? Math.max(0, (c.tl.playMs[n] - c.ms) * c.speed) : 600;
      let used = 0;
      // finish the play that just landed
      const HL = last && isShot(last) ? hoop(last.side) : null;
      if (last && HL) {
        from = HL;
        const tail = Math.min(280, gap * 0.3);
        if (last.pts > 0) legs.push({ to: { x: HL.x, y: HL.y + 18 }, ms: tail, show: false, ease: "ease-in" });
        else {
          const reb = last.reb ? tag(last.oreb ? last.side : 1 - last.side, last.reb) : null;
          legs.push({ to: reb ?? { x: HL.x + 24, y: HL.y - 12 }, ms: tail, show: !!reb, ease: "ease-out" });
        }
        used = tail;
      }
      // travel the next one, arriving as it lands
      if (next) {
        const left = gap - used;
        const shooter = tag(next.side, next.by);
        const passer = next.ast ? tag(next.side, next.ast) : null;
        const HN = isShot(next) ? hoop(next.side) : null;
        if (shooter && left > 140) {
          const first = passer ?? shooter;
          if (!from) from = first;
          const parts = (passer ? 2 : 1) + (HN ? 2 : 0);
          const each = left / parts;
          legs.push({ to: first, ms: each, show: true });
          if (passer) legs.push({ to: shooter, ms: each, show: true });
          if (HN) {
            legs.push({ to: { x: (shooter.x + HN.x) / 2, y: Math.min(shooter.y, HN.y) - 26 }, ms: each, show: true, ease: "ease-out" });
            legs.push({ to: HN, ms: each, show: true, ease: "ease-in" });
          }
        } else if (shooter) {
          if (!from) from = shooter;
          legs.push({ to: HN ?? shooter, ms: Math.max(60, left), show: true });
        }
      }
    }
    if (!from || !legs.length) return;
    const total = legs.reduce((t, l) => t + l.ms, 0) || 1;
    const frames: Keyframe[] = [{ transform: `translate(${from.x}px, ${from.y}px)`, opacity: 1, offset: 0 }];
    let acc = 0;
    legs.forEach((l, i) => {
      acc += l.ms;
      frames[frames.length - 1].easing = l.ease ?? "linear";
      frames.push({ transform: `translate(${l.to.x}px, ${l.to.y}px)`, opacity: l.show ? 1 : 0, offset: i === legs.length - 1 ? 1 : Math.min(1, acc / total) });
    });
    anim.current?.cancel();
    anim.current = b.animate(frames, { duration: Math.max(60, total), fill: "forwards" });
    if (c.paused) anim.current.pause();
    // n and hold are what change; the clock is read through a ref so a tick alone does not restart the ball
  }, [g, n, hold, tags, box, hoops, ball]);
  const paused = !!clock?.paused;
  useEffect(() => {
    if (paused) anim.current?.pause();
    else if (anim.current?.playState === "paused") anim.current.play();
  }, [paused]);
  useEffect(() => () => anim.current?.cancel(), []);
}

/** The band that crosses the courts on a moment (lib/moments.ts). */
function MomentBanner({ L, g, m }: { L: League; g: Game; m: Placed }) {
  const team = m.side != null ? L.teamById.get(m.side === 0 ? g.home : g.away) : null;
  return (
    <div key={`${m.play}-${m.kind}`} className="moment pointer-events-none absolute inset-x-0 top-1/2 z-10 -translate-y-1/2 border-y-2 border-ink bg-sheet/95 px-4 py-2.5 text-center shadow-[0_6px_0_rgba(23,21,15,0.12)]"
      style={team ? { borderColor: team.c1 } : undefined} role="status">
      <div className="kicker">{MOMENT_LABEL[m.kind]}</div>
      <div className="display mt-1 text-[1.5rem] leading-[1.05] md:text-[2.1rem]">{m.title}</div>
      <div className="num mt-1 text-[0.8rem] text-ink-2">{m.sub}</div>
    </div>
  );
}

/**
 * `settled`: the game is over, so the courts hold the whole shot chart, no tag is marked and there is no ball.
 * `moment`: the banner to show across the courts, if one is up.
 */
export function CourtFloor({ L, g, t, hold, settled = false, clock, moment }: {
  L: League; g: Game; t: number; hold: number | null; settled?: boolean; clock?: Clock; moment?: Placed | null;
}) {
  const lineups = useMemo<[Stint[][], Stint[][]]>(() => [rotation(L.rosters.get(g.home)!), rotation(L.rosters.get(g.away)!)], [L, g]);
  const spots = useMemo(() => shotSpots(g), [g]);
  const { lines, seg, marks, n, ball } = floorAt(g, lineups, t, hold);
  const tags = useRef(new Map<string, HTMLElement>());
  const boxEl = useRef<HTMLDivElement>(null);
  const hoopEls = useRef<(HTMLDivElement | null)[]>([null, null]);
  const ballEl = useRef<HTMLDivElement>(null);
  useBall(g, n, hold, settled ? undefined : clock, tags, boxEl, hoopEls, ballEl);

  const court = (side: 0 | 1) => {
    const id = side === 0 ? g.home : g.away;
    const team = L.teamById.get(id)!;
    let made = 0, tried = 0, threes = 0;
    const dots = [];
    for (let k = 0; k < n; k++) {
      const s = spots[k];
      if (!s || s.side !== side) continue;
      tried++;
      if (s.made) { made++; if (s.three) threes++; }
      const fresh = !settled && k === n - 1;
      dots.push(
        s.made
          ? <circle key={k} cx={s.x} cy={s.y} r={fresh ? 8 : 5.5} fill={team.c1} stroke="var(--ink)" strokeWidth="1.2" opacity={fresh ? 1 : 0.82} className={fresh ? "shot-new" : undefined} />
          : <path key={k} d={`M${s.x - 4.5} ${s.y - 4.5}l9 9m0 -9l-9 9`} stroke={fresh ? "var(--ink)" : "#7b6a4c"} strokeWidth={fresh ? 2.2 : 1.4} fill="none" className={fresh ? "shot-new" : undefined} />,
      );
    }
    return (
      <div className="min-w-0">
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <span className="flex items-center gap-2">
            <TeamTag L={L} id={id} size="sm" link={false} />
            {ball === side && !settled && <span className="label inline-flex items-center gap-1 text-[0.68rem] text-accent"><span className="inline-block h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />ball</span>}
          </span>
          <span className="num text-[0.72rem] text-muted">{made}/{tried} FG · {threes} threes</span>
        </div>
        <div className="relative w-full overflow-hidden border border-[#b49a6a]" style={{ aspectRatio: `500 / ${COURT_DEPTH}` }}>
          <CourtSvg depth={COURT_DEPTH} />
          <svg viewBox={`0 0 500 ${COURT_DEPTH}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">{dots}</svg>
          <div ref={(el) => { hoopEls.current[side] = el; }} className="absolute h-1 w-1" style={{ left: pctX(HOOP.x), top: pctY(HOOP.y) }} aria-hidden="true" />
          {lineups[side][seg].map((s, slot) => (
            <PlayerTag key={s.id} s={s} slot={slot} line={lines.get(`${side}:${s.id}`)} mark={settled ? undefined : marks.get(`${side}:${s.id}`)} color={team.c1}
              at={(el) => { if (el) tags.current.set(`${side}:${s.id}`, el); else tags.current.delete(`${side}:${s.id}`); }} />
          ))}
        </div>
      </div>
    );
  };
  return (
    <div className="mx-auto max-w-[62rem]">
      <div ref={boxEl} className="relative grid grid-cols-1 gap-3 sm:grid-cols-2">
        {court(1)}
        {court(0)}
        {moment && !settled && <MomentBanner L={L} g={g} m={moment} />}
        {!settled && <div ref={ballEl} className="pointer-events-none absolute left-0 top-0 z-[5] -ml-[7px] -mt-[7px] h-3.5 w-3.5 rounded-full border border-ink bg-[#c8641e] opacity-0 shadow-sm" aria-hidden="true" />}
      </div>
      <p className="mt-1.5 text-[0.75rem] italic text-muted">
        {settled ? "Every shot of the game, with the closing five and their points." : "The five on the floor for each side, and every shot so far."} A dot is a make, a cross a miss.
        Where a shot is drawn is illustration: the simulation records who shot and from what range, not the spot.
      </p>
    </div>
  );
}
