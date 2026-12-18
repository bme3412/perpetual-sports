"use client";
// A pool team as something to look at and to play: its five as portraits, how the viewer's own team is forecast
// to do against it, and where it stands on the ladder. Used by the panel that opens under a rung on the ladder
// (components/climb.tsx) and by the team's own page (app/league: ?t=<id>).
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { scheduledOdds } from "@/lib/forecast";
import { CALLS_PER_DAY } from "@/lib/ladder";
import { GUEST_ID, nickname, powerOf, powerText, type League } from "@/lib/league";
import type { LeagueTeam, TeamKind } from "@/lib/leagueDef";
import { scoutTeam } from "@/lib/scout";
import { encodeRoster } from "@/lib/share";
import { seasonLabel, type Stint } from "@/lib/types";
import type { useLadder } from "@/lib/useLadder";
import { TeamMark } from "./Mark";
import { TIERS } from "./climb";
import { eraName } from "./league";
import { Portrait } from "./Portrait";
import { ScoutBrief } from "./scout";

type Ladder = ReturnType<typeof useLadder>;

export const KIND_LABEL: Record<TeamKind, string> = {
  season: "A real single-season team", decade: "A franchise's best of one decade", college: "College alumni",
  franchise: "An all-time franchise roster", themed: "A themed roster",
};

/** A link that rebuilds this team's roster in the Lab. */
export const labLink = (t: LeagueTeam, roster: Stint[]) =>
  `/lab?s=${encodeRoster({
    v: 1, c: null, o: "greatness", n: Math.min(15, Math.max(5, roster.length)), ids: roster.map((x) => x.id), name: t.name,
    r: { candidate: [], roster: [{ kind: "uniquePlayer" }], prefer: [] },
  })}`;

const one = (v: number | null) => (v == null ? "–" : v.toFixed(1));

/** The starting five as portraits with their real numbers that season, and the bench as a line of names. */
export function TeamFive({ L, id, size = 76 }: { L: League; id: string; size?: number }) {
  const t = L.teamById.get(id)!;
  const roster = L.rosters.get(id)!;
  // a team of one season does not need the season repeated under every name
  const sameSeason = roster.every((p) => p.season === roster[0].season);
  return (
    <div>
      <ol className="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-5">
        {roster.slice(0, 5).map((p) => (
          <li key={p.id} className="min-w-0">
            <Portrait pid={p.pid} name={p.player.name} color={t.c1} size={size} />
            <div className="mt-1.5 text-[0.98rem] font-semibold leading-tight">{p.player.name}</div>
            <div className="label mt-0.5 text-[0.68rem] text-muted">{p.pos ?? ""}{sameSeason ? "" : ` · ${seasonLabel(p.season)}`}</div>
            <div className="num mt-0.5 text-[0.78rem] text-ink-2" title="His real averages that season">{one(p.ppg)} pts · {one(p.rpg)} reb · {one(p.apg)} ast</div>
          </li>
        ))}
      </ol>
      {roster.length > 5 && (
        <p className="mt-3 text-[0.9rem] leading-snug text-ink-2">
          <span className="label mr-2 text-[0.68rem] text-muted">Bench</span>
          {roster.slice(5).map((p) => p.player.name).join(" · ")}
        </p>
      )}
    </div>
  );
}

/**
 * The viewer's team against this one: the chance of winning on each court (lib/forecast.ts, the pairing simulated
 * 400 times a court), and the button to call the team out when it is one of the teams in reach. Nothing is
 * shown for a visitor with no team but the way to start one.
 */
export function Versus({ ladder, base, id, onCall }: { ladder: Ladder; base: League; id: string; onCall?: (idx: number) => void }) {
  const { GL, team, live } = ladder;
  // the simulations take a moment: run them after the panel has been drawn, never while it is being drawn
  const [odds, setOdds] = useState<{ id: string; away: number; home: number } | null>(null);
  useEffect(() => {
    if (!GL) return;
    const timer = setTimeout(() => setOdds({ id, away: 1 - scheduledOdds(GL, id, GUEST_ID).p, home: scheduledOdds(GL, GUEST_ID, id).p }), 40);
    return () => clearTimeout(timer);
  }, [GL, id]);
  if (!ladder.hasTeam) {
    return <p className="text-[0.95rem] text-ink-2">Could your team beat them? <Link href="/lab" className="text-accent underline underline-offset-4">Build one in the Lab</Link> and find out.</p>;
  }
  if (!GL || !team) return null;
  const shown = odds?.id === id ? odds : null;
  const pc = (p: number) => `${Math.round(p * 100)}%`;
  const call = ladder.options.find((o) => o.team.id === id);
  const can = !!call && ladder.callsLeft > 0 && !live;
  const their = team.pos + 1 > (ladder.order?.findIndex((x) => x.id === id) ?? 0) + 1 ? "above" : "below";
  return (
    <div className="border-t border-rule pt-3">
      <div className="label text-[0.68rem] text-muted">{team.name} against the {nickname(base, id)}</div>
      <div className="mt-1.5 flex flex-wrap items-end gap-x-7 gap-y-2">
        <div><div className="num text-[1.9rem] leading-none">{shown ? pc(shown.away) : "…"}</div><div className="label mt-1 text-[0.68rem] text-muted">You win on their court</div></div>
        <div><div className="num text-[1.9rem] leading-none text-ink-2">{shown ? pc(shown.home) : "…"}</div><div className="label mt-1 text-[0.68rem] text-muted">You win at home</div></div>
        {call && onCall && (
          <button type="button" disabled={!can} onClick={() => onCall(call.idx)} className={`label ml-auto px-3 py-2 text-[0.75rem] ${can ? "bg-ink text-paper hover:bg-accent" : "border border-rule text-muted"}`}>
            Call them out · {ladder.callsLeft} of {CALLS_PER_DAY} left
          </button>
        )}
      </div>
      <p className="mt-2 text-[0.8rem] italic leading-snug text-muted">
        {call ? "A called game is played now, on their court. Win and you take their rung; lose and you fall as far as you reached."
          : their === "above" ? "They are out of reach of a called game for now: you can call out teams up to a fifth of your rank above you."
          : "They are below you: you only meet them in a scheduled game."}
        {" "}An estimate from an unvalidated model.
      </p>
    </div>
  );
}

