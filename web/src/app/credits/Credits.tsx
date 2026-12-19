"use client";
import { useMemo } from "react";
import { Portrait } from "@/components/Portrait";
import { Loading } from "@/components/ui";
import { creditName, useFaces } from "@/lib/faces";
import { useUniverse } from "@/lib/store";

/** Every portrait in the app, with the author and license its use depends on. */
export function Credits() {
  const { U } = useUniverse();
  const faces = useFaces();
  const rows = useMemo(() => {
    if (!U || !faces) return null;
    return [...faces].flatMap(([pid, c]) => {
      const p = U.players.get(pid);
      return p && !c.x ? [{ pid, name: p.name, c }] : []; // a headshot that is not free is not listed among the free ones
    }).sort((a, b) => a.name.localeCompare(b.name));
  }, [U, faces]);

  if (!rows) return <Loading what="the credits" />;
  return (
    <article className="max-w-4xl pt-10">
      <div className="kicker">Photo credits</div>
      <h1 className="display mt-2 text-[2.6rem] md:text-[3.6rem]">Who took the portraits</h1>
      <p className="mt-4 max-w-3xl text-[1.08rem] leading-relaxed text-ink-2">
        The {rows.length.toLocaleString()} portraits come from Wikimedia Commons, where each is in the public domain or under a Creative
        Commons license. Every photo has been cropped to the face, converted to grayscale and tinted. The altered versions are offered under
        the same license as their originals. A weak photo is reduced to four flat tones. A player
        with no usable free photo is shown by an abstract cut of his NBA.com headshot, which is not free and is not listed here, or by
        his initials.
      </p>
      <p className="mt-3 max-w-3xl text-[1.08rem] leading-relaxed text-ink-2">
        The large pictures on a team&apos;s feature page are not photographs. They are illustrations made with an AI image model, and
        each is labeled where it appears.
      </p>
      <ul className="mt-8 grid grid-cols-1 gap-x-8 md:grid-cols-2">
        {rows.map(({ pid, name, c }) => (
          <li key={pid} className="flex items-center gap-3 border-b border-rule py-1.5" style={{ contentVisibility: "auto", containIntrinsicSize: "auto 53px" }}>
            <Portrait pid={pid} name={name} color="#34373c" size={40} />
            <div className="min-w-0 text-[0.9rem] leading-snug">
              <div className="font-semibold">{name}</div>
              <div className="truncate text-[0.8rem] text-muted">
                <a href={c.u} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-2 hover:text-accent">{creditName(c)}</a> · {c.l}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </article>
  );
}
