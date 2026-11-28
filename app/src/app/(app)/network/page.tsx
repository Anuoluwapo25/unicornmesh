"use client";

import Link from "next/link";
import { Network } from "lucide-react";
import { useMemo, useState } from "react";
import { splitAmount } from "@unicornmesh/sdk";
import { useProtocol, type Protocol } from "@/lib/data";
import { colorFor, repoName, short, usd } from "@/lib/format";
import { Badge, Card, CardHeader, Empty, PageHeader, Skeleton } from "@/components/ui";

type Col = 0 | 1 | 2;
interface Node { id: string; col: Col; label: string; sub: string; value: bigint; paid: bigint; color: string }
interface Link_ { from: string; to: string; value: bigint; paid: bigint; color: string }

/** Funders → funded projects → dependencies, weighted by committed USDC. */
function buildGraph(p: Protocol) {
  const nodes = new Map<string, Node>();
  const links = new Map<string, Link_>();
  const nameOf = (w: string, fallback: string) => p.projects.find((x) => x.owner.toBase58() === w)?.name ?? fallback;
  const node = (id: string, col: Col, label: string, sub: string, color: string) => {
    if (!nodes.has(id)) nodes.set(id, { id, col, label, sub, value: 0n, paid: 0n, color });
    return nodes.get(id)!;
  };
  const link = (from: string, to: string, v: bigint, paid: bigint, color: string) => {
    const k = `${from}>${to}`;
    const l = links.get(k) ?? { from, to, value: 0n, paid: 0n, color };
    l.value += v;
    l.paid += paid;
    links.set(k, l);
  };
  let depColor = 1;
  for (const g of p.grants) {
    if (g.status === "draft" || (g.status === "cancelled" && g.totalReleased === 0n)) continue;
    const f = `f:${g.authority.toBase58()}`;
    const pr = `p:${g.project.toBase58()}`;
    node(f, 0, `Funder ${short(g.authority)}`, "funder", "#8a8c99");
    node(pr, 1, nameOf(g.project.toBase58(), g.name), repoName(g.repoUrl) || short(g.project), colorFor(0));
    const committed = g.totalAllocated - g.totalForfeited;
    link(f, pr, committed, g.totalReleased, "#0e9f6e");
    for (const m of p.milestones.filter((m) => m.grant.equals(g.address) && m.status !== "rejected")) {
      const d = p.distributions.find((d) => d.milestone.equals(m.address));
      if (!d) continue;
      const shares = splitAmount(m.amount, d.recipients);
      d.recipients.forEach((r, i) => {
        if (r.role === "project") return;
        const id = `d:${r.wallet.toBase58()}`;
        if (!nodes.has(id)) node(id, 2, nameOf(r.wallet.toBase58(), r.label), repoName(r.repoUrl) || short(r.wallet), colorFor(depColor++));
        link(pr, id, shares[i], m.status === "paid" ? shares[i] : 0n, nodes.get(id)!.color);
      });
    }
  }
  for (const l of links.values()) {
    nodes.get(l.to)!.value += l.value;
    nodes.get(l.to)!.paid += l.paid;
    if (nodes.get(l.from)!.col === 0) {
      nodes.get(l.from)!.value += l.value;
      nodes.get(l.from)!.paid += l.paid;
    }
  }
  return { nodes: [...nodes.values()], links: [...links.values()] };
}

