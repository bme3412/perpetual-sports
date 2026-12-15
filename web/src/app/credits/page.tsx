import type { Metadata } from "next";
import { Credits } from "./Credits";

export const metadata: Metadata = { title: "Photo credits — Perpetual Sports" };

export default function Page() {
  return <Credits />;
}
