"use client";
// A team's scouting report as a page: the team and its five large across the top, the write-up under them, and
// down the side the team at a glance, three takeaways beside how its offense sets up, the best five it can put out
// and the verdict. Every line is written by rule from the team's numbers (lib/scout.ts sheetOf): there is no hand
// in it, so all the pool's teams have one.
import type { League } from "@/lib/league";
import { powerOf, powerText } from "@/lib/league";
import type { LeagueTeam, TeamKind } from "@/lib/leagueDef";
import { useTeamArt } from "@/lib/art";
import { useWrittenReport } from "@/lib/reports";
import type { Scout } from "@/lib/scout";
import { shortNames } from "@/lib/story";
import { seasonLabel, type Stint } from "@/lib/types";
import { TeamMark } from "./Mark";
import { FeaturePage } from "./feature";
import { Portrait } from "./Portrait";

const GOLD = "#d8a13a";
const KIND_LABEL: Record<TeamKind, string> = {
  season: "A real single-season team", decade: "A franchise's best of one decade", college: "College alumni",
  franchise: "An all-time franchise roster", themed: "A themed roster",
};

/** The heading every panel of the page carries: a tab in the accent color on the panel's top edge. */
function Tab({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) {
  return <h3 className={`label inline-block px-3 py-1 text-[0.78rem] tracking-[0.16em] ${dark ? "text-[#f2c879]" : "bg-accent text-paper"}`}>{children}</h3>;
}

const ICONS = {
  offense: <path d="M4 20V14M10 20V9M16 20V5M22 20V2" strokeWidth="3" strokeLinecap="square" />,
  defense: <path d="M13 2l9 3v7c0 5-4 9-9 11-5-2-9-6-9-11V5l9-3z" strokeWidth="2.2" strokeLinejoin="round" />,
  trait: <path d="M4 8h17m0 0l-4-4m4 4l-4 4M22 18H5m0 0l4-4m-4 4l4 4" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />,
};

/** The five as it sets up in the half court: names where the simulator's formation puts them, the ball's first two ways out. */
export function Look({ look, title = "Likely offensive look", note }: { look: Scout["sheet"]["look"]; title?: string; note?: string }) {
  // the formation of lib/choreo.ts, in a half court 500 wide: point, two wings, two men inside
  const at: [number, number][] = [[250, 340], [84, 262], [416, 262], [362, 112], [138, 112]];
  return (
    <div className="bg-ink p-3 text-paper">
      <div className="label text-center text-[0.72rem] tracking-[0.16em] text-[#f2c879]">{title}</div>
      <svg viewBox="0 0 500 400" className="mt-2 w-full" role="img" aria-label={`${look.names[look.from]} has the ball; it goes first to ${look.to.map((i) => look.names[i]).join(" and ")}.`}>
        <defs>
          <marker id="look-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0l10 5-10 5z" fill={GOLD} /></marker>
        </defs>
        <g fill="none" stroke={GOLD} strokeWidth="2" opacity="0.8">
          <rect x="4" y="4" width="492" height="392" />
          <rect x="170" y="4" width="160" height="190" />
          <circle cx="250" cy="194" r="60" />
          <path d="M30 4v80a236 236 0 0 0 440 0V4" />
          <circle cx="250" cy="52" r="9" />
          <path d="M220 40h60" />
        </g>
        {look.to.map((i) => {
          const [x1, y1] = at[look.from], [x2, y2] = at[i];
          const d = Math.hypot(x2 - x1, y2 - y1) || 1, k = 64 / d;
          return <line key={i} x1={x1 + (x2 - x1) * k} y1={y1 + (y2 - y1) * k} x2={x2 - (x2 - x1) * k} y2={y2 - (y2 - y1) * k} stroke={GOLD} strokeWidth="3" markerEnd="url(#look-arrow)" />;
        })}
        {look.names.map((name, i) => {
          const [x, y] = at[i];
          // the court is drawn small, so the names are set large; a long one is kept inside the lines
          const w = Math.min(210, Math.max(96, name.length * 17 + 30));
          const cx = Math.max(w / 2 + 8, Math.min(492 - w / 2, x));
          return (
            <g key={i}>
              <rect x={cx - w / 2} y={y - 25} width={w} height="50" rx="25" fill={i === look.from ? "#fff3d6" : GOLD} />
              <text x={cx} y={y + 10} textAnchor="middle" fontSize="29" fontWeight="700" fill="#17150f" textLength={name.length * 17 + 30 > 210 ? 186 : undefined} lengthAdjust="spacingAndGlyphs" style={{ fontFamily: "var(--font-barlow), sans-serif" }}>{name}</text>
            </g>
          );
        })}
      </svg>
      {note && <p className="mt-2 text-[0.84rem] leading-snug text-paper/85">{note}</p>}
    </div>
  );
}

/**
 * `rung` is the team's place on the ladder, when it has one. `children` go under the write-up: what the page the
 * sheet sits on has to add (the viewer's own team against this one, links onward). `page`: the sheet is on the
 * team's own page, under its name, so on a phone the name is not set a second and third time.
 */
export function ScoutSheet({ base, t, sc, rung, span, page = false, children }: {
  base: League; t: LeagueTeam; sc: Scout; rung?: number | null; page?: boolean;
  /** the lowest and highest strength on the ladder, for the bar in the strip */
  span?: { lo: number; hi: number };
  children?: React.ReactNode;
}) {
  const roster = base.rosters.get(t.id) ?? [];
  const starters = roster.slice(0, 5), bench = roster.slice(5);
  const sameSeason = roster.every((p) => p.season === roster[0]?.season);
  // under a small portrait on a phone there is room for a last name, not a full one
  const short = shortNames(roster);
  const tag = (s: Stint) => <><span className="sm:hidden">{short.get(s.id)}</span><span className="max-sm:hidden">{s.player.name}</span></>;
  // a real team may have its report written out in prose (lib/reports.ts): the words replace the rule-written
  // ones; what the simulation makes of the team is still the rules' to say
  const written = useWrittenReport(t.id, base.def.dataVersion);
  // a real team with artwork is set as a feature (components/feature.tsx)
  const art = useTeamArt(t.id);
  const sh: Scout["sheet"] = written
    ? {
        ...sc.sheet, headline: written.headline, lead: written.lead, verdict: written.verdict,
        sections: [...written.sections, ...sc.sheet.sections.filter((x) => x.title === "In this simulation")],
        ...(written.glance?.length === 3 ? { glance: sc.sheet.glance.map((g, i) => ({ ...g, ...written.glance![i] })) } : {}),
        ...(written.takeaways ? { takeaways: written.takeaways } : {}),
        ...(written.look ? { lookNote: written.look } : {}),
        ...(written.love ? { love: { ...sc.sheet.love, note: written.love } } : {}),
      }
    : sc.sheet;
  if (art && t.real) return <FeaturePage base={base} t={t} sc={sc} sh={sh} art={art}>{children}</FeaturePage>;
  const p = powerOf(base, t);
  const lo = span?.lo ?? -15, hi = span?.hi ?? 40;
  const at = (v: number) => Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1)));
  const take = (mark: string, color: string, title: string, body: string) => (
    <div className="flex gap-3 border-b border-rule py-3 last:border-b-0">
      <span className="grid h-7 w-7 flex-none place-items-center rounded-full text-[1.1rem] font-semibold leading-none text-paper" style={{ background: color }} aria-hidden="true">{mark}</span>
      <div>
        <div className="label text-[0.78rem] tracking-[0.12em]" style={{ color }}>{title}</div>
        <p className="mt-0.5 text-[0.95rem] leading-snug">{body}</p>
      </div>
    </div>
  );
  return (
    <article className="bg-sheet">
      {/* the strip: where it stands and how strong it is */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 bg-ink px-4 py-2.5 text-paper">
        {rung != null && rung > 0 && <span className="num text-[1.2rem]" title="Its rung on the ladder">{rung}</span>}
        <span className={`items-center gap-2 bg-paper px-2.5 py-1 text-ink ${page ? "hidden sm:flex" : "flex"}`}><TeamMark team={t} size={22} /><span className="display text-[1.05rem] leading-none">{t.short}</span></span>
        <span className="flex items-center gap-3" title="Points better than an average real NBA team">
          <span className="text-[0.95rem] text-paper/80">Strength</span>
          <span className="num text-[1.2rem] font-semibold">{powerText(p)}</span>
          <span className="relative inline-block h-2.5 w-24 bg-paper/20 sm:w-40" aria-hidden="true">
            <span className="absolute inset-y-0" style={{ left: `${Math.min(at(p), at(0)) * 100}%`, width: `${Math.abs(at(p) - at(0)) * 100}%`, background: GOLD }} />
            <span className="absolute inset-y-[-3px] w-px bg-paper" style={{ left: `${at(0) * 100}%` }} />
          </span>
        </span>
      </div>

      <div className="grid grid-cols-1 gap-x-8 gap-y-8 p-4 md:p-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        {/* ------------------------------------------------ the team and the write-up */}
        <div className="min-w-0">
          <header className={`items-center gap-4 ${page ? "hidden sm:flex" : "flex"}`}>
            <TeamMark team={t} size={84} label={t.name} />
            <div className="min-w-0">
              <div className="label text-[0.8rem] tracking-[0.14em] text-accent">{KIND_LABEL[t.kind]}</div>
              <h2 className="display text-[2.2rem] leading-[1] md:text-[3rem]">{t.name}</h2>
              <div className="label mt-1.5 text-[0.78rem] tracking-[0.12em] text-ink-2">{sh.subtitle}</div>
            </div>
          </header>

          {/* on a phone each label sits over its row, so the portraits have the whole width */}
          <div className={`grid grid-cols-1 gap-y-2 sm:grid-cols-[4.2rem_minmax(0,1fr)] sm:items-center sm:gap-x-3 sm:gap-y-4 ${page ? "sm:mt-6" : "mt-6"}`}>
            <div className="label border-b-2 border-accent pb-1 text-[0.75rem] leading-tight tracking-[0.14em] max-sm:w-fit">Starting five</div>
            <ol className="grid grid-cols-5 gap-2">
              {starters.map((s) => (
                <li key={s.id} className="min-w-0 border border-rule bg-paper">
                  <div className="relative aspect-square w-full overflow-hidden"><Portrait pid={s.pid} name={s.player.name} color={t.c1} size={220} className="!h-full !w-full" /></div>
                  <div className="px-1 py-1.5 text-center">
                    <div className="label text-[0.72rem] leading-tight tracking-[0.04em] max-sm:break-words sm:truncate sm:text-[0.74rem] sm:tracking-[0.06em] md:text-[0.86rem]">{tag(s)}</div>
                    <div className="num mt-0.5 text-[0.68rem] text-ink-2">{s.pos ?? ""}{!sameSeason && <><span className="max-sm:hidden">{s.pos ? " · " : ""}</span><span className="max-sm:block">{seasonLabel(s.season)}</span></>}</div>
                  </div>
                </li>
              ))}
            </ol>
            {bench.length > 0 && (
              <>
                <div className="label border-b-2 border-accent pb-1 text-[0.75rem] tracking-[0.14em] max-sm:mt-3 max-sm:w-fit">Bench</div>
                <ol className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                  {bench.map((s) => (
                    <li key={s.id} className="min-w-0 border border-rule bg-paper">
                      <div className="relative aspect-square w-full overflow-hidden"><Portrait pid={s.pid} name={s.player.name} color={t.c1} size={120} className="!h-full !w-full" /></div>
                      <div className="label truncate px-1 py-1 text-center text-[0.68rem] leading-tight tracking-[0.04em] sm:text-[0.62rem]">{tag(s)}</div>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>

          <section className="mt-8 border border-rule">
            <div className="-mt-px"><Tab>Scouting report</Tab></div>
            <div className="px-4 pb-5 pt-3 md:px-6">
              <p className="display text-[1.9rem] italic leading-[1.05] md:text-[2.5rem]"><span className="border-b-4 border-[#d8a13a]/70">{sh.headline}</span></p>
              <div className="mt-4 space-y-2 text-[1.08rem] leading-snug">{sh.lead.map((x) => <p key={x}>{x}</p>)}</div>
              <div className="mt-5 grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
                {sh.sections.map((s) => (
                  <div key={s.title}>
                    <h4 className="label text-[0.8rem] tracking-[0.1em] text-accent">{s.title}</h4>
                    <p className="mt-1 text-[0.93rem] leading-snug text-ink-2">{s.body}</p>
                  </div>
                ))}
              </div>
              {written && <p className="label mt-5 text-[0.68rem] text-muted">{t.kind === "season" ? "Written by Claude from this season\u2019s record · every figure checked against it" : "Written by Claude from each player\u2019s season on record and the simulation\u2019s results · every figure checked against them"}</p>}
            </div>
          </section>
          {children && <div className="mt-6 space-y-4">{children}</div>}
        </div>

        {/* ------------------------------------------------ the side of the page */}
        <div className="min-w-0 space-y-5">
          <section className="border border-rule">
            <div className="-mt-px"><Tab>Team at a glance</Tab></div>
            {/* three across where there is room; on a phone three rows, the mark beside the words */}
            <div className="divide-y divide-rule px-4 py-1 sm:grid sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:px-2 sm:py-4">
              {sh.glance.map((g) => (
                <div key={g.icon} className="flex items-start gap-3 py-3 sm:block sm:px-2 sm:py-0 sm:text-center">
                  <svg viewBox="0 0 26 24" className="h-8 w-8 flex-none sm:mx-auto" fill="none" stroke="var(--accent)" aria-hidden="true">{ICONS[g.icon]}</svg>
                  <div className="min-w-0">
                    <div className="label text-[0.86rem] leading-tight tracking-[0.1em] sm:mt-2">{g.title}</div>
                    <p className="mt-1 text-[0.92rem] leading-snug text-ink-2 sm:text-[0.84rem]">{g.sub}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="border border-rule">
            <div className="-mt-px"><Tab>Key takeaways</Tab></div>
            <div className="grid grid-cols-1 gap-4 p-3 sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
              <div>
                {take("+", "var(--ok)", "Greatest strength", sh.takeaways.strength)}
                {take("?", "#b7791f", "Biggest question", sh.takeaways.question)}
                {take("−", "var(--bad)", "Primary risk", sh.takeaways.risk)}
              </div>
              <Look look={sh.look} title={sh.lookTitle} note={sh.lookNote} />
            </div>
          </section>

          <section className="bg-ink p-4 text-paper">
            <Tab dark>{sh.love.same ? "The five to finish with" : "The lineup we’d love to see"}</Tab>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <ol className="grid grid-cols-5 gap-1.5">
                {sh.love.five.map((s: Stint) => (
                  <li key={s.id} className="min-w-0">
                    <div className="relative aspect-[4/5] w-full overflow-hidden"><Portrait pid={s.pid} name={s.player.name} color={t.c1} size={160} className="!h-full !w-full" /></div>
                    <div className="label mt-1 truncate text-center text-[0.68rem] tracking-[0.06em]">{s.player.name.split(" ").slice(-1)[0]}</div>
                  </li>
                ))}
              </ol>
              <p className="border-l-2 pl-3 text-[0.95rem] leading-snug text-paper/90" style={{ borderColor: GOLD }}>{sh.love.note}</p>
            </div>
          </section>

          <section className="border border-rule">
            <div className="-mt-px"><Tab>The verdict</Tab></div>
            <div className="px-4 pb-4 pt-3">
              <p className="display border-l-4 border-accent pl-4 text-[1.35rem] italic leading-snug md:text-[1.6rem]">{sh.verdict ?? sc.verdict}</p>
              <p className="mt-3 text-[0.92rem] text-ink-2">{sh.series}</p>
            </div>
          </section>
        </div>
      </div>
    </article>
  );
}
