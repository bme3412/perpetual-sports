"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { CHALLENGES, challengeById } from "@/lib/challenges";
import { generate } from "@/lib/optimizer";
import { RULE_SETS, compareRosters, edgeSize } from "@/lib/matchup";
import { decodeRoster } from "@/lib/share";
import { useShelf, useUniverse } from "@/lib/store";
import { resolveSlots } from "@/lib/resolveSlots";
import type { Stint, Universe } from "@/lib/types";
import { ATTR_LABEL, seasonLabel } from "@/lib/types";
import { Loading, Prov, fmt, franchiseColor } from "@/components/ui";
import { SimLabel } from "@/components/league";
import { hashSeed, simulateGame, type GameResult } from "@/lib/sim";
import type { RuleSetEra } from "@/lib/matchup";

type Source = { kind: "saved"; id: string } | { kind: "challenge"; id: string } | { kind: "shared"; id: string };

function useRoster(U: Universe | null, src: Source, shelf: ReturnType<typeof useShelf>["rosters"]) {
  return useMemo(() => {
    if (!U) return null;
    if (src.kind === "saved") {
      const r = shelf.find((x) => x.id === src.id);
      if (r) return { name: r.name, ...resolveSlots(U, { rules: r.rules, objective: r.objective, size: r.size, ids: r.stintIds, excluded: [] }) };
    }
    if (src.kind === "shared") {
      const r = decodeRoster(src.id);
      if (r) {
        const c = r.c ? challengeById(r.c) : undefined;
        const rules = r.r ?? c?.rules ?? { candidate: [], roster: [{ kind: "uniquePlayer" as const }], prefer: [] };
        return { name: r.name ?? `${c?.title ?? "Custom roster"} (from the Lab)`, ...resolveSlots(U, { rules, objective: r.o, size: r.n, ids: r.ids, excluded: r.x ?? [] }) };
      }
    }
    const c = challengeById(src.id) ?? CHALLENGES[0];
    return { name: c.title, roster: generate({ rules: c.rules, objective: c.objective, size: c.size }, U).roster, missing: [] as string[] };
  }, [U, src.kind, src.id, shelf]);
}

function sourceFor(params: URLSearchParams, side: "a" | "b", shelfIds: string[], fallback: string): Source {
  const saved = params.get(side);
  if (saved && shelfIds.includes(saved)) return { kind: "saved", id: saved };
  const shared = params.get(`${side}s`);
  if (shared && decodeRoster(shared)) return { kind: "shared", id: shared };
  return { kind: "challenge", id: params.get(`${side}c`) ?? fallback };
}

