"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, Plus, X } from "lucide-react";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { Logo } from "./logo";
import { WalletButton } from "./wallet-button";
import { ThemeToggle } from "./theme-toggle";
import { FaucetButton } from "./faucet-button";
import { Button, cx } from "./ui";
import { CLUSTER, PROGRAM_ID, explorerUrl } from "@/lib/config";
import { useProtocol } from "@/lib/data";

const NAV = [
  { href: "/patchbond", label: "PatchBond" },
  { href: "/dashboard", label: "Dashboard" },
  { href: "/grants", label: "Grants" },
  { href: "/projects", label: "Projects" },
  { href: "/network", label: "Network" },
  { href: "/review", label: "Review", badge: true },
  { href: "/recipient", label: "My funding" },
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

function NavLinks({ path, vertical, onNavigate }: { path: string; vertical?: boolean; onNavigate?: () => void }) {
  const reviews = useReviewCount();
  const active = (href: string) =>
    href === "/patchbond" ? path.startsWith("/patchbond") || path.startsWith("/bond/") : href === "/grants" ? path === "/grants" || (path.startsWith("/grants/") && path !== "/grants/new") : path.startsWith(href);
  return (
    <nav className={cx(vertical ? "flex flex-col gap-1" : "flex items-center gap-1")}>
      {NAV.map((n) => (
        <Link
          key={n.href}
          href={n.href}
          onClick={onNavigate}
          className={cx(
            "relative flex items-center gap-1.5 rounded-full font-medium transition-all duration-150",
            vertical ? "px-4 py-3 text-[15px]" : "px-3.5 py-2 text-[13.5px]",
            active(n.href)
              ? "bg-accent-soft text-accent-fg"
              : "text-fg-2 hover:bg-fg/[0.05] hover:text-fg",
          )}
        >
          {n.label}
          {n.badge && reviews > 0 && (
            <span className="tabular grid h-5 min-w-5 place-items-center rounded-full bg-warn px-1.5 text-[11px] font-semibold text-bg">{reviews}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}

function NavWithPath(props: { vertical?: boolean; onNavigate?: () => void }) {
  return <NavLinks {...props} path={usePathname()} />;
}

function Nav(props: { vertical?: boolean; onNavigate?: () => void }) {
  return (
    <Suspense fallback={<NavLinks {...props} path="" />}>
      <NavWithPath {...props} />
    </Suspense>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div className="flex min-h-dvh flex-col">
      <header
        className={cx(
          "sticky top-0 z-40 transition-all duration-300",
          scrolled ? "border-b border-line bg-bg/80 backdrop-blur-xl" : "border-b border-transparent",
        )}
      >
        <div className="mx-auto flex h-[68px] max-w-[1280px] items-center gap-6 px-5 sm:px-8">
          <Link href="/" aria-label="UnicornMesh home">
            <Logo />
          </Link>
          <div className="hidden flex-1 justify-center lg:flex">
            <Nav />
          </div>
          <div className="ml-auto flex items-center gap-2 lg:ml-0">
            <div className="hidden md:block">
              <FaucetButton />
            </div>
            <span className="hidden sm:block">
              <Button href="/grants/new" variant="outline" size="sm" className="h-10">
                <Plus className="size-4" /> New grant
              </Button>
            </span>
            <ThemeToggle />
            <WalletButton />
            <button className="grid size-10 place-items-center rounded-full ring-1 ring-line-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
              <Menu className="size-5" />
            </button>
          </div>
        </div>
      </header>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <div className="card-raised absolute inset-x-3 top-3 rounded-3xl p-4 animate-fade-up">
            <div className="mb-3 flex items-center justify-between px-2">
              <Logo />
              <button onClick={() => setOpen(false)} aria-label="Close menu" className="grid size-10 place-items-center rounded-full ring-1 ring-line-2">
                <X className="size-5" />
              </button>
            </div>
            <Nav vertical onNavigate={() => setOpen(false)} />
            <div className="mt-3 grid gap-2 border-t border-line pt-4">
              <Button href="/grants/new" variant="primary" size="lg" onClick={() => setOpen(false)}>
                <Plus className="size-4" /> Start a grant
              </Button>
              <div className="flex justify-center">
                <FaucetButton />
              </div>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1">{children}</main>

      <footer className="mt-24 border-t border-line">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-6 px-5 py-10 sm:px-8 md:flex-row md:items-center md:justify-between">
          <div>
            <Logo />
            <p className="mt-2 max-w-sm text-[13px] leading-relaxed text-fg-3">Milestone grants for open source, and refundable bonds that keep fake pull requests out. Built on Solana.</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-fg-2">
            <Link href="/patchbond" className="hover:text-fg">PatchBond</Link>
            <Link href="/grants" className="hover:text-fg">Grants</Link>
            <Link href="/projects" className="hover:text-fg">Projects</Link>
            <Link href="/network" className="hover:text-fg">Network</Link>
            <a href={explorerUrl("address", PROGRAM_ID.toBase58())} target="_blank" rel="noreferrer" className="flex items-center gap-2 hover:text-fg">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-60" />
                <span className="relative inline-flex size-2 rounded-full bg-accent" />
              </span>
              Live on Solana {CLUSTER === "mainnet-beta" ? "" : CLUSTER === "localnet" ? "Localnet" : "Devnet"}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}

/** Standard page container for app pages. */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("mx-auto max-w-[1280px] px-5 pt-8 sm:px-8 sm:pt-12", className)}>{children}</div>;
}
