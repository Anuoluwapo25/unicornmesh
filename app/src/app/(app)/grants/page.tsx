"use client";

import { Layers, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { GrantStatus } from "@unicornmesh/sdk";
import { useProtocol } from "@/lib/data";
import { GrantCard, GrantCardSkeleton } from "@/components/grant-card";
import { Button, Card, Empty, Input, PageHeader, cx } from "@/components/ui";

const FILTERS: (GrantStatus | "all")[] = ["all", "active", "draft", "completed", "cancelled"];

export default function GrantsPage() {
  const { data, isLoading } = useProtocol();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<GrantStatus | "all">("all");
  const grants = useMemo(() => {
    const s = q.toLowerCase();
    return (data?.grants ?? []).filter(
      (g) =>
        (status === "all" || g.status === status) &&
        (!s || g.name.toLowerCase().includes(s) || g.repoUrl.toLowerCase().includes(s) || g.description.toLowerCase().includes(s)),
    );
  }, [data, q, status]);

  return (
    <>
      <PageHeader
        eyebrow="Grants"
        title="Milestone grants"
        body="Every grant is a Solana account. Amounts, statuses and payouts below are read directly from the program."
        actions={<><Button href="/grants/open" variant="outline">Post an open call</Button><Button href="/grants/new" variant="primary"><Plus className="size-4" /> New grant</Button></>}
      />
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-3" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or repository" className="pl-9" />
        </div>
        <div className="flex gap-1 overflow-x-auto rounded-xl bg-elev-2 p-1 ring-1 ring-line">
          {FILTERS.map((f) => {
            const n = f === "all" ? data?.grants.length : data?.grants.filter((g) => g.status === f).length;
            return (
              <button
                key={f}
                onClick={() => setStatus(f)}
                className={cx("h-8 whitespace-nowrap rounded-lg px-3 text-xs capitalize transition", status === f ? "bg-elev-3 text-fg ring-1 ring-line-2" : "text-fg-3 hover:text-fg")}
              >
                {f} <span className="tabular ml-1 text-fg-3">{n ?? ""}</span>
              </button>
            );
          })}
        </div>
      </div>
      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <GrantCardSkeleton key={i} />)}</div>
      ) : grants.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {grants.map((g) => <GrantCard key={g.address.toBase58()} grant={g} protocol={data!} />)}
        </div>
      ) : (
        <Card>
          <Empty icon={<Layers className="size-5" />} title={q || status !== "all" ? "No grants match" : "No grants yet"} body="Grants you and others create on this cluster will appear here." action={<Button href="/grants/new" variant="primary">Create a grant</Button>} />
        </Card>
      )}
    </>
  );
}
