import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { RosterLab } from "./RosterLab";

export const metadata: Metadata = { title: "Roster Lab — Perpetual Sports" };

export default function LabPage() {
  return (
    <Suspense fallback={<Loading what="the lab" />}>
      <RosterLab />
    </Suspense>
  );
}
