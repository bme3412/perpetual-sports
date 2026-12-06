import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { RosterLab } from "./RosterLab";

export default function LabPage() {
  return (
    <Suspense fallback={<Loading what="the lab" />}>
      <RosterLab />
    </Suspense>
  );
}
