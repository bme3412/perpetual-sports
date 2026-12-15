"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CATEGORIES, CHALLENGES, challengeById } from "@/lib/challenges";
import {
  OBJECTIVES, type Diagnosis, type ObjectiveId, evaluate, explain, generate, rosterValue, scoreStint, type GenerateInput,
} from "@/lib/optimizer";
import { type CandidateRule, type RosterRule, type RuleSet, describe, describeRoster, eligible, rosterCompliance } from "@/lib/rules";
import { decodeRoster, encodeRoster } from "@/lib/share";
import { useUniverse } from "@/lib/store";
import { useLadderState } from "@/lib/useLadder";
import { resolveSlots, slotName } from "@/lib/resolveSlots";
import type { AttrKey, Stint, Universe } from "@/lib/types";
import { ATTR_LABEL, POSITIONS, seasonLabel } from "@/lib/types";
import { CourtSvg, SLOT_XY } from "@/components/Court";
import { Accolades, AttrBars, Loading, Prov, RuleChip, SeasonCard, SeasonHead, StatLine, eraOf, fmt, franchiseColor, reducedMotion } from "@/components/ui";
import { Portrait } from "@/components/Portrait";
import { Shelves } from "@/components/shelves";
import type { ShelfCard } from "@/lib/shelves";
import { ConstraintEditor } from "./ConstraintEditor";

const SIZES = [5, 8, 12, 15] as const;
const PROFILE: AttrKey[] = ["sco", "sho", "pla", "reb", "def", "rim"];

interface LabState {
  rules: RuleSet;
  objective: ObjectiveId;
  size: number;
  roster: Stint[];
  excluded: string[]; // player ids excluded to produce alternative rosters
  edited: boolean; // the user changed the roster by hand since it was generated
  diagnosis?: Diagnosis; // present when generation could not satisfy every hard constraint
  missing?: string[]; // shared stint ids not present in this data version
}


