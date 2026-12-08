"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useUniverse } from "@/lib/store";
import type { AttrKey, Stint, Universe } from "@/lib/types";
import { ATTR_LABEL, seasonLabel } from "@/lib/types";
import { Accolades, Loading, Prov, fmt, franchiseColor } from "@/components/ui";

const KEYS: AttrKey[] = ["sco", "sho", "pla", "reb", "def", "rim", "imp"];

/** Recommended roster role, derived from the season's estimated attributes (subjective rule set). */
function role(s: Stint): string {
  const a = (k: AttrKey) => s.A[k] ?? 0;
  if (a("ovr") >= 90) return "Franchise centerpiece — build the starting five around this season";
  if (a("pla") >= 82) return "Primary initiator — give this season the ball";
  if (a("rim") >= 82 || (a("def") >= 85 && (s.pos === "C" || s.pos === "PF"))) return "Defensive anchor — the back line of any lineup";
  if (a("sho") >= 80 && a("def") >= 70) return "Two-way wing — fits next to any star";
  if (a("sho") >= 80) return "Floor spacer — pairs with a ball-dominant creator";
  if (a("sco") >= 82) return "Go-to scorer — needs a playmaker beside";
  if (a("reb") >= 85) return "Glass specialist — finishes defensive possessions";
  if (a("ovr") >= 75) return "Quality starter";
  return "Rotation piece";
}

