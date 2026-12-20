import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { League } from "./League";

export const metadata: Metadata = {
  title: "The Daily Cup — Perpetual Sports",
  description: "A new knockout cup every day: up to 128 teams from NBA history, one game at a time around the clock, one champion by the end of the day.",
};

export default function Page() {
  return <Suspense fallback={<Loading what="the cup" />}><League /></Suspense>;
}
