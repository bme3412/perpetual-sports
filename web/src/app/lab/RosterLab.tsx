"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CHALLENGES, challengeById } from "@/lib/challenges";
import {
  OBJECTIVES, type ObjectiveId, evaluate, explain, generate, rosterValue, scoreStint, type GenerateInput,
} from "@/lib/optimizer";
import { type CandidateRule, type RosterRule, type RuleSet, describe, describeRoster, eligible, rosterCompliance } from "@/lib/rules";
import { resolve, useShelf, useUniverse } from "@/lib/store";
import type { AttrKey, Stint, Universe } from "@/lib/types";
import { ATTR_LABEL, POSITIONS, seasonLabel } from "@/lib/types";
import { CourtSvg, SLOT_XY } from "@/components/Court";
import { Accolades, AttrBars, Loading, Prov, RuleChip, SeasonCard, SeasonHead, StatLine, fmt } from "@/components/ui";
import { ConstraintEditor } from "./ConstraintEditor";

const SIZES = [5, 8, 12, 15] as const;
const PROFILE: AttrKey[] = ["sco", "sho", "pla", "reb", "def", "rim"];

interface LabState {
  rules: RuleSet;
  objective: ObjectiveId;
  size: number;
  roster: Stint[];
  excluded: string[]; // player ids excluded to produce alternative rosters
}

