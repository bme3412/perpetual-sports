// Player portraits (pipeline/faces.py): which players have one, and who to credit for it.
// The portraits themselves are grayscale files at /faces/<player id>.webp, tinted where they are drawn.
import { useSyncExternalStore } from "react";

/** a: author · l: licence · u: the photo's page on Wikimedia Commons · s: 1 when the portrait is the abstract
 *  four-tone cut · x: 1 when the photo is not free (an NBA.com headshot), so it must not be credited as if it were */
export interface FaceCredit { a: string; l: string; u: string; s?: 1; x?: 1 }
export type Faces = Map<string, FaceCredit>;

let faces: Faces | null = null;
let started = false;
const subs = new Set<() => void>();

function start() {
  if (started) return;
  started = true;
  fetch("/data/faces.json")
    .then((r) => (r.ok ? r.json() : { faces: {} }))
    .catch(() => ({ faces: {} })) // no portraits is a fine state: every player falls back to a monogram
    .then((raw: { faces: Record<string, FaceCredit> }) => {
      faces = new Map(Object.entries(raw.faces ?? {}));
      subs.forEach((f) => f());
    });
}

function subscribe(cb: () => void) {
  subs.add(cb);
  start();
  return () => void subs.delete(cb);
}

/** The portrait index, or null until it has loaded. */
export const useFaces = (): Faces | null => useSyncExternalStore(subscribe, () => faces, () => null);

export const faceSrc = (pid: string) => `/faces/${pid}.webp`;

/** Two letters for a player with no portrait: first name and surname, ignoring a suffix such as Jr. or III. */
export function initials(name: string) {
  const w = name.split(/\s+/).filter((x) => !/^(jr\.?|sr\.?|i{2,3}|iv)$/i.test(x));
  return ((w[0]?.[0] ?? "") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase();
}
