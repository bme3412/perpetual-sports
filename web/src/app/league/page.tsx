import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { League } from "./League";

export const metadata: Metadata = { title: "The Daily Cup — Perpetual Sports" };

export default function Page() {
  return <Suspense fallback={<Loading what="the cup" />}><League /></Suspense>;
}