export function Arena() {
  const { U } = useUniverse();
  const { rosters: shelf } = useShelf();
  const params = useSearchParams();
  const router = useRouter();
  const shelfIds = shelf.map((r) => r.id);
  const srcA = sourceFor(params, "a", shelfIds, "franchise-bos");
  const srcB = sourceFor(params, "b", shelfIds, "franchise-lal");
  const [rsId, setRsId] = useState("freedom");
  const A = useRoster(U, srcA, shelf);
  const B = useRoster(U, srcB, shelf);

  if (!U || !A || !B) return <Loading what="the arena" />;
  const rs = RULE_SETS.find((r) => r.id === rsId)!;
  const rep = compareRosters(A.roster, B.roster, rs);

  const setSide = (side: "a" | "b", value: string) => {
    const p = new URLSearchParams(params.toString());
    p.delete(side); p.delete(`${side}c`); p.delete(`${side}s`);
    if (value.startsWith("saved:")) p.set(side, value.slice(6)); else p.set(`${side}c`, value);
    router.replace(`/arena?${p.toString()}`, { scroll: false });
  };
  const picker = (side: "a" | "b", src: Source) => (
    <select aria-label={`Roster ${side.toUpperCase()}`} value={src.kind === "saved" ? `saved:${src.id}` : src.kind === "shared" ? "shared" : src.id} onChange={(e) => setSide(side, e.target.value)} className="max-w-full border-b border-ink bg-transparent py-1 font-serif text-[1rem]">
      {src.kind === "shared" && <option value="shared" disabled>Roster from the Lab</option>}
      {shelf.length > 0 && (
        <optgroup label="Your saved rosters">
          {shelf.map((r) => <option key={r.id} value={`saved:${r.id}`}>{r.name}</option>)}
        </optgroup>
      )}
      <optgroup label="Challenge rosters">
        {CHALLENGES.filter((c) => c.status === "ready").map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
      </optgroup>
    </select>
  );

  return (
    <div className="pt-10">
      <div className="kicker text-center">Matchup Arena</div>
      <h1 className="sr-only">{A.name} versus {B.name}</h1>
      <div className="mt-3 grid grid-cols-1 items-end gap-4 md:grid-cols-[1fr_auto_1fr] md:gap-10">
        <div>
          <div className="display text-[2.2rem] text-accent md:text-[3rem]" aria-hidden="true">{A.name}</div>
          <div className="mt-2">{picker("a", srcA)}</div>
        </div>
        <div className="display pb-3 text-3xl italic text-muted">vs.</div>
        <div className="md:text-right">
          <div className="display text-[2.2rem] text-accent-2 md:text-[3rem]" aria-hidden="true">{B.name}</div>
          <div className="mt-2">{picker("b", srcB)}</div>
        </div>
      </div>

      {[A, B].filter((x) => x.missing.length > 0).map((x) => (
        <div key={x.name} className="mt-6 border-l-2 border-bad pl-4 text-[0.95rem]" role="alert">
          {x.name}: {x.missing.length} player-season{x.missing.length === 1 ? " no longer exists" : "s no longer exist"} in the current data
          ({x.missing.join(", ")}). Each slot was refilled with the generator&apos;s pick, so no one else moved.
        </div>
      ))}

      <div className="mt-8 border-y border-ink py-4">
        <div className="flex flex-wrap items-center gap-4 md:gap-8">
          <span className="label text-muted">Rule set</span>
          <div
            className="flex flex-wrap gap-6"
            role="radiogroup"
            aria-label="Historical rule set"
            onKeyDown={(e) => {
              if (!["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(e.key)) return;
              e.preventDefault();
              const i = RULE_SETS.findIndex((r) => r.id === rsId);
              const next = RULE_SETS[(i + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : RULE_SETS.length - 1)) % RULE_SETS.length];
              setRsId(next.id);
              (e.currentTarget.querySelector(`[data-rs="${next.id}"]`) as HTMLElement | null)?.focus();
            }}
          >
            {RULE_SETS.map((r) => (
              <button key={r.id} data-rs={r.id} type="button" role="radio" aria-checked={r.id === rsId} tabIndex={r.id === rsId ? 0 : -1} onClick={() => setRsId(r.id)}
                className={`text-left ${r.id === rsId ? "" : "text-muted hover:text-ink"}`}>
                <div className={`display text-[1.15rem] ${r.id === rsId ? "underline decoration-accent decoration-2 underline-offset-4" : ""}`}>{r.label}</div>
                <div className="num text-[0.7rem]">{r.years}</div>
              </button>
            ))}
          </div>
        </div>
        <p className="mt-3 max-w-3xl text-[0.98rem] italic text-ink-2">{rs.summary}</p>
        <SimPanel key={`${A.name}|${B.name}|${rs.id}`} A={A} B={B} rs={rs} U={U} />
      </div>

      {/* dominant visual: the five head-to-head lanes */}
      <section className="mt-8">
        {rep.slots.map((m) => (
          <div key={m.slot} className="grid grid-cols-[1fr_9rem_1fr] items-center gap-3 border-b border-rule py-4 md:grid-cols-[1fr_16rem_1fr] md:gap-6">
            <PlayerSide s={m.a} U={U} align="right" />
            <div>
              <div className="label text-center text-muted">{m.slot}</div>
              <div className="mt-1 space-y-[3px]">
                {m.rows.map((r) => (
                  <div key={r.key} className="grid grid-cols-[1fr_4.5rem_1fr] items-center gap-1.5">
                    <div className="flex justify-end"><div className="h-[7px] bg-accent" style={{ width: `${Math.max(0, r.a - 40) * 1.6}%`, opacity: r.a >= r.b ? 1 : 0.35 }} /></div>
                    <div className="label text-center text-[0.58rem] text-muted">{ATTR_LABEL[r.key].split(" ")[0]}</div>
                    <div><div className="h-[7px] bg-accent-2" style={{ width: `${Math.max(0, r.b - 40) * 1.6}%`, opacity: r.b >= r.a ? 1 : 0.35 }} /></div>
                  </div>
                ))}
              </div>
              <div className={`label mt-2 text-center text-[0.65rem] ${m.edge > 0 ? "text-accent" : m.edge < 0 ? "text-accent-2" : "text-muted"}`}>
                {edgeSize(m.edge) === "even" ? "Even" : `${edgeSize(m.edge)} edge ${m.edge > 0 ? "◀" : "▶"}`}
              </div>
            </div>
            <PlayerSide s={m.b} U={U} align="left" />
            <div className="col-span-3 -mt-1 text-center text-[0.85rem] italic text-muted">{m.note}</div>
          </div>
        ))}
      </section>

      <section className="mt-10 grid grid-cols-1 gap-10 rule-heavy pt-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <h2 className="display text-[1.7rem]">Starting-five profiles <Prov kind="estimated" /></h2>
          <div className="label mt-1 text-muted">Bar weight shows how much the rule set values each skill</div>
          <div className="mt-4 space-y-2">
            {rep.profile.map((p) => (
              <div key={p.key} className="grid grid-cols-[1fr_7rem_1fr] items-center gap-3">
                <div className="flex items-center justify-end gap-2"><span className="num text-sm">{Math.round(p.a)}</span><div className="bg-accent" style={{ width: `${Math.max(0, p.a - 40) * 1.5}%`, height: 4 + p.weight * 6 }} /></div>
                <div className="text-center text-[0.92rem]">{ATTR_LABEL[p.key]}<span className="num ml-1 text-[0.7rem] text-muted">×{p.weight.toFixed(2)}</span></div>
                <div className="flex items-center gap-2"><div className="bg-accent-2" style={{ width: `${Math.max(0, p.b - 40) * 1.5}%`, height: 4 + p.weight * 6 }} /><span className="num text-sm">{Math.round(p.b)}</span></div>
              </div>
            ))}
          </div>
        </div>
        <div className="lg:col-span-3">
          <h2 className="display text-[1.7rem]">Benches <Prov kind="estimated" /></h2>
          <table className="mt-4 w-full text-[0.95rem]">
            <tbody>
              <tr className="border-b border-rule"><td className="py-1.5">Avg overall, next five</td><td className="num text-right text-accent">{rep.bench.a == null ? "no bench" : fmt.one(rep.bench.a)}</td><td className="num text-right text-accent-2">{rep.bench.b == null ? "no bench" : fmt.one(rep.bench.b)}</td></tr>
              <tr className="border-b border-rule"><td className="py-1.5">Reserves rated ≥ 70</td><td className="num text-right text-accent">{rep.bench.depthA}</td><td className="num text-right text-accent-2">{rep.bench.depthB}</td></tr>
              <tr className="border-b border-rule"><td className="py-1.5">Starter height <Prov kind="observed" /></td><td className="num text-right text-accent">{rep.heightA ? `${rep.heightA.toFixed(1)}″` : "—"}</td><td className="num text-right text-accent-2">{rep.heightB ? `${rep.heightB.toFixed(1)}″` : "—"}</td></tr>
            </tbody>
          </table>
          {rep.benchPairs.length > 0 && (
            <table className="mt-5 w-full text-[0.85rem]">
              <caption className="label mb-1 text-left text-muted">Reserve by reserve · overall</caption>
              <tbody>
                {rep.benchPairs.map((p) => (
                  <tr key={p.rank} className="border-b border-rule">
                    <td className="num py-1 pr-2 text-muted">{p.rank}</td>
                    <td className="py-1 text-accent">{p.a ? `${p.a.player.name.split(" ").slice(-1)[0]} ${p.a.A.ovr ?? "—"}` : "—"}</td>
                    <td className="py-1 text-right text-accent-2">{p.b ? `${p.b.A.ovr ?? "—"} ${p.b.player.name.split(" ").slice(-1)[0]}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="lg:col-span-4">
          <h2 className="display text-[1.7rem]">Tactical notes</h2>
          <ul className="mt-4 space-y-2.5 text-[1rem] leading-snug">
            {rep.notes.map((n, i) => (
              <li key={i} className={`border-l-2 pl-3 ${n.side === "a" ? "border-accent" : n.side === "b" ? "border-accent-2" : "border-muted"}`}>
                <span className="label mr-1 text-[0.65rem] text-muted">{n.side === "a" ? A.name : n.side === "b" ? B.name : "Both"}</span><br />{n.text}
              </li>
            ))}
          </ul>
          <p className="mt-6 border-t border-rule pt-3 text-[0.85rem] italic text-muted">
            The profiles, benches and notes are a structural comparison of estimated attributes. The simulated series above is an exhibition model: it is tuned to look like basketball, not validated against real results, so no win probability is shown.
          </p>
        </div>
      </section>
      <div className="mt-8 flex flex-wrap gap-4">
        <Link className="label border border-ink px-3 py-2 text-[0.75rem] hover:bg-wood" href={labHref(srcA, shelf)}>Edit {A.name} in the Lab</Link>
        <Link className="label border border-ink px-3 py-2 text-[0.75rem] hover:bg-wood" href={labHref(srcB, shelf)}>Edit {B.name} in the Lab</Link>
      </div>
    </div>
  );
}

function labHref(src: Source, shelf: ReturnType<typeof useShelf>["rosters"]) {
  if (src.kind === "saved") return `/lab?r=${src.id}&c=${shelf.find((r) => r.id === src.id)?.challengeId ?? ""}`;
  if (src.kind === "shared") return `/lab?c=${decodeRoster(src.id)?.c ?? ""}&s=${src.id}`;
  return `/lab?c=${src.id}`;
}

function PlayerSide({ s, U, align }: { s: Stint | null; U: Universe; align: "left" | "right" }) {
  if (!s) return <div className="italic text-muted">Open</div>;
  return (
    <Link href={`/time-machine?p=${s.pid}`} className={`group block ${align === "right" ? "text-right" : ""}`}>
      <div className="num text-[0.75rem]" style={{ color: franchiseColor(U, s.fr) }}>{seasonLabel(s.season)} · {s.teamName}</div>
      <div className="display text-[1.3rem] group-hover:underline md:text-[1.9rem]">{s.player.name}</div>
      <div className="num text-[0.8rem] text-ink-2">{fmt.one(s.ppg)} pts · {fmt.one(s.rpg)} reb · {fmt.one(s.apg)} ast · OVR {s.A.ovr}</div>
    </Link>
  );
}

const HOME_PATTERN = [true, true, false, false, true, false, true]; // 2-2-1-1-1: A hosts games 1, 2, 5, 7

/** Simulate a best-of-seven under the chosen rule set. Each run is reproducible (seeded by rosters, rule set and run number). */
function SimPanel({ A, B, rs, U }: { A: { name: string; roster: Stint[] }; B: { name: string; roster: Stint[] }; rs: RuleSetEra; U: Universe }) {
  const [run, setRun] = useState(0);
  const games = useMemo(() => {
    if (!run || A.roster.length < 5 || B.roster.length < 5) return [];
    const ids = `${A.roster.map((s) => s.id).join()}|${B.roster.map((s) => s.id).join()}`;
    const out: { aHome: boolean; res: GameResult; aScore: number; bScore: number }[] = [];
    let wa = 0, wb = 0;
    for (let i = 0; i < 7 && wa < 4 && wb < 4; i++) {
      const aHome = HOME_PATTERN[i];
      const res = simulateGame(aHome ? A.roster : B.roster, aHome ? B.roster : A.roster, rs, hashSeed("arena", ids, rs.id, run, i));
      const aScore = aHome ? res.scoreA : res.scoreB;
      const bScore = aHome ? res.scoreB : res.scoreA;
      if (aScore > bScore) wa++; else wb++;
      out.push({ aHome, res, aScore, bScore });
    }
    return out;
  }, [run, A.roster, B.roster, rs]);
  const wa = games.filter((g) => g.aScore > g.bScore).length;
  const wb = games.length - wa;
  const top = (g: GameResult) => {
    const b = [...g.boxA, ...g.boxB].sort((x, y) => y.pts - x.pts)[0];
    const s = U.stintById.get(b.id)!;
    return `${s.player.name.split(" ").slice(-1)[0]} ${b.pts}`;
  };
  return (
    <div className="mt-4 border-t border-rule pt-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" onClick={() => setRun((n) => n + 1)} className="label bg-ink px-3 py-1.5 text-[0.72rem] text-paper hover:bg-accent">
          {run ? "Play the series again" : "Simulate a best-of-seven"}
        </button>
        <SimLabel />
        {run > 0 && <span className="label text-[0.62rem] text-muted">run #{run} · same run, same result</span>}
      </div>
      {games.length > 0 && (
        <div className="mt-3">
          <div className="display text-[1.4rem]">
            {wa > wb ? A.name : B.name} win {Math.max(wa, wb)}–{Math.min(wa, wb)}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {games.map((g, i) => (
              <div key={i} className="border border-[#cbbfa6] bg-sheet px-2.5 py-1.5 text-[0.85rem]">
                <div className="label text-[0.55rem] text-muted">Game {i + 1} · {g.aHome ? "A" : "B"} home{g.res.overtimes ? " · OT" : ""}</div>
                <div className="num">
                  <span className={g.aScore > g.bScore ? "font-semibold text-accent" : "text-muted"}>{g.aScore}</span>
                  {" – "}
                  <span className={g.bScore > g.aScore ? "font-semibold text-accent-2" : "text-muted"}>{g.bScore}</span>
                </div>
                <div className="text-[0.75rem] italic text-muted">{top(g.res)}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

