import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { TimeMachine } from "./TimeMachine";
export default function Page() {
  return <Suspense fallback={<Loading what="the time machine" />}><TimeMachine /></Suspense>;
}