export default function NetworkPage() {
  const { data, isLoading } = useProtocol();
  const graph = useMemo(() => (data ? buildGraph(data) : null), [data]);
  const [hover, setHover] = useState<string | null>(null);

  const deps = graph?.nodes.filter((n) => n.col === 2).sort((a, b) => Number(b.value - a.value)) ?? [];

  return (
    <>
      <PageHeader
        eyebrow="Dependency network"
        title={<>Who funds <em>whom.</em></>}
        body="Funders on the left, funded projects in the middle, and the upstream dependencies those projects pay on the right. Thicker lines mean more money. Dotted lines are committed but not yet fully paid."
      />
      {isLoading || !graph ? (
        <Skeleton className="h-[520px] rounded-2xl" />
      ) : graph.links.length === 0 ? (
        <Card>
          <Empty icon={<Network className="size-5" />} title="The network is empty" body="Fund a grant with registered dependencies and it will appear here." />
        </Card>
      ) : (
        <div className="space-y-6">
          <Card className="overflow-hidden">
            <div className="grid grid-cols-3 border-b border-line px-5 py-3 text-[11px] font-medium uppercase tracking-[0.08em] text-fg-3">
              <span>Funders</span>
              <span className="text-center">Funded projects</span>
              <span className="text-right">Dependencies</span>
            </div>
            <div className="overflow-x-auto p-4 sm:p-6">
              <Sankey graph={graph} hover={hover} setHover={setHover} />
            </div>
          </Card>
          <Card>
            <CardHeader title="Most-funded dependencies" hint="Upstream projects receiving a share of other projects' grants" />
            <ul className="divide-y divide-line">
              {deps.map((d) => (
                <li key={d.id} className="flex items-center gap-3 px-5 py-3" onMouseEnter={() => setHover(d.id)} onMouseLeave={() => setHover(null)}>
                  <span className="size-2.5 rounded-full" style={{ background: d.color }} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium">{d.label}</div>
                    <div className="truncate font-mono text-[11px] text-fg-3">{d.sub}</div>
                  </div>
                  <Badge tone="violet">{graph.links.filter((l) => l.to === d.id).length} upstream link{graph.links.filter((l) => l.to === d.id).length > 1 ? "s" : ""}</Badge>
                  <div className="w-36 text-right">
                    <div className="tabular text-sm font-medium">{usd(d.value)} USDC</div>
                    <div className="tabular text-[11px] text-accent-fg">{usd(d.paid)} paid</div>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <p className="text-xs text-fg-3">
            Only explicitly registered dependencies are shown. UnicornMesh never infers or pays dependencies automatically from a repository&apos;s manifest. See <Link className="underline" href="/grants">grants</Link> for per-milestone detail.
          </p>
        </div>
      )}
    </>
  );
}

function Sankey({ graph, hover, setHover }: { graph: { nodes: Node[]; links: Link_[] }; hover: string | null; setHover: (s: string | null) => void }) {
  const W = 1000;
  const nodeW = 210;
  const gap = 14;
  const minH = 46;
  const cols: Node[][] = [0, 1, 2].map((c) => graph.nodes.filter((n) => n.col === c).sort((a, b) => Number(b.value - a.value)));
  const maxVal = Math.max(...graph.nodes.map((n) => Number(n.value)), 1);
  const colTotal = Math.max(...cols.map((c) => c.reduce((a, n) => a + Number(n.value), 0)), 1);
  const scale = 240 / colTotal;
  const heightOf = (n: Node) => Math.max(minH, Number(n.value) * scale);
  const H = Math.max(...cols.map((c) => c.reduce((a, n) => a + heightOf(n) + gap, 0)), 240);
  const xOf = (c: number) => (c === 0 ? 0 : c === 1 ? (W - nodeW) / 2 : W - nodeW);

  const pos = new Map<string, { x: number; y: number; h: number; outY: number; inY: number }>();
  cols.forEach((c, ci) => {
    const total = c.reduce((a, n) => a + heightOf(n) + gap, -gap);
    let y = (H - total) / 2;
    c.forEach((n) => {
      const h = heightOf(n);
      pos.set(n.id, { x: xOf(ci), y, h, outY: y + 6, inY: y + 6 });
      y += h + gap;
    });
  });
  void maxVal;

  const bandScale = (v: bigint) => Math.max(2, Number(v) * scale * 0.9);
  const linkEls = graph.links
    .sort((a, b) => Number(b.value - a.value))
    .map((l) => {
      const a = pos.get(l.from)!;
      const b = pos.get(l.to)!;
      const t = Math.min(bandScale(l.value), a.h - 12, b.h - 12);
      const y0 = a.outY;
      a.outY += t;
      const y1 = b.inY;
      b.inY += t;
      const x0 = a.x + nodeW;
      const x1 = b.x;
      const mx = (x0 + x1) / 2;
      const active = !hover || hover === l.from || hover === l.to;
      const paidFrac = l.value > 0n ? Number(l.paid) / Number(l.value) : 0;
      return { l, d: `M${x0},${y0} C${mx},${y0} ${mx},${y1} ${x1},${y1} L${x1},${y1 + t} C${mx},${y1 + t} ${mx},${y0 + t} ${x0},${y0 + t} Z`, active, paidFrac, mid: `M${x0},${y0 + t / 2} C${mx},${y0 + t / 2} ${mx},${y1 + t / 2} ${x1},${y1 + t / 2}` };
    });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[720px]">
      {linkEls.map(({ l, d, active, paidFrac, mid }, i) => (
        <g key={i} style={{ opacity: active ? 1 : 0.15, transition: "opacity .25s" }}>
          <path d={d} fill={l.color} fillOpacity={0.08 + 0.22 * paidFrac} />
          <path d={mid} fill="none" stroke={l.color} strokeOpacity={0.8} strokeWidth={1} strokeDasharray={paidFrac < 1 ? "3 8" : undefined} className={paidFrac < 1 ? "animate-flow" : undefined} />
        </g>
      ))}
      {[...pos.entries()].map(([id, p]) => {
        const n = graph.nodes.find((x) => x.id === id)!;
        const dim = hover && hover !== id && !graph.links.some((l) => (l.from === hover && l.to === id) || (l.to === hover && l.from === id));
        return (
          <g key={id} transform={`translate(${p.x},${p.y})`} onMouseEnter={() => setHover(id)} onMouseLeave={() => setHover(null)} style={{ opacity: dim ? 0.35 : 1, transition: "opacity .25s", cursor: "default" }}>
            <rect width={nodeW} height={p.h} rx={12} style={{ fill: "var(--color-elev)", stroke: hover === id ? n.color : "var(--color-line-2)" }} />
            <rect x={0} y={10} width={3} height={Math.max(8, p.h - 20)} rx={1.5} fill={n.color} />
            <text x={14} y={22} style={{ fill: "var(--color-fg)" }} fontSize="12.5" fontWeight={500}>{n.label.length > 18 ? n.label.slice(0, 17) + "…" : n.label}</text>
            <text x={14} y={38} style={{ fill: "var(--color-fg-3)" }} fontSize="10.5" fontFamily="var(--font-geist-mono)">{n.sub.length > 17 ? n.sub.slice(0, 16) + "…" : n.sub}</text>
            <text x={nodeW - 12} y={22} textAnchor="end" fill={n.color} fontSize="12.5" fontWeight={600} style={{ fontVariantNumeric: "tabular-nums" }}>
              {usd(n.value)}
            </text>
            <text x={nodeW - 12} y={38} textAnchor="end" fontSize="10.5" style={{ fill: "var(--color-fg-3)", fontVariantNumeric: "tabular-nums" }}>
              {n.paid > 0n ? `${usd(n.paid)} paid` : "USDC"}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

