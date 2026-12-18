import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Not found — Perpetual Sports" };

export default function NotFound() {
  return (
    <div className="pt-16">
      <div className="kicker">404</div>
      <h1 className="display mt-1 text-[2.6rem] leading-tight">No such page</h1>
      <p className="mt-3 max-w-xl text-[1.1rem] text-muted">Nothing lives at this address. The game on the floor and today&apos;s bracket are still where they were.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/" className="label bg-ink px-5 py-3 text-[0.85rem] text-paper hover:bg-accent">Home</Link>
        <Link href="/league" className="label border border-ink px-5 py-3 text-[0.85rem] hover:bg-wood">The Cup</Link>
      </div>
    </div>
  );
}
