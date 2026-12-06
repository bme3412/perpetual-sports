"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { CHALLENGES, challengeById } from "@/lib/challenges";
import { generate } from "@/lib/optimizer";
import { RULE_SETS, compareRosters, edgeSize } from "@/lib/matchup";
import { resolve, useShelf, useUniverse } from "@/lib/store";
import type { Stint, Universe } from "@/lib/types";
import { ATTR_LABEL, seasonLabel } from "@/lib/types";
import { Loading, fmt, franchiseColor } from "@/components/ui";

type Source = { kind: "saved"; id: string } | { kind: "challenge"; id: string };

function useRoster(U: Universe | null, src: Source, shelf: ReturnType<typeof useShelf>["rosters"]) {
  return useMemo(() => {
    if (!U) return null;
    if (src.kind === "saved") {
      const r = shelf.find((x) => x.id === src.id);
      if (r) return { name: r.name, roster: resolve(U, r.stintIds) };
    }
    const c = challengeById(src.id) ?? CHALLENGES[0];
    return { name: c.title, roster: generate({ rules: c.rules, objective: c.objective, size: c.size }, U).roster };
  }, [U, src.kind, src.id, shelf]);  
}

export function Arena() {
  const { U } = useUniverse();
  const { rosters: shelf } = useShelf();
  const params = useSearchParams();
  const router = useRouter();
  const srcA: Source = params.get("a") && shelf.some((r) => r.id === params.get("a")) ? { kind: "saved", id: params.get("a")! } : { kind: "challenge", id: params.get("ac") ?? "franchise-bos" };
  const srcB: Source = params.get("b") && shelf.some((r) => r.id === params.get("b")) ? { kind: "saved", id: params.get("b")! } : { kind: "challenge", id: params.get("bc") ?? "franchise-lal" };
  const [rsId, setRsId] = useState("freedom");
  const A = useRoster(U, srcA, shelf);
  const B = useRoster(U, srcB, shelf);

  if (!U || !A || !B) return <Loading what="the arena" />;
  const rs = RULE_SETS.find((r) => r.id === rsId)!;
  const rep = compareRosters(A.roster, B.roster, rs);

  const setSide = (side: "a" | "b", value: string) => {
    const p = new URLSearchParams(params.toString());
    p.delete(side); p.delete(`${side}c`);
    if (value.startsWith("saved:")) p.set(side, value.slice(6)); else p.set(`${side}c`, value);
    router.replace(`/arena?${p.toString()}`, { scroll: false });
  };
  const picker = (side: "a" | "b", src: Source) => (
    <select value={src.kind === "saved" ? `saved:${src.id}` : src.id} onChange={(e) => setSide(side, e.target.value)} className="max-w-full border-b border-ink bg-transparent py-1 font-serif text-[1rem]">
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
      <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-end gap-10">
        <div>
          <h1 className="display text-[3rem] text-accent">{A.name}</h1>
          <div className="mt-2">{picker("a", srcA)}</div>
        </div>
        <div className="display pb-3 text-3xl italic text-muted">vs.</div>
        <div className="text-right">
          <h1 className="display text-[3rem] text-accent-2">{B.name}</h1>
          <div className="mt-2">{picker("b", srcB)}</div>
        </div>
      </div>

      <div className="mt-8 border-y border-ink py-4">
        <div className="flex items-center gap-8">
          <span className="label text-muted">Rule set</span>
          <div className="flex gap-6" role="radiogroup" aria-label="Historical rule set">
            {RULE_SETS.map((r) => (
              <button key={r.id} type="button" role="radio" aria-checked={r.id === rsId} onClick={() => setRsId(r.id)}
                className={`text-left ${r.id === rsId ? "" : "text-muted hover:text-ink"}`}>
                <div className={`display text-[1.15rem] ${r.id === rsId ? "underline decoration-accent decoration-2 underline-offset-4" : ""}`}>{r.label}</div>
                <div className="num text-[0.7rem]">{r.years}</div>
              </button>
            ))}
          </div>
        </div>
        <p className="mt-3 max-w-3xl text-[0.98rem] italic text-ink-2">{rs.summary}</p>
      </div>

      {/* dominant visual: the five head-to-head lanes */}
      <section className="mt-8">
        {rep.slots.map((m) => (
          <div key={m.slot} className="grid grid-cols-[1fr_16rem_1fr] items-center gap-6 border-b border-rule py-4">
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

      <section className="mt-10 grid grid-cols-12 gap-10 rule-heavy pt-6">
        <div className="col-span-5">
          <h2 className="display text-[1.7rem]">Starting-five profiles</h2>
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
        <div className="col-span-3">
          <h2 className="display text-[1.7rem]">Benches</h2>
          <table className="mt-4 w-full text-[0.95rem]">
            <tbody>
              <tr className="border-b border-rule"><td className="py-1.5">Avg overall (6th–10th)</td><td className="num text-right text-accent">{fmt.one(rep.bench.a)}</td><td className="num text-right text-accent-2">{fmt.one(rep.bench.b)}</td></tr>
              <tr className="border-b border-rule"><td className="py-1.5">Reserves rated ≥ 70</td><td className="num text-right text-accent">{rep.bench.depthA}</td><td className="num text-right text-accent-2">{rep.bench.depthB}</td></tr>
              <tr className="border-b border-rule"><td className="py-1.5">Starter height</td><td className="num text-right text-accent">{rep.heightA ? `${rep.heightA.toFixed(1)}″` : "—"}</td><td className="num text-right text-accent-2">{rep.heightB ? `${rep.heightB.toFixed(1)}″` : "—"}</td></tr>
            </tbody>
          </table>
        </div>
        <div className="col-span-4">
          <h2 className="display text-[1.7rem]">Tactical notes</h2>
          <ul className="mt-4 space-y-2.5 text-[1rem] leading-snug">
            {rep.notes.map((n, i) => (
              <li key={i} className={`border-l-2 pl-3 ${n.side === "a" ? "border-accent" : n.side === "b" ? "border-accent-2" : "border-muted"}`}>
                <span className="label mr-1 text-[0.65rem] text-muted">{n.side === "a" ? A.name : n.side === "b" ? B.name : "Both"}</span><br />{n.text}
              </li>
            ))}
          </ul>
          <p className="mt-6 border-t border-rule pt-3 text-[0.85rem] italic text-muted">
            This is a structural comparison of estimated attributes, not a simulation. No win probability is shown because none has been validated. Simulation hooks are reserved for a later engine.
          </p>
        </div>
      </section>
      <div className="mt-8 flex gap-4">
        <Link className="label border border-ink px-3 py-2 text-[0.75rem] hover:bg-wood" href={srcA.kind === "saved" ? `/lab?r=${srcA.id}&c=${shelf.find((r) => r.id === srcA.id)?.challengeId ?? ""}` : `/lab?c=${srcA.id}`}>Edit {A.name} in the Lab</Link>
        <Link className="label border border-ink px-3 py-2 text-[0.75rem] hover:bg-wood" href={srcB.kind === "saved" ? `/lab?r=${srcB.id}&c=${shelf.find((r) => r.id === srcB.id)?.challengeId ?? ""}` : `/lab?c=${srcB.id}`}>Edit {B.name} in the Lab</Link>
      </div>
    </div>
  );
}

function PlayerSide({ s, U, align }: { s: Stint | null; U: Universe; align: "left" | "right" }) {
  if (!s) return <div className="italic text-muted">Open</div>;
  return (
    <Link href={`/time-machine?p=${s.pid}`} className={`group block ${align === "right" ? "text-right" : ""}`}>
      <div className="num text-[0.75rem]" style={{ color: franchiseColor(U, s.fr) }}>{seasonLabel(s.season)} · {s.teamName}</div>
      <div className="display text-[1.9rem] group-hover:underline">{s.player.name}</div>
      <div className="num text-[0.8rem] text-ink-2">{fmt.one(s.ppg)} pts · {fmt.one(s.rpg)} reb · {fmt.one(s.apg)} ast · OVR {s.A.ovr}</div>
    </Link>
  );
}
