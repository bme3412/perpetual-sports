// Player portraits (pipeline/faces.py): which players have one, and who to credit for it.
// The portraits themselves are grayscale files at /faces/<player id>.webp (or /faces-x/ when not free), tinted where drawn.
import { useSyncExternalStore } from "react";

/** a: author · l: license · u: the photo's page on Wikimedia Commons · s: 1 when the portrait is the abstract
 *  four-tone cut · x: 1 when the photo is not free (an NBA.com headshot), so it must not be credited as if it were */
export interface FaceCredit { a: string; l: string; u: string; s?: 1; x?: 1 }
export type Faces = Map<string, FaceCredit>;

let faces: Faces | null = null;
let started = false;
const subs = new Set<() => void>();

function start() {
  if (started) return;
  started = true;
  // The free portraits ship with the app. Portraits cut from photos that are not free (faces-x) exist only where
  // the pipeline was run with --headshots: missing is the normal state, and those players keep their initials.
  const load = (url: string) =>
    fetch(url)
      .then((r) => (r.ok ? r.json() : { faces: {} }))
      .catch(() => ({ faces: {} }))
      .then((raw: { faces?: Record<string, FaceCredit> }) => Object.entries(raw.faces ?? {}));
  Promise.all([load("/data/faces.json"), load("/data/faces-x.json")]).then(([free, unfree]) => {
    faces = new Map([...unfree.map(([pid, c]) => [pid, { ...c, x: 1 as const }] as const), ...free]);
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

/** The author as shown: Commons sometimes gives the same name twice ("Unknown author Unknown author"). */
export const creditName = (c: FaceCredit) => c.a.replace(/^(.+?) \1$/, "$1");

export const faceSrc = (pid: string, c?: FaceCredit) => `/${c?.x ? "faces-x" : "faces"}/${pid}.webp`;

/** Two letters for a player with no portrait: first name and surname, ignoring a suffix such as Jr. or III. */
export function initials(name: string) {
  const w = name.split(/\s+/).filter((x) => !/^(jr\.?|sr\.?|i{2,3}|iv)$/i.test(x));
  return ((w[0]?.[0] ?? "") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase();
}
