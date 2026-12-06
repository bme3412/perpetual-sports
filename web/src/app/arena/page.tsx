import { Suspense } from "react";
import { Loading } from "@/components/ui";
import { Arena } from "./Arena";
export default function Page() {
  return <Suspense fallback={<Loading what="the arena" />}><Arena /></Suspense>;
}