export function RosterLab() {
  const { U } = useUniverse();
  const [myTeam, setMyTeam] = useLadderState();
  const params = useSearchParams();
  const router = useRouter();
  const cParam = params.get("c") || null;
  const challengeId = cParam ?? "franchise-bos";
  const challenge = challengeById(challengeId) ?? CHALLENGES[0];
  // the challenge this roster really belongs to; null for e.g. a league team (then `challenge` is only a fallback)
  const sharedParam = params.get("s");
  const ownChallenge = cParam && challengeById(cParam) ? cParam : sharedParam ? null : challenge.id;
  // a roster without a challenge is titled by its own name, carried through share links
  const customName = ownChallenge ? null : (decodeRoster(sharedParam)?.name ?? null);
  // team mode (?team=1): the roster on the table is this browser's Ladder team, being changed
  const teamMode = params.get("team") === "1" && !!myTeam;
  const teamQ = teamMode ? "&team=1" : "";
  const [menu, setMenu] = useState(false);
  const menuBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const out = (e: PointerEvent) => { if (!menuBox.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", out);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);

  const [st, setSt] = useState<LabState | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<Stint | null>(null);
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState("");
  const [flash, setFlash] = useState<string | null>(null);
  const [pending, setPending] = useState<{ label: string; action: () => void } | null>(null);
  const [announce, setAnnounce] = useState("");
  // a card picked off a shelf, waiting in the bar at the foot of the page to be swapped onto the roster
  const [picked, setPicked] = useState<{ card: ShelfCard; shelf: string } | null>(null);
  const loadedKey = useRef<string | null>(null);

  const run = useCallback(
    (U: Universe, rules: RuleSet, objective: ObjectiveId, size: number, excluded: string[] = []) => {
      const res = generate({ rules, objective, size, exclude: new Set(excluded) }, U);
      setSt({ rules, objective, size, roster: res.roster, excluded, edited: false, diagnosis: res.diagnosis });
      setSelected(res.roster[0]?.id ?? null);
      setPreview(null);
      setPending(null);
    },
    [],
  );

  // Initial load, in priority order: a shared link (?s=), or a fresh challenge roster.
  // State is seeded from the URL + async universe, so it must run in an effect. `loadedKey` stops a
  // reload when the URL changes only because this page wrote it (share).
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!U) return;
    const key = `${challengeId}|${sharedParam ?? ""}`;
    if (loadedKey.current === key) return;
    if (loadedKey.current?.startsWith("self:") && loadedKey.current.slice(5) === key) {
      loadedKey.current = key;
      return;
    }
    loadedKey.current = key;
    const shared = decodeRoster(sharedParam);
    const src = shared
      ? { rules: shared.r ?? challenge.rules, objective: shared.o, size: shared.n, ids: shared.ids, excluded: shared.x ?? [] }
      : null;
    if (src) {
      const { roster, missing } = resolveSlots(U, src);
      setSt({ rules: src.rules, objective: src.objective, size: src.size, roster, excluded: src.excluded, edited: true, missing });
      setSelected(roster[0]?.id ?? null);
    } else {
      run(U, challenge.rules, challenge.objective, challenge.size);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [U, challengeId, sharedParam]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 1800);
    return () => clearTimeout(t);
  }, [flash]);

  const input = useMemo<GenerateInput | null>(
    () => (st ? { rules: st.rules, objective: st.objective, size: st.size, exclude: new Set(st.excluded) } : null),
    [st?.rules, st?.objective, st?.size, st?.excluded], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // scores + candidates for the current rules (stages 1-2), shared by explanation and substitution
  const scored = useMemo(() => {
    if (!U || !input) return null;
    const obj = OBJECTIVES[input.objective];
    const candidates = U.stints.filter((s) => eligible(s, input.rules.candidate, U) && !input.exclude?.has(s.pid));
    const scores = new Map(candidates.map((s) => [s.id, scoreStint(s, obj, input.rules, U)]));
    return { candidates, scores };
  }, [U, input]);

  const scoreFor = useCallback(
    (s: Stint) => scored?.scores.get(s.id) ?? (U && input ? scoreStint(s, OBJECTIVES[input.objective], input.rules, U) : 0),
    [scored, U, input],
  );

  const allScores = useMemo(() => {
    const m = new Map(scored?.scores ?? []);
    st?.roster.forEach((s) => !m.has(s.id) && m.set(s.id, scoreFor(s)));
    if (preview) m.set(preview.id, scoreFor(preview));
    return m;
  }, [scored, st?.roster, preview, scoreFor]);

  if (!U || !st || !scored || !input) return <Loading what="the lab" />;

  const obj = OBJECTIVES[st.objective];
  // cards show the number the roster is ranked by (the objective score), so order and number agree
  const metricFor = (x: Stint) => ({ label: obj.short, value: scoreFor(x), title: `${obj.label}: the score this roster is ranked by` });
  const roster = st.roster;
  const sel = roster.find((s) => s.id === selected) ?? roster[0];
  const selIdx = roster.findIndex((s) => s.id === sel?.id);
  const profile = evaluate(roster, allScores, obj);
  const compliance = rosterCompliance(roster, st.rules, st.size, U);

  // a substitution preview replaces the selected slot
  const previewRoster = preview && selIdx >= 0 ? roster.map((s, i) => (i === selIdx ? preview : s)) : null;
  const previewProfile = previewRoster ? evaluate(previewRoster, allScores, obj) : null;
  const previewCompliance = previewRoster ? rosterCompliance(previewRoster, st.rules, st.size, U) : null;

  const setRoster = (next: Stint[], msg?: string) => {
    setSt({ ...st, roster: next, edited: true, diagnosis: undefined });
    if (msg) setAnnounce(msg);
  };
  const isDup = (c: Stint, replacingIdx: number) => roster.some((r, i) => i !== replacingIdx && r.pid === c.pid);
  const substitute = (c: Stint) => {
    if (selIdx < 0 || isDup(c, selIdx)) return;
    setRoster(roster.map((s, i) => (i === selIdx ? c : s)), `${c.player.name} ${seasonLabel(c.season)} replaces ${sel.player.name}`);
    setSelected(c.id);
    setPreview(null);
  };
  const moveTo = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || !roster[fromIdx]) return;
    const next = [...roster];
    if (toIdx >= next.length) {
      // move to the end of the bench
      const [x] = next.splice(fromIdx, 1);
      next.push(x);
    } else {
      [next[fromIdx], next[toIdx]] = [next[toIdx], next[fromIdx]];
    }
    setRoster(next, `${roster[fromIdx].player.name} moved to ${slotName(toIdx)}`);
  };
  const onDrop = (toIdx: number) => (e: React.DragEvent) => {
    e.preventDefault();
    const data = e.dataTransfer.getData("text/plain");
    if (data.startsWith("idx:")) moveTo(Number(data.slice(4)), toIdx);
  };
  const dragIdx = (i: number) => (e: React.DragEvent) => e.dataTransfer.setData("text/plain", `idx:${i}`);

  /** Run an action that would discard manual edits only after an explicit confirmation. */
  const guarded = (label: string, action: () => void) => {
    if (st.edited) setPending({ label, action });
    else action();
  };
  const updateRules = (rules: RuleSet) => guarded("Apply the new constraints and regenerate", () => run(U, rules, st.objective, st.size));
  const removeCandidate = (i: number) => updateRules({ ...st.rules, candidate: st.rules.candidate.filter((_, j) => j !== i) });
  const removeRoster = (i: number) => updateRules({ ...st.rules, roster: st.rules.roster.filter((_, j) => j !== i) });
  const removePrefer = (i: number) => updateRules({ ...st.rules, prefer: st.rules.prefer.filter((_, j) => j !== i) });

  const resize = (n: number) => {
    if (!st.edited) return run(U, st.rules, st.objective, n);
    // keep the hand-built roster: trim from the end of the bench, or extend with the best players from a
    // fresh generation at the new size who are not already on the roster
    if (n <= roster.length) {
      setSt({ ...st, size: n, roster: roster.slice(0, n) });
    } else {
      const fresh = generate({ rules: st.rules, objective: st.objective, size: n, exclude: new Set(st.excluded) }, U).roster;
      const have = new Set(roster.map((s) => s.pid));
      const extra = fresh.filter((s) => !have.has(s.pid)).slice(0, n - roster.length);
      setSt({ ...st, size: n, roster: [...roster, ...extra] });
    }
  };

  const alternativeRoster = () => {
    if (!roster.length) return;
    // exclude the highest-value player not already excluded → a different valid roster, reproducibly
    const top = [...roster].sort((a, b) => (allScores.get(b.id) ?? 0) - (allScores.get(a.id) ?? 0))[0];
    guarded("Generate an alternative roster", () => run(U, st.rules, st.objective, st.size, [...st.excluded, top.pid]));
  };

  const shareParam = () =>
    encodeRoster({
      v: 1, c: ownChallenge, name: customName ?? undefined, o: st.objective, n: st.size, ids: roster.map((s) => s.id),
      r: st.rules, // always: a later change to the challenge must not alter what the link shows
      x: st.excluded.length ? st.excluded : undefined,
    });

  const shareRoster = async () => {
    const s = shareParam();
    loadedKey.current = `self:${challengeId}|${s}`;
    const path = `/lab?${ownChallenge ? `c=${ownChallenge}&` : ""}s=${s}${teamQ}`;
    router.replace(path, { scroll: false });
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      setFlash("Link copied ✓");
    } catch {
      setFlash("Link is in the address bar");
    }
  };

  // team mode: what this roster changes about the team's current one
  const current = teamMode ? (decodeRoster(myTeam!.rosters[myTeam!.cur])?.ids ?? []) : [];
  const ids = roster.map((s) => s.id);
  const diffIn = teamMode ? roster.filter((s) => !current.includes(s.id)) : [];
  const diffOut = teamMode ? current.filter((id) => !ids.includes(id)).map((id) => U.stintById.get(id)).filter((s): s is Stint => !!s) : [];
  const reordered = teamMode && !diffIn.length && !diffOut.length && ids.join() !== current.join();
  const changed = diffIn.length > 0 || diffOut.length > 0 || reordered;
  const saveTeam = () => {
    if (!myTeam || roster.length < 5) return;
    const at = myTeam.rosters.indexOf(shareParam());
    const share = at >= 0 ? myTeam.rosters[at] : shareParam();
    setMyTeam(at >= 0 ? { ...myTeam, cur: at } : { ...myTeam, rosters: [...myTeam.rosters, share], cur: myTeam.rosters.length });
    router.push("/ladder");
  };
  // a card off a shelf waits in the tray until a slot is tapped; he replaces whoever holds it
  const pickedOut = picked ? !eligible(picked.card.s, st.rules.candidate, U) : false;
  // if he is already on the roster (in any season), that slot is the only one he can take
  const pickedAt = picked ? roster.findIndex((r) => r.pid === picked.card.s.pid) : -1;
  const placeAt = (i: number) => {
    if (!picked || !roster[i] || (pickedAt >= 0 && pickedAt !== i)) return;
    const c = picked.card.s;
    setRoster(roster.map((r, j) => (j === i ? c : r)), `${c.player.name} ${seasonLabel(c.season)} replaces ${roster[i].player.name} at ${slotName(i)}`);
    setSelected(c.id);
    setPreview(null);
    setPicked(null);
  };
  const toCourt = () => document.getElementById("lab-court")?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
  const openSlot = (id: string) => {
    setSelected(id);
    toCourt();
  };
  const rosterPids = new Set(roster.map((s) => s.pid));
  // shelves lead the page when it is opened to browse; a team being edited or a shared roster keeps its court on top
  const shelvesFirst = !teamMode && !sharedParam;
  const shelves = (
    <div className={shelvesFirst ? "rule-heavy pb-10 pt-6" : "mt-10 rule-heavy pt-6"}>
      <Shelves
        U={U}
        pickedId={picked?.card.s.id ?? null}
        rosterPids={rosterPids}
        onPick={(card, shelf) => setPicked((p) => (p?.card.s.id === card.s.id ? null : { card, shelf: shelf.challenge.title }))}
        onBuild={(id) => guarded("Switch challenge", () => { setPicked(null); router.push(`/lab?c=${id}${teamQ}`); window.scrollTo({ top: 0 }); })}
      />
    </div>
  );
  const playable = roster.length >= 5;
  const exits = [
    ...(teamMode ? [] : [{
      href: `/ladder?team=${playable ? shareParam() : ""}`, title: myTeam ? `Give it to ${myTeam.name}` : "The Ladder",
      note: myTeam ? "Your team keeps its rung and record and plays on with this roster." : "It becomes your team: bottom rung, three games a day, climb from there.",
    }]),
    { href: `/league?enter=${playable ? shareParam() : ""}`, title: "The Daily Cup", note: "Enter it in the bracket as a wildcard, in this browser only." },
    { href: `/challenge?${ownChallenge ? `c=${ownChallenge}&` : ""}s=${playable ? shareParam() : ""}`, title: "The champions", note: "One exhibition game against the reigning cup winners." },
  ];

  const ok = compliance.every((c) => c.ok);
  const value = rosterValue(roster, allScores, obj);
  const valueDelta = previewRoster ? rosterValue(previewRoster, allScores, obj) - value : null;
  const benchByPos = groupBench(roster);

  return (
    <div className="pb-16 pt-8">
      <p className="sr-only" aria-live="polite">{announce}</p>
      {/* ------------------------------------------------ header */}
      <section className="grid grid-cols-1 gap-6 pb-6 lg:grid-cols-12 lg:gap-8">
        <div className="lg:col-span-7">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <div className="kicker">{teamMode ? `Your team · No. ${myTeam!.pos + 1} · ${myTeam!.w}–${myTeam!.l}` : customName ? "Custom roster" : challenge.category}</div>
            <label className="sr-only" htmlFor="challenge-picker">Switch challenge</label>
            <select
              id="challenge-picker"
              value={ownChallenge ?? ""}
              onChange={(e) => {
                const id = e.target.value;
                guarded("Switch challenge", () => router.push(`/lab?c=${id}${teamQ}`));
              }}
              className="label cursor-pointer border-b border-dashed border-muted bg-transparent py-0.5 text-[0.7rem] text-muted hover:text-ink"
            >
              {!ownChallenge && <option value="" disabled>{teamMode ? "Start again from a challenge…" : "Switch challenge…"}</option>}
              {CATEGORIES.map((cat) => (
                <optgroup key={cat} label={cat}>
                  {CHALLENGES.filter((c) => c.category === cat && c.status === "ready").map((c) => (
                    <option key={c.id} value={c.id}>{c.id === ownChallenge ? "Switch challenge…" : c.title}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <h1 className="display mt-2 text-[2.4rem] md:text-[3.4rem]">{teamMode ? myTeam!.name : customName ?? challenge.title}</h1>
          {teamMode && (
            <p className="mt-3 max-w-2xl border-l-2 border-accent pl-3 text-[1rem] leading-snug" aria-live="polite">
              {!changed ? <span className="italic text-muted">This is the roster your team plays with now. Substitute, drag or regenerate, then save.</span> : reordered ? "Same twelve, a different line-up." : (
                <>
                  {diffIn.length > 0 && <><span className="label mr-1.5 text-[0.68rem] text-ok">In</span>{diffIn.map((s) => `${s.player.name} ${seasonLabel(s.season)}`).join(", ")}</>}
                  {diffIn.length > 0 && diffOut.length > 0 && <span className="mx-2 text-muted">·</span>}
                  {diffOut.length > 0 && <><span className="label mr-1.5 text-[0.68rem] text-bad">Out</span><span className="text-muted">{diffOut.map((s) => `${s.player.name} ${seasonLabel(s.season)}`).join(", ")}</span></>}
                </>
              )}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {st.rules.candidate.map((r, i) => (
              <RuleChip key={`c${i}`} text={describe(r, U)} onRemove={() => removeCandidate(i)} />
            ))}
            {st.rules.roster.map((r, i) => (
              <RuleChip key={`r${i}`} text={describeRoster(r, U)} onRemove={r.kind === "uniquePlayer" ? undefined : () => removeRoster(i)} />
            ))}
            {st.rules.prefer.map((p, i) => (
              <RuleChip key={`p${i}`} text={`Prefer ${p.label}`} tone="soft" onRemove={() => removePrefer(i)} />
            ))}
            <button type="button" onClick={() => setEditing((v) => !v)} aria-expanded={editing} className="label border border-dashed border-ink px-2 py-0.5 text-[0.7rem] hover:bg-ink hover:text-paper">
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
            {st.edited && <> · edited by hand</>}
          </div>
        </div>
        <div className="flex flex-col gap-3 lg:col-span-5 lg:items-end lg:justify-end">
          <div className="flex flex-wrap items-center gap-3">
            <label className="label text-muted" htmlFor="objective">Optimize</label>
            <select
              id="objective"
              value={st.objective}
              onChange={(e) => {
                const o = e.target.value as ObjectiveId;
                guarded("Change the objective and regenerate", () => run(U, st.rules, o, st.size));
              }}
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
                  onClick={() => resize(n)}
                  className={`num px-2.5 py-1 text-sm ${st.size === n ? "bg-ink text-paper" : "hover:bg-wood"}`}
                  aria-pressed={st.size === n}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => guarded("Regenerate the roster", () => run(U, st.rules, st.objective, st.size))} className="label border border-ink px-3 py-2 text-[0.75rem] hover:bg-wood">
              Regenerate
            </button>
            <button type="button" onClick={alternativeRoster} disabled={!roster.length} className="label border border-ink px-3 py-2 text-[0.75rem] hover:bg-wood disabled:opacity-40">
              Alternative roster
            </button>
            <button type="button" onClick={shareRoster} className="label border border-ink px-3 py-2 text-[0.75rem] hover:bg-wood">
              Share link
            </button>
            {teamMode && (
              <button type="button" onClick={saveTeam} disabled={!playable || !changed} title={!playable ? "A team needs five players" : undefined} className="label bg-ink px-3 py-2 text-[0.75rem] text-paper hover:bg-accent">
                Save to my team →
              </button>
            )}
            <div ref={menuBox} className="relative">
              <button type="button" disabled={!playable} title={!playable ? "A game needs five players" : undefined} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}
                className={`label px-3 py-2 text-[0.75rem] ${teamMode ? "border border-ink hover:bg-wood" : "bg-ink text-paper hover:bg-accent"}`}>
                {teamMode ? "Play it elsewhere" : "Play this team"} <span aria-hidden="true">▾</span>
              </button>
              {menu && (
                <div role="menu" aria-label="Where to play this team" className="absolute right-0 z-20 mt-1 w-[19rem] border border-ink bg-sheet shadow-[3px_3px_0_var(--ink)]">
                  {exits.map((x, i) => (
                    <Link key={x.title} href={x.href} role="menuitem" autoFocus={i === 0} className="block border-b border-rule px-3 py-2.5 last:border-b-0 hover:bg-wood/60 focus-visible:bg-wood/60">
                      <span className="display block text-[1.1rem] leading-tight">{x.title} <span aria-hidden="true">→</span></span>
                      <span className="mt-0.5 block text-[0.88rem] leading-snug text-muted">{x.note}</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="label h-4 text-[0.7rem] text-ok" aria-live="polite">
            {flash}
          </div>
        </div>
      </section>

      {pending && (
        <div className="mb-6 flex flex-wrap items-center gap-3 border border-ink bg-sheet px-4 py-3" role="alertdialog" aria-label="Discard manual edits?">
          <span className="text-[0.98rem]">This discards your manual edits.</span>
          <button type="button" autoFocus onClick={pending.action} className="label bg-ink px-3 py-1.5 text-[0.72rem] text-paper hover:bg-accent">
            {pending.label}
          </button>
          <button type="button" onClick={() => setPending(null)} className="label border border-ink px-3 py-1.5 text-[0.72rem] hover:bg-wood">
            Keep editing
          </button>
        </div>
      )}

      {st.missing && st.missing.length > 0 && (
        <div className="mb-6 border-l-2 border-bad pl-4 text-[0.95rem]" role="alert">
          {st.missing.length} player-season{st.missing.length === 1 ? "" : "s"} from this link no longer {st.missing.length === 1 ? "exists" : "exist"} in the current data
          ({st.missing.join(", ")}). Each slot was refilled with the generator&apos;s pick, so no one else moved.
        </div>
      )}

      {st.diagnosis && <DiagnosisPanel d={st.diagnosis} size={st.size} filled={roster.length} />}

      {shelvesFirst && shelves}

      {/* ------------------------------------------------ court + detail */}
      <section id="lab-court" className="grid scroll-mt-4 grid-cols-1 gap-8 rule-heavy pt-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          {/* small screens: the court is too narrow for five cards, so starters stack by position */}
          <div className="grid grid-cols-2 gap-3 sm:hidden">
            {POSITIONS.map((pos, i) => {
              const s = roster[i];
              return (
                <div key={pos} onDragOver={(e) => e.preventDefault()} onDrop={onDrop(i)}>
                  {s ? (
                    <SeasonCard s={preview && s.id === sel?.id ? preview : s} metric={metricFor(preview && s.id === sel?.id ? preview : s)} U={U} compact selected={s.id === sel?.id} onClick={() => setSelected(s.id)} slotLabel={s.pos && s.pos !== pos ? `${s.pos} → ${pos}` : pos} />
                  ) : (
                    <div className="border border-dashed border-[#8d7650] py-6 text-center italic text-[#6b5537]">{pos} · Open</div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="relative hidden aspect-[500/440] w-full overflow-hidden border border-[#b49a6a] sm:block">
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
                  aria-label={`${pos} slot`}
                >
                  <div className="label mb-1 text-center text-[0.68rem] text-[#6b5537]">{pos}</div>
                  {s ? (
                    <div className={showPreview ? "outline-2 outline-dashed outline-accent outline-offset-4" : ""}>
                      <SeasonCard
                        s={showPreview ? preview! : s} metric={metricFor(showPreview ? preview! : s)}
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

          {/* depth chart: reserves grouped by listed position */}
          {roster.length > 5 && (
            <div className="mt-6">
              <div className="label mb-2 flex flex-wrap justify-between gap-2 text-muted">
                <span>Depth chart · reserves by listed position</span>
                <span>Drag onto the court, or use “Move to” in the panel</span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {benchByPos.map(({ pos, items }) => (
                  <div key={pos}>
                    <div className="label mb-1 text-[0.68rem] text-muted">{pos} · starter {starterAt(roster, pos)}</div>
                    <div className="space-y-2">
                      {items.map(({ s, idx }) => (
                        <div key={s.id} onDragOver={(e) => e.preventDefault()} onDrop={onDrop(idx)}>
                          <SeasonCard
                            s={preview && s.id === sel?.id ? preview : s} metric={metricFor(preview && s.id === sel?.id ? preview : s)}
                            U={U}
                            compact
                            selected={s.id === sel?.id}
                            onClick={() => setSelected(s.id)}
                            draggable
                            onDragStart={dragIdx(idx)}
                            slotLabel={`${ordinal(idx + 1)} man`}
                          />
                        </div>
                      ))}
                      {!items.length && <div className="text-[0.8rem] italic text-muted">No reserve</div>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <aside className="lg:col-span-5">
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
              onMove={(to) => moveTo(selIdx, to)}
              isDup={(c) => isDup(c, selIdx)}
              query={query}
              setQuery={setQuery}
            />
          )}
        </aside>
      </section>

      {/* ------------------------------------------------ team profile + compliance */}
      <section className="mt-10 grid grid-cols-1 gap-8 rule-heavy pt-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="display text-[1.7rem]">Team profile <Prov kind="estimated" /></h2>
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

        <div className="lg:col-span-4">
          <h2 className="display text-[1.7rem]">Lineup fit <Prov kind="calculated" /></h2>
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
            <span>Roster value ({obj.label.toLowerCase()}) <Prov kind="calculated" /></span>
            <span className="num text-ink">
              {value.toFixed(1)}
              {valueDelta != null && <span className={valueDelta >= 0 ? "text-ok" : "text-bad"}> {fmt.signed(valueDelta)}</span>}
            </span>
          </div>
        </div>

        <div className="lg:col-span-3">
          <div className="flex items-baseline justify-between">
            <h2 className="display text-[1.7rem]">Constraints</h2>
            <span className={`label ${ok ? "text-ok" : "text-bad"}`}>{ok ? "Valid" : "Violated"}</span>
          </div>
          <ul className="mt-3 space-y-2 text-[0.92rem]">
            {compliance.map((c, i) => {
              const pc = previewCompliance?.[i];
              const changed = pc && pc.ok !== c.ok;
              return (
                <li key={i} className="flex gap-2">
                  <span className={`num ${c.ok ? "text-ok" : "text-bad"}`} aria-hidden="true">{c.ok ? "✓" : "✗"}</span>
                  <span>
                    <span className="sr-only">{c.ok ? "Passes: " : "Fails: "}</span>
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

      {!shelvesFirst && shelves}

      {/* ------------------------------------------------ the tray: the roster, always in reach */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-ink bg-sheet shadow-[0_-6px_24px_rgba(23,21,15,0.12)]" role="region" aria-label="Your roster">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5 md:px-8">
          {picked ? (
            <div className="flex min-w-0 basis-full items-center gap-3 lg:basis-[26rem]">
              <Portrait pid={picked.card.s.pid} name={picked.card.s.player.name} size={44}
                color={eraOf(picked.card.s.season) === "archive" ? "#6b5537" : franchiseColor(U, picked.card.s.fr)} />
              <div className="min-w-0 flex-1">
                <div className="display truncate text-[1.2rem] leading-tight">
                  {picked.card.s.player.name} <span className="num text-[0.72rem] text-muted">{seasonLabel(picked.card.s.season)} {picked.card.s.team}</span>
                </div>
                <div className={`text-[0.85rem] leading-snug ${pickedOut ? "italic text-bad" : "text-accent"}`} aria-live="polite">
                  {pickedAt >= 0
                    ? `Already on this roster: he can only take his own slot (${slotName(pickedAt)}).`
                    : pickedOut ? "Outside this roster\u2019s constraints. Tap a slot to place him anyway." : "Tap a slot to place him."}
                </div>
              </div>
              <button type="button" onClick={() => setPicked(null)} className="label flex-none border border-ink px-2.5 py-1.5 text-[0.7rem] hover:bg-wood">Put back</button>
            </div>
          ) : (
            <div className="min-w-0 basis-full lg:basis-[14rem]">
              <div className="label text-[0.66rem] text-muted">Your roster · {obj.label}</div>
              <div className="flex items-baseline gap-3">
                <span className="num text-[1.15rem] leading-tight">{value.toFixed(1)}</span>
                <span className={`label text-[0.68rem] ${ok ? "text-ok" : "text-bad"}`}>{ok ? "Valid" : "Breaks a constraint"}</span>
              </div>
            </div>
          )}
          <ol className="-my-1 flex min-w-0 flex-1 gap-1.5 overflow-x-auto py-1" aria-label={picked ? "Slots: choose one for the picked player" : "Roster slots"}>
            {roster.map((r, i) => {
              const blocked = !!picked && pickedAt >= 0 && pickedAt !== i;
              const isSel = !picked && r.id === sel?.id;
              return (
                <li key={r.id} className={`flex-none ${i === 5 ? "ml-2 border-l border-rule pl-3" : ""}`}>
                  <button
                    type="button"
                    disabled={blocked}
                    onClick={() => (picked ? placeAt(i) : openSlot(r.id))}
                    title={picked ? `Replace ${r.player.name} (${slotName(i)})` : `${r.player.name}, ${seasonLabel(r.season)} · ${slotName(i)}`}
                    className={`flex items-center gap-1.5 border py-1 pl-1 pr-2 text-left disabled:opacity-30 ${picked ? "border-dashed border-accent hover:bg-wood" : isSel ? "border-ink" : "border-rule hover:border-ink"}`}
                  >
                    <Portrait pid={r.pid} name={r.player.name} size={30} color={eraOf(r.season) === "archive" ? "#6b5537" : franchiseColor(U, r.fr)} />
                    <span className="leading-none">
                      <span className="label block text-[0.6rem] text-muted">{i < 5 ? POSITIONS[i] : i + 1}</span>
                      <span className="block max-w-[6.5rem] truncate text-[0.85rem]">{r.player.name.split(" ").slice(1).join(" ") || r.player.name}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <button type="button" onClick={toCourt} className="label flex-none border border-ink px-3 py-2 text-[0.72rem] hover:bg-wood">Open team</button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ helpers
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
const starterAt = (roster: Stint[], pos: string) => roster[POSITIONS.indexOf(pos as (typeof POSITIONS)[number])]?.player.name.split(" ").slice(-1)[0] ?? "—";

function groupBench(roster: Stint[]) {
  const bench = roster.slice(5).map((s, j) => ({ s, idx: j + 5 }));
  return POSITIONS.map((pos) => ({
    pos,
    items: bench.filter(({ s }) => (s.pos ?? "SF") === pos), // unlisted position: shown with the wings
  }));
}

function DiagnosisPanel({ d, size, filled }: { d: Diagnosis; size: number; filled: number }) {
  return (
    <section className="mb-6 border-l-2 border-bad pl-4" role="alert">
      <div className="label text-bad">No roster satisfies every hard constraint · {filled}/{size} filled</div>
      <ul className="mt-2 space-y-1 text-[0.98rem]">
        {d.issues.map((x) => <li key={x}>{x}</li>)}
      </ul>
      <details className="mt-2 text-[0.9rem]">
        <summary className="label cursor-pointer text-muted">Eligibility funnel</summary>
        <ol className="mt-1 space-y-0.5">
          {d.funnel.map((f, i) => (
            <li key={i} className="grid grid-cols-[1fr_auto] gap-4 border-b border-rule py-0.5">
              <span>{f.label}</span>
              <span className="num">{f.players.toLocaleString()} players</span>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}

// ------------------------------------------------------------------ detail panel
function DetailPanel({
  U, s, idx, roster, input, scored, onPreview, onSubstitute, onMove, isDup, query, setQuery,
}: {
  U: Universe; s: Stint; idx: number; roster: Stint[]; input: GenerateInput;
  scored: { candidates: Stint[]; scores: Map<string, number> };
  onPreview: (s: Stint | null) => void; onSubstitute: (s: Stint) => void; onMove: (to: number) => void;
  isDup: (c: Stint) => boolean; query: string; setQuery: (q: string) => void;
}) {
  // explanation for the selected slot only; recomputed when the roster or rules change, not on hover
  const ex = useMemo(() => explain(roster, scored, input, U, 4, idx)[0], [roster, scored, input, U, idx]);

  const otherSeasons = (U.stintsByPlayer.get(s.pid) ?? []).filter((x) => x.id !== s.id);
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
    const dup = isDup(c);
    return (
      <li key={c.id}>
        <button
          type="button"
          disabled={dup}
          onMouseEnter={() => onPreview(c)}
          onMouseLeave={() => onPreview(null)}
          onFocus={() => onPreview(c)}
          onBlur={() => onPreview(null)}
          onClick={() => onSubstitute(c)}
          className="grid w-full grid-cols-[1fr_auto] items-baseline gap-3 border-b border-rule py-1.5 text-left hover:bg-wood/60 disabled:cursor-not-allowed disabled:hover:bg-transparent"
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
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Accolades s={s} />
      </div>

      <div className="mt-3 flex items-center gap-2">
        <label htmlFor="move-to" className="label text-[0.7rem] text-muted">Move to</label>
        <select
          id="move-to"
          value={idx}
          onChange={(e) => onMove(Number(e.target.value))}
          className="border-b border-ink bg-transparent py-0.5 text-[0.92rem]"
        >
          {roster.map((r, i) => (
            <option key={r.id} value={i}>
              {slotName(i)}{i === idx ? " (current)" : ` — swap with ${r.player.name}`}
            </option>
          ))}
        </select>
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
          <div className="label mt-1 text-muted">
            {ex.rank ? `#${ex.rank} of ${scored.candidates.length.toLocaleString()} eligible for this objective` : input.exclude?.has(s.pid) ? "Excluded for the alternative roster" : "Outside the eligible pool"}
          </div>
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
        <div>
          <div className="label text-muted">Best alternatives <span className="normal-case">(Δ roster value)</span></div>
          <ul className="mt-1 text-[0.92rem]">
            {ex?.alternatives.map((a) => option(a.stint, <span className={a.deltaValue >= 0 ? "text-ok" : "text-bad"}>{fmt.signed(a.deltaValue)}</span>))}
            {!ex?.alternatives.length && <li className="italic text-muted">No valid alternative</li>}
          </ul>
        </div>
        <div>
          <div className="label text-muted">Other seasons ({otherSeasons.length})</div>
          <ul className="mt-1 max-h-48 overflow-auto text-[0.92rem]">{otherSeasons.map((c) => option(c))}</ul>
        </div>
      </div>

      <div className="mt-5">
        <label className="label text-muted" htmlFor="sub-search">Substitute any player-season</label>
        <input
          id="sub-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search a name — e.g. Pistol Pete"
          className="mt-1 w-full border-b border-ink bg-transparent py-1.5 text-[1rem] placeholder:italic placeholder:text-muted"
        />
        <ul className="mt-1 text-[0.92rem]">{results.map((c) => option(c))}</ul>
        <p className="mt-2 text-[0.8rem] italic text-muted">Hover or focus any option to preview the change below; click to substitute into the {slotName(idx)} slot.</p>
      </div>
    </div>
  );
}
