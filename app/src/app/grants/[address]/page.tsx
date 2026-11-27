import { Suspense } from "react";
import GrantClient from "./grant-client";

export default function GrantPage() {
  return (
    <Suspense fallback={<div className="skeleton h-40 rounded-2xl" />}>
      <GrantClient />
    </Suspense>
  );
}
