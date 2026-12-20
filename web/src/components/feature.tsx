"use client";
// A team's report set as a magazine feature: a dark hero with a picture and three large numbers, three columns
// (the side of the ball it was known for, the two men who made it go, the rotation), a row of questions, and the
// verdict over a second picture. For a real team that has artwork (lib/art.ts); every other team has the plain
// sheet (components/scoutsheet.tsx). The words are the written report's where there is one (lib/reports.ts).
//
// Nothing here is new information: the words are the written report's and the players' notes, the numbers the
// season's record. The pictures are illustrations made with an image model and are labeled as such.
import type { League } from "@/lib/league";
import type { LeagueTeam } from "@/lib/leagueDef";
import type { TeamArt } from "@/lib/art";
import { usePlayerNote } from "@/lib/notes";
import type { Scout } from "@/lib/scout";
import { ordinal } from "@/lib/scout";
import { shortNames } from "@/lib/story";
import { seasonLabel, type Stint } from "@/lib/types";
import { AwardIcon, AwardPips, AwardRow, awardsOf } from "./awards";
import { TeamMark } from "./Mark";
import { Portrait } from "./Portrait";

const NIGHT = "#0c1017";
const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const last = (name: string) => name.split(" ").filter((w) => !/^(Jr\.?|Sr\.?|II|III|IV)$/.test(w)).pop() ?? name;
const one = (v: number | null | undefined) => (v == null ? "–" : v.toFixed(1));
const pct = (v: number | null | undefined) => (v == null ? "–" : `${(v * 100).toFixed(1)}%`);

/** A section heading in the feature's voice: a serif italic line, as the mock-up sets them. */
function Head({ children }: { children: React.ReactNode }) {
  return <h3 className="display text-[1.7rem] italic leading-[1.05] md:text-[2rem]">{children}</h3>;
}
const Body = ({ children }: { children: React.ReactNode }) => <p className="mt-2.5 text-[1.08rem] leading-[1.45] text-ink-2">{children}</p>;

/** Three figures in a row, in the team's color. */
function Trio({ items, color }: { items: { big: string; small: string }[]; color: string }) {
  return (
    <div className="mt-3 grid grid-cols-3 divide-x divide-rule border-y border-rule py-2.5">
      {items.map((x) => (
        <div key={x.small} className="px-2 text-center">
          <div className="num text-[1.9rem] font-semibold leading-none" style={{ color }}>{x.big}</div>
          <div className="label mt-1.5 text-[0.78rem]! text-muted">{x.small}</div>
        </div>
      ))}
    </div>
  );
}

/** One of the two men the team ran through: his note if there is one, and three of his numbers. */
function Star({ s, fallback, color, kicker }: { s: Stint; fallback?: string; color: string; kicker: string }) {
  const note = usePlayerNote(s.id);
  const guard = (s.apg ?? 0) >= (s.rpg ?? 0) * 0.6;
  return (
    <section>
      <div className="label mb-1 text-[0.82rem]! tracking-[0.14em]!" style={{ color }}>{kicker}</div>
      <Head>{s.player.name}</Head>
      <AwardRow s={s} />
      {(note?.note ?? fallback) && <Body>{note?.note ?? fallback}</Body>}
      <Trio color={color} items={[
        { big: one(s.ppg), small: "Points" },
        guard ? { big: one(s.apg), small: "Assists" } : { big: one(s.rpg), small: "Rebounds" },
        { big: pct(s.fgp), small: "From the field" },
      ]} />
      {note && <p className="label mt-2.5 text-[0.78rem]! leading-relaxed text-muted"><span className="text-ink">Brings</span> {note.gives} · <span className="text-ink">Lacks</span> {note.lacks}</p>}
    </section>
  );
}

