"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardCheck, FolderGit2, Gauge, Layers, Menu, Network, PlusCircle, Wallet2, X } from "lucide-react";
import { Suspense, useState, type ReactNode } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { LogoMark } from "./logo";
import { WalletButton } from "./wallet-button";
import { FaucetButton } from "./faucet-button";
import { cx } from "./ui";
import { CLUSTER, PROGRAM_ID, explorerUrl } from "@/lib/config";
import { useProtocol } from "@/lib/data";
import { short } from "@/lib/format";

const NAV = [
  {
    group: "Overview",
    items: [
      { href: "/", label: "Dashboard", icon: Gauge },
      { href: "/grants", label: "Grants", icon: Layers },
      { href: "/network", label: "Dependency network", icon: Network },
    ],
  },
  {
    group: "Workflows",
    items: [
      { href: "/grants/new", label: "Create grant", icon: PlusCircle },
      { href: "/review", label: "Milestone review", icon: ClipboardCheck, badge: "review" as const },
      { href: "/recipient", label: "My funding", icon: Wallet2 },
    ],
  },
  { group: "Ecosystem", items: [{ href: "/projects", label: "Projects", icon: FolderGit2 }] },
];

function useReviewCount() {
  const { publicKey } = useWallet();
  const { data } = useProtocol();
  if (!data || !publicKey) return 0;
  return data.milestones.filter((m) => {
    const g = data.grants.find((g) => g.address.equals(m.grant));
    return m.status === "submitted" && g?.approver.equals(publicKey) && g.status === "active";
  }).length;
}

function Nav(props: { onNavigate?: () => void }) {
  return (
    <Suspense fallback={<NavLinks {...props} path="" />}>
      <NavWithPath {...props} />
    </Suspense>
  );
}

function NavWithPath(props: { onNavigate?: () => void }) {
  return <NavLinks {...props} path={usePathname()} />;
}

function NavLinks({ onNavigate, path }: { onNavigate?: () => void; path: string }) {
  const reviews = useReviewCount();
  const isActive = (href: string) =>
    href === "/" ? path === "/" : href === "/grants" ? path === "/grants" || (path.startsWith("/grants/") && path !== "/grants/new") : path.startsWith(href);
  return (
    <nav className="space-y-6">
      {NAV.map((g) => (
        <div key={g.group}>
          <div className="mb-1.5 px-3 text-[11px] font-medium uppercase tracking-[0.08em] text-fg-3/80">{g.group}</div>
          <div className="space-y-0.5">
            {g.items.map((it) => {
              const active = isActive(it.href);
              const Icon = it.icon;
              return (
                <Link
                  key={it.href}
                  href={it.href}
                  onClick={onNavigate}
                  className={cx(
                    "group relative flex h-9 items-center gap-2.5 rounded-lg px-3 text-[13px] transition",
                    active ? "bg-white/[0.06] text-fg" : "text-fg-2 hover:bg-white/[0.03] hover:text-fg",
                  )}
                >
                  {active && <span className="absolute -left-3 top-2 h-5 w-[3px] rounded-r bg-accent" />}
                  <Icon className={cx("size-4", active ? "text-accent" : "text-fg-3 group-hover:text-fg-2")} />
                  <span className="flex-1">{it.label}</span>
                  {"badge" in it && reviews > 0 && (
                    <span className="tabular grid h-5 min-w-5 place-items-center rounded-full bg-warn/15 px-1.5 text-[11px] font-medium text-warn">{reviews}</span>
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

function NetworkPill() {
  return (
    <a
      href={explorerUrl("address", PROGRAM_ID.toBase58())}
      target="_blank"
      rel="noreferrer"
      className="block rounded-xl bg-white/[0.025] p-3 ring-1 ring-line transition hover:ring-line-2"
    >
      <div className="flex items-center gap-2 text-xs text-fg-2">
        <span className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-60" />
          <span className="relative inline-flex size-2 rounded-full bg-accent" />
        </span>
        Solana {CLUSTER === "mainnet-beta" ? "Mainnet" : CLUSTER === "localnet" ? "Localnet" : "Devnet"}
      </div>
      <div className="mt-1.5 font-mono text-[11px] text-fg-3">Program {short(PROGRAM_ID, 5)}</div>
    </a>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-dvh">
      <div className="ambient pointer-events-none fixed inset-x-0 top-0 h-[480px]" />
      {/* Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col border-r border-line bg-bg/80 px-4 py-5 backdrop-blur-xl lg:flex">
        <Link href="/" className="mb-8 flex items-center gap-2.5 px-2">
          <LogoMark />
          <div>
            <div className="text-[15px] font-semibold tracking-tight">GrantMesh</div>
            <div className="text-[11px] text-fg-3">Open-source funding protocol</div>
          </div>
        </Link>
        <Nav />
        <div className="mt-auto">
          <NetworkPill />
        </div>
      </aside>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/70" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 flex-col border-r border-line bg-bg px-4 py-5 animate-fade-up">
            <div className="mb-8 flex items-center justify-between px-2">
              <div className="flex items-center gap-2.5">
                <LogoMark />
                <span className="font-semibold">GrantMesh</span>
              </div>
              <button onClick={() => setOpen(false)} aria-label="Close menu">
                <X className="size-5 text-fg-3" />
              </button>
            </div>
            <Nav onNavigate={() => setOpen(false)} />
            <div className="mt-auto">
              <NetworkPill />
            </div>
          </div>
        </div>
      )}

      <div className="relative lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-bg/70 px-4 backdrop-blur-xl sm:px-8">
          <button className="lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="size-5 text-fg-2" />
          </button>
          <Link href="/" className="flex items-center gap-2 lg:hidden">
            <LogoMark className="size-6" />
            <span className="text-sm font-semibold">GrantMesh</span>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <FaucetButton />
            <WalletButton />
          </div>
        </header>
        <main className="relative mx-auto max-w-[1240px] px-4 pb-24 pt-8 sm:px-8 sm:pt-10">{children}</main>
      </div>
    </div>
  );
}
