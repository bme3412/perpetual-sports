import { generate, type ObjectiveId } from "./optimizer";
import type { RuleSet } from "./rules";
import type { Stint, Universe } from "./types";
import { POSITIONS } from "./types";

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
export const slotName = (i: number) => (i < 5 ? POSITIONS[i] : `${ordinal(i + 1)} man`);

/** Resolve stored ids slot by slot. A missing id keeps its slot: it is refilled with the generator's pick
 *  for that slot (or the next unused one), so later players never shift up, e.g. a reserve into a starting spot. */
export function resolveSlots(
  U: Universe, src: { rules: RuleSet; objective: ObjectiveId; size: number; ids: string[]; excluded: string[] },
): { roster: Stint[]; missing: string[] } {
  const slots = src.ids.map((id) => U.stintById.get(id) ?? null);
  if (slots.every(Boolean)) return { roster: slots as Stint[], missing: [] };
  const fresh = generate({ rules: src.rules, objective: src.objective, size: src.size, exclude: new Set(src.excluded) }, U).roster;
  const have = new Set(slots.flatMap((s) => (s ? [s.pid] : [])));
  const missing: string[] = [];
  const roster = slots.flatMap((s, i) => {
    if (s) return [s];
    const pick = fresh[i] && !have.has(fresh[i].pid) ? fresh[i] : fresh.find((f) => !have.has(f.pid));
    missing.push(`${src.ids[i]} (${slotName(i)} → ${pick ? pick.player.name : "left empty"})`);
    if (!pick) return [];
    have.add(pick.pid);
    return [pick];
  });
  return { roster, missing };
}