/** The side of the ball the team was known for, as a dark panel: a half court under pressure, and the two figures behind it. */
function Pressure({ t, defense, bright }: { t: LeagueTeam; defense: boolean; bright: string }) {
  const r = t.real!, rk = r.rank ?? {};
  const of = (n: number | undefined) => (n ? `${ordinal(n)} of ${r.teams}` : "");
  const rows = defense
    ? [{ big: pct(r.oefg), small: "Opponents' effective FG%", rank: of(rk.oefg) }, { big: one(r.otov), small: "Turnovers forced per 100 plays", rank: of(rk.otov) }]
    : [{ big: pct(r.efg), small: "Effective FG%", rank: of(rk.efg) }, { big: one(r.tov), small: "Turnovers per 100 plays", rank: of(rk.tov) }];
  // arrows in on a defense, out from the ball on an offense
  const arrows: [number, number, number, number][] = defense
    ? [[60, 250, 150, 170], [250, 330, 250, 230], [440, 250, 350, 170], [120, 60, 190, 110], [380, 60, 310, 110]]
    : [[250, 300, 110, 230], [250, 300, 390, 230], [250, 300, 250, 150], [110, 230, 150, 90], [390, 230, 350, 90]];
  return (
    <div className="mt-4 p-3 text-paper" style={{ background: NIGHT }}>
      <div className="label text-[0.85rem]! tracking-[0.16em]!" style={{ color: bright }}>{defense ? "The defensive pressure" : "Where the points came from"}</div>
      <div className="mt-2 grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-center gap-3">
        <svg viewBox="0 0 500 400" className="w-full" aria-hidden="true">
          <defs><marker id={`press-${t.id}`} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0l10 5-10 5z" fill={bright} /></marker></defs>
          <rect x="4" y="4" width="492" height="392" fill={`color-mix(in oklab, ${t.c1} 55%, ${NIGHT})`} />
          <g fill="none" stroke="#ffffff" strokeWidth="2" opacity="0.55">
            <rect x="4" y="4" width="492" height="392" />
            <rect x="170" y="4" width="160" height="190" />
            <circle cx="250" cy="194" r="60" />
            <path d="M30 4v80a236 236 0 0 0 440 0V4" />
            <circle cx="250" cy="52" r="9" />
            <path d="M220 40h60" />
          </g>
          {arrows.map(([x1, y1, x2, y2], i) => <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={bright} strokeWidth="9" strokeLinecap="round" markerEnd={`url(#press-${t.id})`} />)}
        </svg>
        <div className="space-y-3">
          {rows.map((x) => (
            <div key={x.small}>
              <div className="num text-[2.2rem] font-semibold leading-none" style={{ color: bright }}>{x.big}</div>
              <div className="label mt-1.5 text-[0.78rem]! leading-tight text-paper/85">{x.small}{x.rank && <span className="block text-paper/60">{x.rank}</span>}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** `sh` is the sheet to set: the written report laid over the rules' where there is one (components/scoutsheet.tsx). */
export function FeaturePage({ base, t, sc, sh, art, children }: {
  base: League; t: LeagueTeam; sc: Scout; sh: Scout["sheet"]; art: TeamArt; children?: React.ReactNode;
}) {
  const roster = base.rosters.get(t.id) ?? [];
  const starters = roster.slice(0, 5), bench = roster.slice(5);
  const r = t.real!, rk = r.rank ?? {};
  const season = roster[0]?.season ?? 0;
  const lg = base.U.league.get(season);
  const champion = roster.some((s) => s.ring);
  const outcome = champion ? "NBA champions" : lg?.runnerUp && lg.runnerUp === roster[0]?.team ? "NBA finalists" : r.playoffs ? "Playoff team" : "";
  // the two it ran through: the starters who scored most
  const [star, second] = [...starters].sort((a, b) => (b.ppg ?? 0) - (a.ppg ?? 0));
  const defense = (rk.def ?? 99) <= (rk.off ?? 99);
  // the brighter of the team's two colors is the one that reads on the dark panels
  const bright = lum(t.c2) > lum(t.c1) ? t.c2 : t.c1;
  const onLight = lum(t.c1) < 0.35 ? t.c1 : lum(t.c2) < 0.35 ? t.c2 : "var(--accent)";
  const sec = (...titles: string[]) => sh.sections.find((s) => titles.includes(s.title))?.body ?? "";
  const verdict = sh.verdict ?? sc.verdict;
  const ranked = (n: number | undefined) => (n ? ` (${ordinal(n)} of ${r.teams})` : "");
  const numbers = [
    { big: `${r.w}–${r.l}`, small: "Record" },
    { big: `${r.net >= 0 ? "+" : "−"}${Math.abs(r.net).toFixed(1)}`, small: "Net rating" },
    defense ? { big: one(r.drtg), small: `Defensive rating${ranked(rk.def)}` } : { big: one(r.ortg), small: `Offensive rating${ranked(rk.off)}` },
  ];
  const love = sh.love;
  const honored = roster.filter((s) => awardsOf(s).length > 0);
  // two men of one last name are told apart by an initial on a phone, where the portraits are small
  const short = shortNames(roster);
  const extra = [
    { title: defense ? "How they scored" : "How they defended", body: sec(defense ? "How they scored" : "How they defended") },
    { title: "The season, game by game", body: sec("The season, game by game") },
    { title: "The playoffs", body: sec("The playoffs") },
    ...sh.sections.filter((x) => x.title === "In this simulation"),
  ].filter((x) => x.body);
  const face = (s: Stint, big = false) => (
    <li key={s.id} className="min-w-0">
      <div className="relative aspect-square w-full overflow-hidden"><Portrait pid={s.pid} name={s.player.name} color={t.c1} size={big ? 160 : 110} className="!h-full !w-full" /><AwardPips s={s} size={big ? 18 : 14} className="max-sm:[&_svg]:h-3.5 max-sm:[&_svg]:w-3.5" /></div>
      <div className={`label mt-1 text-center leading-tight tracking-[0.04em]! max-sm:break-words sm:truncate ${big ? "text-[0.7rem]! sm:text-[0.76rem]!" : "text-[0.7rem]! sm:text-[0.66rem]!"}`}><span className="sm:hidden">{short.get(s.id) ?? last(s.player.name)}</span><span className="max-sm:hidden">{last(s.player.name)}</span></div>
    </li>
  );
  return (
    <article className="bg-sheet">
      {/* ------------------------------------------------ the hero */}
      <header className="relative isolate overflow-hidden text-paper" style={{ background: NIGHT }}>
        {art.hero ? (
          // below the wide layout the picture stands over the words, cut to the half the player is in, and fades
          // into the band; on a wide screen it lies behind them, on the right
          <div className="relative lg:static">
            {/* eslint-disable-next-line @next/next/no-img-element -- one pre-sized static picture */}
            <img src={art.hero} alt="" className="block aspect-[5/4] w-full object-cover object-[88%_12%] sm:aspect-[2/1] lg:absolute lg:inset-y-0 lg:right-0 lg:-z-10 lg:aspect-auto lg:h-full lg:w-auto lg:max-w-none" />
            <div className="absolute inset-x-0 bottom-0 h-2/5 lg:hidden" style={{ background: `linear-gradient(0deg, ${NIGHT} 0%, ${NIGHT}00 100%)` }} />
          </div>
        ) : star && (
          // no picture was made: the leading man's portrait, large, in the team's color
          <div className="absolute inset-y-0 right-0 -z-10 aspect-square h-full opacity-90"><Portrait pid={star.pid} name={star.player.name} color={t.c1} size={640} className="!h-full !w-full" /></div>
        )}
        <div className={`absolute inset-0 -z-10 ${art.hero ? "hidden lg:block" : ""}`} style={{ background: `linear-gradient(90deg, ${NIGHT} 0%, ${NIGHT} 30%, ${NIGHT}cc 46%, ${NIGHT}00 68%), linear-gradient(0deg, ${NIGHT}cc 0%, ${NIGHT}00 40%)` }} />
        <div className={`relative grid grid-cols-1 gap-6 p-4 md:p-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] ${art.hero ? "max-lg:-mt-10 max-lg:pt-0" : ""}`}>
          <div className="min-w-0">
            <div className="label text-[0.8rem]! tracking-[0.2em]! text-paper/70">Perpetual Sports · the scouting report</div>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
              <TeamMark team={t} size={52} label={t.name} />
              <div className="label text-[1.1rem]! tracking-[0.1em]!" style={{ color: bright }}>{seasonLabel(season)} {t.name.replace(/^\d{4}–\d{2} /, "")}</div>
              {outcome && <div className="label flex items-center gap-1.5 text-[1.1rem]! tracking-[0.1em]! text-paper">{champion && <AwardIcon k="champion" size={30} />}{outcome}</div>}
            </div>
            <h2 className="display mt-4 max-w-[18ch] text-[2.2rem] italic leading-[0.98] sm:text-[2.5rem] md:text-[3.7rem]">{sh.headline}</h2>
            <div className="mt-4 h-[3px] w-24" style={{ background: bright }} />
            <p className="mt-4 max-w-[52ch] text-[1.1rem] leading-snug text-paper/90 sm:text-[1.2rem]">{sh.lead[0]}</p>
            {/* three even columns on a phone, so the third figure is not dropped to a line of its own */}
            <dl className="mt-6 grid grid-cols-3 divide-x divide-paper/25 sm:mt-7 sm:flex sm:flex-wrap sm:gap-y-4">
              {numbers.map((x) => (
                <div key={x.small} className="min-w-0 px-3 first:pl-0 sm:px-5">
                  <dd className="display text-[1.75rem] leading-none sm:text-[2.4rem] md:text-[3.1rem]">{x.big}</dd>
                  <dt className="label mt-2 max-w-[13rem] text-[0.74rem]! leading-tight text-paper/85 sm:text-[0.85rem]!">{x.small}</dt>
                </div>
              ))}
            </dl>
          </div>
          <div aria-hidden="true" />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-paper/15 px-4 py-2 md:px-8">
          <span />
          <span className="label text-[0.72rem]! text-paper/60">{art.hero ? "Illustration made with an AI image model. Not a photograph." : star ? `Portrait: ${star.player.name}` : ""}</span>
        </div>
      </header>

      {/* ------------------------------------------------ three columns */}
      <div className="grid grid-cols-1 gap-x-8 gap-y-8 px-4 py-6 md:p-8 lg:grid-cols-3">
        <section>
          <Head>{defense ? "How they defended" : "How they scored"}</Head>
          <Body>{sec(defense ? "How they defended" : "How they scored")}</Body>
          <Pressure t={t} defense={defense} bright={bright} />
        </section>

        <div className="space-y-7 lg:border-x lg:border-rule lg:px-8">
          {star && <Star s={star} fallback={sh.lead[1]?.startsWith(star.player.name) || sh.lead[1]?.startsWith(last(star.player.name)) ? sh.lead[1] : undefined} color={onLight} kicker="Who made it go" />}
          {second && <Star s={second} color={onLight} kicker="And beside him" />}
        </div>

        <section>
          <Head>The rotation</Head>
          <Body>{sec("The rotation", "Pace and the rotation")}</Body>
          <div className="mt-4 p-3 text-paper" style={{ background: NIGHT }}>
            <div className="label text-[0.85rem]! tracking-[0.16em]!" style={{ color: bright }}>Starters</div>
            <ol className="mt-2 grid grid-cols-5 gap-1.5">{starters.map((s) => face(s, true))}</ol>
            {bench.length > 0 && (
              <>
                <div className="label mt-3 border-t border-paper/20 pt-2 text-[0.85rem]! tracking-[0.16em]!" style={{ color: bright }}>The bench</div>
                <ol className="mt-2 grid grid-cols-4 gap-x-1.5 gap-y-2 sm:grid-cols-7 sm:gap-1">{bench.map((s) => face(s))}</ol>
              </>
            )}
            {honored.length > 0 && (
              <div className="mt-3 border-t border-paper/20 pt-2">
                <div className="label text-[0.85rem]! tracking-[0.16em]!" style={{ color: bright }}>Honors that season</div>
                <ul className="mt-1.5 space-y-1.5">
                  {honored.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="label text-[0.8rem]! text-paper">{last(s.player.name)}</span>
                      {awardsOf(s).map((a) => <span key={a.key} className="flex items-center gap-1" title={a.label}><AwardIcon k={a.key} rank={a.rank} size={20} /><span className="label text-[0.72rem]! text-paper/80">{a.short}</span></span>)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* ------------------------------------------------ the questions */}
      <div className="grid grid-cols-1 gap-x-8 gap-y-8 border-t border-rule px-4 py-6 md:p-8 lg:grid-cols-3">
        <section>
          <Head>The uncomfortable question</Head>
          <Body>{sh.takeaways.question}</Body>
          <Body>{sh.takeaways.risk}</Body>
        </section>
        <section className="lg:border-x lg:border-rule lg:px-8">
          <Head>{love.same ? "The five to finish with" : "The lineup we’d pay to watch"}</Head>
          <ol className="mt-3 grid grid-cols-5 gap-1.5">{love.five.map((s) => face(s, true))}</ol>
          <Body>{love.note}</Body>
        </section>
        <section>
          <Head>How would you beat them?</Head>
          <Body>{sec("Where they could be had")}</Body>
          <Body><span className="label mr-1.5 text-[0.8rem]!" style={{ color: onLight }}>Their strength</span>{sh.takeaways.strength}</Body>
        </section>
      </div>

      {/* ------------------------------------------------ the rest of the record, and how the offense set up */}
      <div className="border-t border-rule bg-paper px-4 py-6 md:p-8">
        <div className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-2 lg:grid-cols-3">
          {extra.map((x) => (
            <div key={x.title}>
              <h4 className="label text-[0.9rem]! tracking-[0.1em]!" style={{ color: onLight }}>{x.title}</h4>
              <p className="mt-1.5 text-[1.05rem] leading-[1.45] text-ink-2">{x.body}</p>
            </div>
          ))}
        </div>
      </div>

      {/* ------------------------------------------------ the verdict */}
      <footer className={`relative isolate overflow-hidden text-paper ${art.closing ? "lg:flex lg:min-h-[27rem] lg:items-center" : ""}`} style={{ background: NIGHT }}>
        {art.closing && (
          <>
            {/* stacked over the words on a narrow screen; on a wide one the whole picture, as tall as the band, on its left */}
            {/* eslint-disable-next-line @next/next/no-img-element -- one pre-sized static picture */}
            <img src={art.closing} alt="" className="block w-full lg:absolute lg:inset-y-0 lg:left-0 lg:-z-10 lg:h-full lg:w-auto lg:max-w-none" />
            <div className="absolute inset-0 -z-10 hidden lg:block" style={{ background: `linear-gradient(270deg, ${NIGHT} 0%, ${NIGHT} 50%, ${NIGHT}00 66%)` }} />
          </>
        )}
        <div className={`px-4 py-6 md:p-8 ${art.closing ? "lg:ml-[46%]" : ""}`}>
          <div className="flex items-center gap-3"><span className="label text-[1rem]! tracking-[0.2em]!" style={{ color: bright }}>The verdict</span><span className="h-px flex-1" style={{ background: bright }} /></div>
          <p className="display mt-3 text-[1.7rem] italic leading-[1.08] md:text-[2.3rem]">{verdict}</p>
        </div>
      </footer>
      {children && <div className="space-y-4 px-4 py-6 md:p-8">{children}</div>}
    </article>
  );
}