/** Where a rung is on the whole ladder, as a bar of the four tiers with a mark on it (and the viewer's own team, if any). */
export function RungBar({ rank, total, own, color }: { rank: number; total: number; own?: number | null; color: string }) {
  const at = (r: number) => {
    let left = 0;
    for (let i = 0; i < TIERS.length; i++) {
      const from = i === 0 ? 1 : TIERS[i - 1].to + 1, to = Math.min(TIERS[i].to, total);
      if (r <= to) return left + ((r - from + 0.5) / (to - from + 1)) * TIERS[i].share;
      left += TIERS[i].share;
    }
    return 1;
  };
  const tier = TIERS.find((t) => rank <= t.to) ?? TIERS[TIERS.length - 1];
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span><span className="num text-[2rem] leading-none">{rank}</span><span className="label ml-2 text-[0.68rem] text-muted">of {total} on the ladder</span></span>
        <span className="display text-[1.1rem]">{tier.name}</span>
      </div>
      <div className="relative mt-2 flex h-3 border border-ink bg-sheet" role="img" aria-label={`Rung ${rank} of ${total}: ${tier.name.toLowerCase()}`}>
        {TIERS.map((t, i) => <span key={t.name} className={`h-full ${i ? "border-l border-ink" : ""}`} style={{ width: `${t.share * 100}%`, background: i === 0 ? "var(--wood)" : undefined }} />)}
        <span className="absolute -inset-y-1.5 w-[5px] -translate-x-1/2 ring-2 ring-paper" style={{ left: `${at(rank) * 100}%`, background: color }} />
        {own != null && <span className="absolute -inset-y-1 w-[3px] -translate-x-1/2 bg-accent" style={{ left: `${at(own) * 100}%` }} title={`Your team: No. ${own}`} />}
      </div>
      <div className="label mt-1 flex justify-between text-[0.68rem] text-muted"><span>1 · the summit</span>{own != null && <span className="text-accent">▎your team, No. {own}</span>}<span>{total}</span></div>
    </div>
  );
}

/** The panel that opens under a rung on the ladder. */
export function TeamScout({ base, ladder, id, onCall }: { base: League; ladder: Ladder; id: string; onCall: (idx: number) => void }) {
  const t = base.teamById.get(id)!;
  return (
    <div className="space-y-4 bg-sheet p-4 md:p-5" style={{ boxShadow: `inset 4px 0 0 ${t.c1}` }}>
      <div className="flex items-start gap-4">
        <TeamMark team={t} size={64} />
        <div>
        <div className="kicker">{KIND_LABEL[t.kind]}</div>
        <div className="display mt-1 text-[1.6rem] leading-[1.05]">{t.name}</div>
        <div className="label mt-1.5 text-[0.68rem] text-muted">Strength {powerText(powerOf(base, t))} · home court: {eraName(t.homeEra).toLowerCase()} rules</div>
        </div>
      </div>
      <TeamFive L={base} id={id} size={68} />
      <Report base={base} order={ladder.order} id={id} />
      <Versus ladder={ladder} base={base} id={id} onCall={onCall} />
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        <Link href={`/league?t=${encodeURIComponent(id)}`} className="label text-[0.7rem] text-accent hover:underline">Full team page →</Link>
        <Link href={labLink(t, base.rosters.get(id)!)} className="label text-[0.7rem] text-accent hover:underline">Open the roster in the Lab →</Link>
      </div>
    </div>
  );
}

