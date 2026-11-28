import { Suspense } from "react";
import BondClient from "./bond-client";

export default function BondPage() {
  return (
    <Suspense fallback={<div className="skeleton h-40 rounded-2xl" />}>
      <BondClient />
    </Suspense>
  );
}