export function RosterLab() {
  const { U } = useUniverse();
  const params = useSearchParams();
  const router = useRouter();
  const challengeId = params.get("c") ?? "franchise-bos";
  const challenge = challengeById(challengeId) ?? CHALLENGES[0];
  const savedId = params.get("r");
  const { rosters: shelf, save } = useShelf();

  const [st, setSt] = useState<LabState | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<Stint | null>(null);
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState("");
  const [savedFlash, setSavedFlash] = useState(false);

  const run = useCallback(
    (U: Universe, rules: RuleSet, objective: ObjectiveId, size: number, excluded: string[] = []) => {
      const res = generate({ rules, objective, size, exclude: new Set(excluded) }, U);
      setSt({ rules, objective, size, roster: res.roster, excluded });
      setSelected(res.roster[0]?.id ?? null);
      setPreview(null);
    },
    [],
  );

  // initial load: a saved roster (?r=) or a fresh challenge generation.
  // State is seeded from the URL + async universe, so it must run in an effect.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!U) return;
    const saved = savedId ? shelf.find((r) => r.id === savedId) : null;
    if (saved) {
      const roster = resolve(U, saved.stintIds);
      setSt({ rules: saved.rules, objective: saved.objective, size: saved.size, roster, excluded: [] });
      setSelected(roster[0]?.id ?? null);
    } else {
      run(U, challenge.rules, challenge.objective, challenge.size);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [U, challengeId, savedId]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const input: GenerateInput | null = st ? { rules: st.rules, objective: st.objective, size: st.size } : null;

  // scores + candidates for the current rules (stage 1-2), shared by explanation and substitution
  const scored = useMemo(() => {
    if (!U || !st) return null;
    const obj = OBJECTIVES[st.objective];
    const candidates = U.stints.filter((s) => eligible(s, st.rules.candidate, U));
    const scores = new Map(candidates.map((s) => [s.id, scoreStint(s, obj, st.rules, U)]));
    return { candidates, scores };
  }, [U, st?.rules, st?.objective]); // eslint-disable-line react-hooks/exhaustive-deps

  const scoreFor = useCallback(
    (s: Stint) => scored?.scores.get(s.id) ?? (U && st ? scoreStint(s, OBJECTIVES[st.objective], st.rules, U) : 0),
    [scored, U, st],
  );

  const allScores = useMemo(() => {
    const m = new Map(scored?.scores ?? []);
    st?.roster.forEach((s) => !m.has(s.id) && m.set(s.id, scoreFor(s)));
    if (preview) m.set(preview.id, scoreFor(preview));
    return m;
  }, [scored, st?.roster, preview, scoreFor]);  

  if (!U || !st || !scored || !input) return <Loading what="the lab" />;

  const obj = OBJECTIVES[st.objective];
  const roster = st.roster;
  const sel = roster.find((s) => s.id === selected) ?? roster[0];
  const selIdx = roster.findIndex((s) => s.id === sel?.id);
  const profile = evaluate(roster, allScores, obj);
  const compliance = rosterCompliance(roster, st.rules, st.size, U);

  // a substitution preview replaces the selected slot
  const previewRoster = preview && selIdx >= 0 ? roster.map((s, i) => (i === selIdx ? preview : s)) : null;
  const previewProfile = previewRoster ? evaluate(previewRoster, allScores, obj) : null;
  const previewCompliance = previewRoster ? rosterCompliance(previewRoster, st.rules, st.size, U) : null;

  const setRoster = (next: Stint[]) => setSt({ ...st, roster: next });
  const substitute = (c: Stint) => {
    if (selIdx < 0) return;
    setRoster(roster.map((s, i) => (i === selIdx ? c : s)));
    setSelected(c.id);
    setPreview(null);
  };
  const moveTo = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    const next = [...roster];
    [next[fromIdx], next[toIdx]] = [next[toIdx], next[fromIdx]];
    setRoster(next);
  };
  const onDrop = (toIdx: number) => (e: React.DragEvent) => {
    e.preventDefault();
    const data = e.dataTransfer.getData("text/plain");
    if (data.startsWith("idx:")) moveTo(Number(data.slice(4)), toIdx);
    else {
      const s = U.stintById.get(data);
      if (s && !roster.some((r) => r.id === s.id)) {
        setRoster(roster.map((r, i) => (i === toIdx ? s : r)));
        setSelected(s.id);
      }
    }
  };
  const dragIdx = (i: number) => (e: React.DragEvent) => e.dataTransfer.setData("text/plain", `idx:${i}`);

  const updateRules = (rules: RuleSet) => run(U, rules, st.objective, st.size);
  const removeCandidate = (i: number) => updateRules({ ...st.rules, candidate: st.rules.candidate.filter((_, j) => j !== i) });
  const removeRoster = (i: number) => updateRules({ ...st.rules, roster: st.rules.roster.filter((_, j) => j !== i) });

  const alternativeRoster = () => {
    // exclude the highest-value player not already excluded → a different valid roster, reproducibly
    const top = [...roster].sort((a, b) => (allScores.get(b.id) ?? 0) - (allScores.get(a.id) ?? 0))[0];
    run(U, st.rules, st.objective, st.size, [...st.excluded, top.pid]);
  };

  const saveRoster = () => {
    const id = savedId ?? `${challenge.id}-${Date.now().toString(36)}`;
    save({
      id, name: `${challenge.title}${st.excluded.length ? ` (alt ${st.excluded.length})` : ""}`, challengeId: challenge.id,
      rules: st.rules, objective: st.objective, size: st.size, stintIds: roster.map((s) => s.id), savedAt: Date.now(),
    });
    if (!savedId) router.replace(`/lab?c=${challenge.id}&r=${id}`, { scroll: false });
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1600);
  };

  const ok = compliance.every((c) => c.ok);
  const value = rosterValue(roster, allScores, obj);
  const valueDelta = previewRoster ? rosterValue(previewRoster, allScores, obj) - value : null;

  return (
    <div className="pt-8">
      {/* ------------------------------------------------ header */}
      <section className="grid grid-cols-12 gap-8 pb-6">
        <div className="col-span-7">
          <div className="kicker">{challenge.category}</div>
          <h1 className="display mt-2 text-[3.4rem]">{challenge.title}</h1>
          <div className="mt-4 flex flex-wrap gap-2">
            {st.rules.candidate.map((r, i) => (
              <RuleChip key={`c${i}`} text={describe(r, U)} onRemove={() => removeCandidate(i)} />
            ))}
            {st.rules.roster.map((r, i) => (
              <RuleChip key={`r${i}`} text={describeRoster(r, U)} onRemove={r.kind === "uniquePlayer" ? undefined : () => removeRoster(i)} />
            ))}
            {st.rules.prefer.map((p, i) => (
              <RuleChip key={`p${i}`} text={`Prefer ${p.label}`} tone="soft" />
            ))}
            <button type="button" onClick={() => setEditing((v) => !v)} className="label border border-dashed border-ink px-2 py-0.5 text-[0.7rem] hover:bg-ink hover:text-paper">
              {editing ? "Close" : "+ Constraint"}
            </button>
          </div>
          {editing && (
            <ConstraintEditor
              U={U}
              onAddCandidate={(r: CandidateRule) => updateRules({ ...st.rules, candidate: [...st.rules.candidate, r] })}
              onAddRoster={(r: RosterRule) => updateRules({ ...st.rules, roster: [...st.rules.roster, r] })}
            />
          )}
          <div className="label mt-3 text-muted">
            {scored.candidates.length.toLocaleString()} eligible player-seasons · {new Set(scored.candidates.map((s) => s.pid)).size.toLocaleString()} players
            {st.excluded.length > 0 && (
              <> · alternative #{st.excluded.length}, without {st.excluded.map((id) => U.players.get(id)?.name).join(", ")}</>
            )}
          </div>
        </div>
        <div className="col-span-5 flex flex-col items-end justify-end gap-3">
          <div className="flex items-center gap-3">
            <label className="label text-muted" htmlFor="objective">Optimize</label>
            <select
              id="objective"
              value={st.objective}
              onChange={(e) => run(U, st.rules, e.target.value as ObjectiveId, st.size)}
              className="border-b border-ink bg-transparent py-1 font-serif text-[1.05rem]"
            >
              {Object.values(OBJECTIVES).map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </select>
            <div className="flex border border-ink" role="group" aria-label="Roster size">
              {SIZES.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => run(U, st.rules, st.objective, n)}
                  className={`num px-2.5 py-1 text-sm ${st.size === n ? "bg-ink text-paper" : "hover:bg-wood"}`}
                  aria-pressed={st.size === n}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => run(U, st.rules, st.objective, st.size)} className="label border border-ink px-3 py-2 text-[0.75rem] hover:bg-wood">
              Regenerate
            </button>
            <button type="button" onClick={alternativeRoster} className="label border border-ink px-3 py-2 text-[0.75rem] hover:bg-wood">
              Alternative roster
            </button>
            <button type="button" onClick={saveRoster} className="label bg-ink px-3 py-2 text-[0.75rem] text-paper hover:bg-accent">
              {savedFlash ? "Saved to shelf ✓" : "Save roster"}
            </button>
            <Link href={`/arena?a=${savedId ?? ""}&ac=${challenge.id}`} className="label border border-ink px-3 py-2 text-[0.75rem] hover:bg-wood">
              Compare →
            </Link>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------ court + detail */}
      <section className="grid grid-cols-12 gap-8 rule-heavy pt-6">
        <div className="col-span-7">
          <div className="relative aspect-[500/440] w-full overflow-hidden border border-[#b49a6a]">
            <CourtSvg />
            {POSITIONS.map((pos, i) => {
              const s = roster[i];
              const [x, y] = SLOT_XY[i];
              const isSel = s && s.id === sel?.id;
              const showPreview = preview && isSel;
              return (
                <div
                  key={pos}
                  className="absolute w-[24%] -translate-x-1/2 -translate-y-1/2"
                  style={{ left: `${x}%`, top: `${y}%` }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={onDrop(i)}
                >
                  <div className="label mb-1 text-center text-[0.65rem] text-[#6b5537]">{pos}</div>
                  {s ? (
                    <div className={showPreview ? "outline-2 outline-dashed outline-accent outline-offset-4" : ""}>
                      <SeasonCard
                        s={showPreview ? preview! : s}
                        U={U}
                        selected={isSel}
                        onClick={() => setSelected(s.id)}
                        draggable
                        onDragStart={dragIdx(i)}
                        slotLabel={s.pos && s.pos !== pos ? `${s.pos} → ${pos}` : pos}
                      />
                    </div>
                  ) : (
                    <div className="border border-dashed border-[#8d7650] py-6 text-center italic text-[#6b5537]">Open</div>
                  )}
                </div>
              );
            })}
          </div>

          {/* depth chart */}
          {roster.length > 5 && (
            <div className="mt-6">
              <div className="label mb-2 flex justify-between text-muted">
                <span>Reserves · drag onto the court to substitute</span>
                <span>Ordered by value to this roster</span>
              </div>
              <div className="grid grid-cols-5 gap-3">
                {roster.slice(5).map((s, j) => (
                  <div key={s.id} onDragOver={(e) => e.preventDefault()} onDrop={onDrop(j + 5)}>
                    <SeasonCard
                      s={preview && s.id === sel?.id ? preview : s}
                      U={U}
                      compact
                      selected={s.id === sel?.id}
                      onClick={() => setSelected(s.id)}
                      draggable
                      onDragStart={dragIdx(j + 5)}
                      slotLabel={`${j + 6}th · ${s.pos ?? "—"}`}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <aside className="col-span-5">
          {sel && (
            <DetailPanel
              U={U}
              s={sel}
              idx={selIdx}
              roster={roster}
              input={input}
              scored={scored}
              onPreview={setPreview}
              onSubstitute={substitute}
              query={query}
              setQuery={setQuery}
            />
          )}
        </aside>
      </section>

      {/* ------------------------------------------------ team profile + compliance */}
      <section className="mt-10 grid grid-cols-12 gap-8 rule-heavy pt-6">
        <div className="col-span-5">
          <div className="flex items-baseline justify-between">
            <h2 className="display text-[1.7rem]">Team profile</h2>
            <span className="label text-muted">starting five · <span className="text-accent-2">bench</span>{previewProfile && <> · <span className="text-accent">with substitution</span></>}</span>
          </div>
          <div className="mt-4 space-y-2.5">
            {PROFILE.map((k) => {
              const a = profile.starters[k];
              const b = profile.bench[k];
              const p = previewProfile?.starters[k];
              const d = p != null ? p - a : null;
              return (
                <div key={k} className="grid grid-cols-[7.5rem_1fr_4.5rem] items-center gap-3">
                  <span className="text-[0.95rem]">{ATTR_LABEL[k]}</span>
                  <div className="relative h-3 bg-[#e6dfcf]">
                    <div className="absolute inset-y-0 left-0 bg-ink" style={{ width: `${a}%` }} />
                    {roster.length > 5 && <div className="absolute -bottom-1 h-1 bg-accent-2" style={{ width: `${b}%` }} />}
                    {p != null && <div className="absolute -top-1 h-5 w-[2px] bg-accent" style={{ left: `${p}%` }} />}
                  </div>
                  <span className="num text-right text-sm">
                    {Math.round(a)}
                    {d != null && Math.abs(d) >= 0.5 && <span className={d > 0 ? "text-ok" : "text-bad"}> {fmt.signed(d, 0)}</span>}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="mt-5 grid grid-cols-2 gap-6 text-[0.95rem]">
            <div>
              <div className="label text-ok">Strengths</div>
              <ul className="mt-1 space-y-0.5">{(previewProfile ?? profile).strengths.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
            <div>
              <div className="label text-bad">Weaknesses</div>
              <ul className="mt-1 space-y-0.5">
                {(previewProfile ?? profile).weaknesses.length ? (previewProfile ?? profile).weaknesses.map((x) => <li key={x}>{x}</li>) : <li className="italic text-muted">None flagged</li>}
              </ul>
            </div>
          </div>
        </div>

        <div className="col-span-4">
          <h2 className="display text-[1.7rem]">Lineup fit</h2>
          <table className="mt-3 w-full text-[0.92rem]">
            <tbody>
              {profile.fit.map((f) => {
                const pf = previewProfile?.fit.find((x) => x.key === f.key);
                return (
                  <tr key={f.key} className="border-b border-rule align-top">
                    <td className="py-1.5 pr-2">
                      <div>{f.label}</div>
                      <div className="text-[0.8rem] italic text-muted">{(pf ?? f).note}</div>
                    </td>
                    <td className="num py-1.5 text-right">
                      <span className={f.delta < 0 ? "text-bad" : ""}>{fmt.signed(f.delta)}</span>
                      {pf && Math.abs(pf.delta - f.delta) > 0.05 && <div className="text-accent">→ {fmt.signed(pf.delta)}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="label mt-3 flex justify-between text-muted">
            <span>Roster value ({obj.label.toLowerCase()})</span>
            <span className="num text-ink">
              {value.toFixed(1)}
              {valueDelta != null && <span className={valueDelta >= 0 ? "text-ok" : "text-bad"}> {fmt.signed(valueDelta)}</span>}
            </span>
          </div>
        </div>

        <div className="col-span-3">
          <div className="flex items-baseline justify-between">
            <h2 className="display text-[1.7rem]">Constraints</h2>
            <span className={`label ${ok ? "text-ok" : "text-bad"}`}>{ok ? "Valid" : "Violated"}</span>
          </div>
          <ul className="mt-3 space-y-2 text-[0.92rem]">
            {compliance.map((c, i) => {
              const pc = previewCompliance?.[i];
              const changed = pc && pc.ok !== c.ok;
              return (
                <li key={c.label} className="flex gap-2">
                  <span className={`num ${c.ok ? "text-ok" : "text-bad"}`} aria-label={c.ok ? "passes" : "fails"}>{c.ok ? "✓" : "✗"}</span>
                  <span>
                    {c.label}
                    <span className="block text-[0.8rem] italic text-muted">{c.detail}</span>
                    {changed && <span className={`block text-[0.8rem] ${pc!.ok ? "text-ok" : "text-bad"}`}>Substitution would {pc!.ok ? "fix" : "break"} this: {pc!.detail}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ detail panel
function DetailPanel({
  U, s, idx, roster, input, scored, onPreview, onSubstitute, query, setQuery,
}: {
  U: Universe; s: Stint; idx: number; roster: Stint[]; input: GenerateInput;
  scored: { candidates: Stint[]; scores: Map<string, number> };
  onPreview: (s: Stint | null) => void; onSubstitute: (s: Stint) => void; query: string; setQuery: (q: string) => void;
}) {
  const ex = useMemo(() => {
    const all = explain(roster, scored, input, U, 4);
    return all[idx];
  }, [roster, scored, input, U, idx]);

  const otherSeasons = (U.stintsByPlayer.get(s.pid) ?? []).filter((x) => x.id !== s.id);
  const inRoster = new Set(roster.map((r) => r.pid));
  const search = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (search.length < 3) return [];
    return U.stints
      .filter((x) => x.player.name.toLowerCase().includes(search))
      .sort((a, b) => Number(eligible(b, input.rules.candidate, U)) - Number(eligible(a, input.rules.candidate, U)) || (b.A.ovr ?? 0) - (a.A.ovr ?? 0))
      .slice(0, 8);
  }, [search, U, input.rules.candidate]);

  const option = (c: Stint, note?: React.ReactNode) => {
    const isElig = eligible(c, input.rules.candidate, U);
    const dup = inRoster.has(c.pid) && c.pid !== s.pid;
    return (
      <li key={c.id}>
        <button
          type="button"
          onMouseEnter={() => onPreview(c)}
          onMouseLeave={() => onPreview(null)}
          onFocus={() => onPreview(c)}
          onBlur={() => onPreview(null)}
          onClick={() => onSubstitute(c)}
          className="grid w-full grid-cols-[1fr_auto] items-baseline gap-3 border-b border-rule py-1.5 text-left hover:bg-wood/60"
        >
          <span>
            <span className="num mr-2 text-xs text-muted">{seasonLabel(c.season)} {c.team}</span>
            <span className={isElig && !dup ? "" : "text-muted line-through decoration-1"}>{c.player.name}</span>
            {!isElig && <span className="ml-2 text-[0.75rem] italic text-bad">ineligible</span>}
            {dup && <span className="ml-2 text-[0.75rem] italic text-bad">already on roster</span>}
          </span>
          <span className="num text-sm">{note ?? c.A.ovr}</span>
        </button>
      </li>
    );
  };

  return (
    <div>
      <SeasonHead s={s} U={U} size="lg" />
      <div className="mt-3 flex items-center justify-between">
        <Accolades s={s} />
        <Link href={`/time-machine?p=${s.pid}`} className="label text-[0.7rem] text-accent hover:underline">All seasons →</Link>
      </div>

      <div className="mt-5 flex items-baseline justify-between">
        <span className="label text-muted">Season line</span>
        <Prov kind="observed" />
      </div>
      <StatLine s={s} />

      <div className="mt-5 flex items-baseline justify-between">
        <span className="label text-muted">Era-relative attributes · hatched = low confidence</span>
        <Prov kind="estimated" />
      </div>
      <div className="mt-2">
        <AttrBars s={s} />
      </div>
      {s.tags.length > 0 && (
        <div className="mt-3 text-[0.92rem]">
          <span className="label mr-2 text-muted">Style</span>
          <span className="italic">{s.tags.join(", ")}</span> <Prov kind="estimated" />
        </div>
      )}

      {ex && (
        <div className="mt-6 border-l-2 border-accent pl-4">
          <div className="label text-accent">Why this pick</div>
          <p className="mt-1 text-[1rem] leading-snug">{ex.reason}</p>
          <div className="label mt-1 text-muted">#{ex.rank} of {scored.candidates.length.toLocaleString()} eligible for this objective</div>
        </div>
      )}

      <div className="mt-6 grid grid-cols-2 gap-6">
        <div>
          <div className="label text-muted">Best alternatives</div>
          <ul className="mt-1 text-[0.92rem]">
            {ex?.alternatives.map((a) => option(a.stint, <span className={a.deltaValue >= 0 ? "text-ok" : "text-bad"}>{fmt.signed(a.deltaValue)}</span>))}
            {!ex?.alternatives.length && <li className="italic text-muted">No valid alternative</li>}
          </ul>
        </div>
        <div>
          <div className="label text-muted">Other seasons</div>
          <ul className="mt-1 max-h-48 overflow-auto text-[0.92rem]">{otherSeasons.slice(0, 20).map((c) => option(c))}</ul>
        </div>
      </div>

      <div className="mt-5">
        <label className="label text-muted" htmlFor="sub-search">Substitute any player-season</label>
        <input
          id="sub-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search a name — e.g. Pistol Pete"
          className="mt-1 w-full border-b border-ink bg-transparent py-1.5 text-[1rem] placeholder:italic placeholder:text-muted focus:outline-none"
        />
        <ul className="mt-1 text-[0.92rem]">{results.map((c) => option(c))}</ul>
        <p className="mt-2 text-[0.8rem] italic text-muted">Hover any option to preview the change below; click to substitute into the {POSITIONS[idx] ?? "reserve"} slot.</p>
      </div>
    </div>
  );
}