/** The scouting report in short, for a team opened on the Ladder: the verdict, the outlook and how it plays. */
function Report({ base, order, id }: { base: League; order: LeagueTeam[] | null; id: string }) {
  const sc = useMemo(() => (order ? scoutTeam(base, order, id) : null), [base, order, id]);
  if (!sc) return null;
  return (
    <div className="border-t border-rule pt-4">
      <div className="label text-[0.72rem] text-muted">Scouting report</div>
      <p className="mt-1.5 max-w-4xl text-[1.12rem] leading-snug">{sc.verdict}</p>
      <div className="mt-4"><ScoutBrief sc={sc} /></div>
    </div>
  );
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;
const KIND_PLURAL: Record<TeamKind, string> = { season: "real season teams", decade: "franchise decades", college: "college teams", franchise: "all-time franchise rosters", themed: "themed rosters" };

/**
 * What the team really did, as a row of figures under its name. A real season team has a record to show (observed:
 * wins, losses, net rating, the title); any other kind never played together, so it is described by what it is
 * made of: the seasons it draws on and the honours in them.
 */
export function TeamFacts({ L, id }: { L: League; id: string }) {
  const t = L.teamById.get(id)!;
  const roster = L.rosters.get(id)!;
  const facts: { big: string; small: string }[] = [];
  if (t.kind === "season" && t.real) {
    const season = Number(t.id.split(":")[1]);
    const champion = !!t.fr && L.U.league.get(season)?.champion === t.fr;
    const nets = L.def.teams.filter((x) => x.real).map((x) => x.real!.net).sort((a, b) => b - a);
    const place = nets.indexOf(t.real.net) + 1;
    facts.push({ big: `${t.real.w}–${t.real.l}`, small: "Real record" });
    facts.push({ big: champion ? "Champions" : t.real.playoffs ? "Playoffs" : "No playoffs", small: champion ? "Won the title" : t.real.playoffs ? "Made the playoffs, no title" : "Missed the playoffs" });
    facts.push({ big: `${t.real.net > 0 ? "+" : ""}${t.real.net.toFixed(1)}`, small: `Net rating · ${place === 1 ? "the best" : `${ordinal(place)} best`} of the ${nets.length} real seasons here` });
  } else {
    const seasons = roster.map((p) => p.season);
    const lo = Math.min(...seasons), hi = Math.max(...seasons);
    const stars = roster.filter((p) => p.allStar).length, mvps = roster.filter((p) => p.mvp).length;
    facts.push({ big: lo === hi ? seasonLabel(lo) : `${seasonLabel(lo).slice(0, 4)}–${String(hi).slice(2)}`, small: `${roster.length} player-seasons from ${lo === hi ? "one season" : "these years"}` });
    facts.push({ big: String(stars), small: `All-Star ${stars === 1 ? "season" : "seasons"} among them` });
    if (mvps) facts.push({ big: String(mvps), small: `MVP ${mvps === 1 ? "season" : "seasons"}` });
    if (t.kind !== "season") facts.push({ big: "Never played", small: "This team is assembled, not a real one" });
  }
  return (
    <dl className="flex flex-wrap gap-x-10 gap-y-4">
      {facts.map((f) => (
        <div key={f.small}>
          <dd className="display text-[1.9rem] leading-none md:text-[2.4rem]">{f.big}</dd>
          <dt className="label mt-1.5 max-w-[16rem] text-[0.68rem] leading-snug text-muted">{f.small}</dt>
        </div>
      ))}
    </dl>
  );
}

/**
 * Why the team stands where it does: its place among teams of its own kind, what kinds of team are above it, and
 * what its rating is made from. `order` is the ladder's pool teams, best first.
 */
export function RungNote({ order, id }: { order: LeagueTeam[]; id: string }) {
  const at = order.findIndex((x) => x.id === id);
  if (at < 0) return null;
  const t = order[at];
  const above = order.slice(0, at);
  const sameAbove = above.filter((x) => x.kind === t.kind).length;
  const sameTotal = order.filter((x) => x.kind === t.kind).length;
  const others = (Object.keys(KIND_PLURAL) as TeamKind[])
    .filter((k) => k !== t.kind)
    .map((k) => ({ k, n: above.filter((x) => x.kind === k).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  const list = others.map((x) => `${x.n} ${x.n === 1 ? KIND_PLURAL[x.k].replace(/s$/, "") : KIND_PLURAL[x.k]}`);
  const joined = list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}` : list[0];
  return (
    <p className="text-[0.92rem] leading-snug text-ink-2">
      {sameAbove === 0 ? "The highest" : `The ${ordinal(sameAbove + 1)} highest`} of the {sameTotal} {KIND_PLURAL[t.kind]} on the ladder.
      {above.length > 0 && others.length > 0 && <> Of the {above.length} teams above it, {sameAbove > 0 ? `${sameAbove} are of its own kind and the rest are` : above.length === 1 ? "one is" : "all are"} assembled from more than one team: {joined}.</>}
      {" "}
      <span className="text-muted">
        {t.kind === "season" ? "A real season's rating is set from its real net rating, so it is rated as the team it was." : "Its rating is the overall rating of its starters plus its bench."}
      </span>
    </p>
  );
}