export function TimeMachine() {
  const { U } = useUniverse();
  const params = useSearchParams();
  const router = useRouter();
  const pid = params.get("p") ?? "jamesle01";
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string[] | null>(null);

  const results = useMemo(() => {
    if (!U || q.trim().length < 3) return [];
    const s = q.toLowerCase();
    return [...U.players.values()].filter((p) => p.name.toLowerCase().includes(s)).sort((a, b) => b.seasons - a.seasons).slice(0, 8);
  }, [U, q]);

  if (!U) return <Loading what="the time machine" />;
  const player = U.players.get(pid);
  const seasons = (U.stintsByPlayer.get(pid) ?? []).slice().sort((a, b) => a.season - b.season || a.stintIdx - b.stintIdx);
  if (!player || !seasons.length) return <div className="py-20 italic">No qualifying seasons for this player.</div>;

  // default comparison: best season with each franchise (max 4)
  const defaults = (() => {
    const best = new Map<string, Stint>();
    for (const s of seasons) if (!best.has(s.fr) || (s.A.ovr ?? 0) > (best.get(s.fr)!.A.ovr ?? 0)) best.set(s.fr, s);
    let out = [...best.values()];
    if (out.length < 3) out = [...seasons].sort((a, b) => (b.A.ovr ?? 0) - (a.A.ovr ?? 0)).slice(0, 4);
    return out.slice(0, 4).sort((a, b) => a.season - b.season).map((s) => s.id);
  })();
  const ids = (picked ?? defaults).filter((id) => U.stintById.get(id)?.pid === pid);
  const cols = ids.map((id) => U.stintById.get(id)!);
  const toggle = (id: string) => {
    const cur = ids;
    setPicked(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(-4).sort((a, b) => U.stintById.get(a)!.season - U.stintById.get(b)!.season));
  };

  return (
    <div className="pt-10">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="lg:col-span-8">
          <div className="kicker">Player Time Machine</div>
          <h1 className="display mt-2 text-[2.6rem] md:text-[4rem]">{player.name}</h1>
          <div className="label mt-3 text-muted">
            {player.first - 1}–{player.last} · {player.seasons} seasons · {player.franchises.length} franchise{player.franchises.length === 1 ? "" : "s"} · {player.rings} title{player.rings === 1 ? "" : "s"} · {player.mvps} MVP · {player.allStars}× All-Star{player.hof ? " · Hall of Fame" : ""}
          </div>
        </div>
        <div className="self-end lg:col-span-4">
          <label className="label text-muted" htmlFor="tm-search">Travel to another player</label>
          <input id="tm-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name…" className="mt-1 w-full border-b border-ink bg-transparent py-1.5 text-[1.05rem] placeholder:italic" />
          <ul>
            {results.map((p) => (
              <li key={p.id}>
                <button type="button" className="w-full border-b border-rule py-1 text-left hover:bg-wood/60" onClick={() => { setQ(""); setPicked(null); router.push(`/time-machine?p=${p.id}`); }}>
                  {p.name} <span className="num text-xs text-muted">{p.first - 1}–{p.last}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* dominant visual: the career timeline */}
      <Timeline U={U} seasons={seasons} selected={ids} onToggle={toggle} />

      <section className="rule-heavy mt-10 pt-6">
        <div className="flex items-baseline justify-between">
          <h2 className="display text-[2rem]">Versions compared</h2>
          <span className="label text-muted">Click seasons on the timeline · up to four</span>
        </div>
        <div className="overflow-x-auto">
        <table className="mt-5 w-full min-w-[40rem] border-collapse">
          <thead>
            <tr>
              <th className="w-[14rem]" />
              {cols.map((s) => (
                <th key={s.id} className="border-b-2 border-ink pb-3 text-left align-bottom font-normal">
                  <div className="num text-sm" style={{ color: franchiseColor(U, s.fr) }}>{seasonLabel(s.season)}</div>
                  <div className="display text-[1.5rem]">{s.teamName}</div>
                  <div className="label text-muted">Age {fmt.int(s.age)} · {s.pos ?? "—"}{s.traded ? " · split season" : ""}</div>
                  <div className="mt-1"><Accolades s={s} /></div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-[0.98rem]">
            <Group label="Production" prov="observed" />
            {([["Points", "ppg"], ["Rebounds", "rpg"], ["Assists", "apg"], ["Minutes", "mpg"], ["Games", "g"]] as const).map(([l, k]) => (
              <Row key={k} label={l} cells={cols.map((s) => (k === "g" ? fmt.int(s[k]) : fmt.one(s[k])))} best={best(cols.map((s) => s[k]))} />
            ))}
            <Group label="Efficiency" prov="observed" />
            <Row label="True shooting" cells={cols.map((s) => fmt.pct(s.tsp))} best={best(cols.map((s) => s.tsp))} />
            <Row label="3P% (attempts / g)" cells={cols.map((s) => `${fmt.pct(s.fg3p)} (${fmt.one(s.fg3a)})`)} />
            <Row label="PER" cells={cols.map((s) => fmt.one(s.per))} best={best(cols.map((s) => s.per))} />
            <Row label="Box plus/minus" cells={cols.map((s) => fmt.signed(s.bpm))} best={best(cols.map((s) => s.bpm))} />
            <Row label="Win shares / 48" cells={cols.map((s) => fmt.pct(s.ws48))} best={best(cols.map((s) => s.ws48))} />
            <Group label="Era adjustment" prov="calculated" />
            <Row label="TS% vs league" cells={cols.map((s) => (s.rts == null ? "—" : `${s.rts > 0 ? "+" : ""}${(s.rts * 100).toFixed(1)} pts`))} best={best(cols.map((s) => s.rts))} />
            <Row label="League pace · 3PA rate" cells={cols.map((s) => { const l = U.league.get(s.season); return `${fmt.one(l?.pace ?? null)} · ${l?.x3par != null ? Math.round(l.x3par * 100) + "%" : "—"}`; })} />
            <Group label="Rate (per 36 minutes)" prov="calculated" />
            <Row label="Points per 36, raw" cells={cols.map((s) => fmt.one(s.pts36))} />
            <Row label="Points per 36, team-pace adjusted" cells={cols.map((s) => fmt.one(s.pts36pa))} best={best(cols.map((s) => s.pts36pa))} />
            <Group label="Career context" prov="calculated" />
            <Row label="Season rank in career (overall)" cells={cols.map((s) => careerRank(seasons, s))} />
            <Row label="Season of career" cells={cols.map((s) => (s.exp != null ? `Year ${fmt.int(s.exp)} of ${player.seasons}` : "—"))} />
            <Group label="Attributes (0–99, era-relative)" prov="estimated" />
            {KEYS.map((k) => (
              <tr key={k} className="border-b border-rule">
                <td className="py-1.5">{ATTR_LABEL[k]}</td>
                {cols.map((s) => {
                  const v = s.A[k];
                  const low = (s.C[k] ?? 1) < 0.6;
                  return (
                    <td key={s.id} className="py-1.5 pr-6">
                      <div className="flex items-center gap-3">
                        <div className="relative h-2 flex-1 bg-[#e6dfcf]">{v != null && <div className={`absolute inset-y-0 left-0 ${low ? "hatch text-ink" : "bg-ink"}`} style={{ width: `${v}%` }} />}</div>
                        <span className={`num w-7 text-right text-sm ${low ? "italic text-muted" : ""}`}>{v ?? "n/a"}</span>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
            <Group label="Profile" prov="estimated" />
            <Row label="Playing style" cells={cols.map((s) => s.tags.join(", ") || "—")} italic />
            <Row label="Recommended role" cells={cols.map(role)} italic />
          </tbody>
        </table>
        </div>
      </section>
    </div>
  );
}

const best = (vals: (number | null)[]) => {
  const v = vals.filter((x): x is number => x != null);
  if (v.length < 2) return -1;
  return vals.indexOf(Math.max(...v));
};

function Group({ label, prov }: { label: string; prov: "observed" | "calculated" | "estimated" }) {
  return (
    <tr>
      <td colSpan={9} className="pt-6 pb-1">
        <span className="kicker mr-2">{label}</span> <Prov kind={prov} />
      </td>
    </tr>
  );
}

function Row({ label, cells, best = -1, italic }: { label: string; cells: string[]; best?: number; italic?: boolean }) {
  return (
    <tr className="border-b border-rule align-top">
      <td className="py-1.5 text-ink-2">{label}</td>
      {cells.map((c, i) => (
        <td key={i} className={`py-1.5 pr-6 ${italic ? "italic leading-snug" : "num"} ${i === best ? "font-semibold underline decoration-accent decoration-2 underline-offset-4" : ""}`}>{c}</td>
      ))}
    </tr>
  );
}

function careerRank(seasons: Stint[], s: Stint) {
  const rated = seasons.filter((x) => x.A.ovr != null).sort((a, b) => (b.A.ovr ?? 0) - (a.A.ovr ?? 0) || (a.id < b.id ? -1 : 1));
  const i = rated.findIndex((x) => x.id === s.id);
  return i < 0 ? "—" : `#${i + 1} of ${rated.length}`;
}

function Timeline({ U, seasons, selected, onToggle }: { U: Universe; seasons: Stint[]; selected: string[]; onToggle: (id: string) => void }) {
  const first = seasons[0].season, last = seasons[seasons.length - 1].season;
  const span = Math.max(1, last - first);
  const W = 1376, H = 230, padX = 30, top = 20, base = 180;
  const x = (s: number) => padX + ((s - first) / span) * (W - padX * 2);
  const y = (v: number) => base - ((Math.max(40, Math.min(99, v)) - 40) / 59) * (base - top);
  const pts = seasons.filter((s) => s.A.ovr != null);
  return (
    <div className="mt-8">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="group" aria-label="Overall rating by season; each point is a season you can add to the comparison">
        {[60, 80, 99].map((v) => (
          <g key={v}>
            <line x1={padX} x2={W - padX} y1={y(v)} y2={y(v)} stroke="var(--rule)" strokeDasharray={v === 99 ? "" : "2 4"} />
            <text x={0} y={y(v) + 4} className="num" fontSize="11" fill="var(--muted)">{v}</text>
          </g>
        ))}
        <polyline fill="none" stroke="var(--ink)" strokeWidth="1.5" points={pts.map((s) => `${x(s.season + s.stintIdx * 0.3)},${y(s.A.ovr!)}`).join(" ")} />
        {pts.map((s) => {
          const on = selected.includes(s.id);
          const cx = x(s.season + s.stintIdx * 0.3), cy = y(s.A.ovr!);
          return (
            <g
              key={s.id}
              onClick={() => onToggle(s.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onToggle(s.id);
                }
              }}
              tabIndex={0}
              role="button"
              aria-pressed={on}
              aria-label={`${seasonLabel(s.season)} ${s.teamName}, overall ${s.A.ovr}`}
              className="cursor-pointer focus:outline-none [&:focus-visible>circle:last-of-type]:stroke-[4]"
            >
              <circle cx={cx} cy={cy} r={14} fill="transparent" />
              <circle cx={cx} cy={cy} r={on ? 7 : 4.5} fill={on ? franchiseColor(U, s.fr) : "var(--paper)"} stroke={franchiseColor(U, s.fr)} strokeWidth="2" />
              {on && <text x={cx} y={cy - 13} textAnchor="middle" className="num" fontSize="12" fill="var(--ink)">{s.A.ovr}</text>}
              <title>{`${seasonLabel(s.season)} ${s.team} — overall ${s.A.ovr}`}</title>
            </g>
          );
        })}
        {seasons.map((s, i) => (i === 0 || s.season % 2 === 0) && s.stintIdx === 0 ? (
          <text key={s.id} x={x(s.season)} y={base + 22} textAnchor="middle" className="num" fontSize="11" fill="var(--muted)">{`'${String(s.season).slice(2)}`}</text>
        ) : null)}
        {/* franchise bands */}
        {seasons.map((s) => (
          <rect key={`b${s.id}`} x={x(s.season) - (W - 2 * padX) / span / 2} y={base + 32} width={(W - 2 * padX) / span} height={6} fill={franchiseColor(U, s.fr)} opacity={0.85} />
        ))}
      </svg>
      <div className="label flex justify-between text-muted"><span>Overall rating by season (estimated, era-relative)</span><span>Band = franchise</span></div>
    </div>
  );
}
