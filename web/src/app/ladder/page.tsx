import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { Ladder } from "./Ladder";

export const metadata: Metadata = { title: "The Ladder — Perpetual Sports" };

export default function Page() {
  return <Suspense fallback={<Loading what="the ladder" />}><Ladder /></Suspense>;
}
