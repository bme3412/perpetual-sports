// Self-contained share links: the roster itself is encoded in the URL, so a link reproduces the exact
// roster in any browser (no dependency on the sender's localStorage). Data-version drift is reported
// by resolve(): stint ids missing from the current universe are listed, never silently dropped.
import { OBJECTIVES, type ObjectiveId } from "./optimizer";
import { isRuleSet, type RuleSet } from "./rules";

export interface SharedRoster {
  v: 1;
  c: string | null; // challenge id (title, category)
  o: ObjectiveId;
  n: number; // size
  ids: string[]; // stint ids, starters PG..C then bench
  r?: RuleSet; // always written; absent only in links made before rules were always encoded
  x?: string[]; // excluded player ids (alternative rosters)
  name?: string;
}

const toB64Url = (s: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64Url = (s: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0)));

export function encodeRoster(r: SharedRoster): string {
  return toB64Url(JSON.stringify(r));
}

const MAX_SIZE = 15;
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
/** Shape check for an untrusted payload: anything a hand-edited or truncated link could carry. */
function isSharedRoster(o: unknown): o is SharedRoster {
  const r = o as Record<string, unknown> | null;
  return (
    !!r && typeof r === "object" && r.v === 1 &&
    typeof r.o === "string" && Object.hasOwn(OBJECTIVES, r.o) &&
    Number.isInteger(r.n) && (r.n as number) >= 5 && (r.n as number) <= MAX_SIZE &&
    isStrArr(r.ids) && r.ids.length <= MAX_SIZE &&
    (r.c == null || typeof r.c === "string") &&
    (r.r === undefined || isRuleSet(r.r)) &&
    (r.x === undefined || isStrArr(r.x)) &&
    (r.name === undefined || typeof r.name === "string")
  );
}

export function decodeRoster(s: string | null): SharedRoster | null {
  if (!s) return null;
  try {
    const o = JSON.parse(fromB64Url(s));
    return isSharedRoster(o) ? o : null;
  } catch {
    return null;
  }
}
