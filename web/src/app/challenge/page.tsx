import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { Challenge } from "./Challenge";

export const metadata: Metadata = { title: "Challenge the champion — Perpetual Sports" };

export default function Page() {
  return <Suspense fallback={<Loading what="the challenge" />}><Challenge /></Suspense>;
}
