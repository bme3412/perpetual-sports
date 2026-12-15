"use client";
import { faceSrc, initials, useFaces } from "@/lib/faces";

/**
 * A player's portrait printed in one ink: the grayscale photo screened over the team's colour, so photos of
 * every age and quality read as one set. A player with no usable photo gets his initials in the same ink.
 * `label` names the image for screen readers; leave it out where the player's name is written beside it.
 */
export function Portrait({ pid, name, color, size, label, className = "" }: {
  pid: string; name: string; color: string; size: number; label?: string; className?: string;
}) {
  const faces = useFaces();
  const has = faces?.has(pid) ?? false;
  return (
    <span
      className={`relative isolate grid flex-none place-items-center overflow-hidden ${className}`}
      style={{ width: size, height: size, background: `color-mix(in oklab, ${color} 66%, #17150f)` }}
      role={label && !has ? "img" : undefined}
      aria-label={label && !has ? label : undefined}
      aria-hidden={label ? undefined : true}
    >
      {has ? (
        // eslint-disable-next-line @next/next/no-img-element -- small pre-sized static files; nothing for the optimizer to do
        <img
          src={faceSrc(pid, faces?.get(pid))} alt={label ?? ""} width={size} height={size} loading="lazy" decoding="async" draggable={false}
          className="h-full w-full object-cover mix-blend-screen"
        />
      ) : faces ? (
        <span className="display leading-none text-white/85" style={{ fontSize: size * 0.4 }} aria-hidden>{initials(name)}</span>
      ) : null}
    </span>
  );
}
