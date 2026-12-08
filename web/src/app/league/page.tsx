import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { League } from "./League";

export const metadata: Metadata = { title: "The All-Time League — The Roster Almanac" };

export default function Page() {
  return <Suspense fallback={<Loading what="the league" />}><League /></Suspense>;
}
