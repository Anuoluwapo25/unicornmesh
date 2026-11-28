"use client";

import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Check,
  Eye,
  FolderGit2,
  HandCoins,
  Layers,
  Lock,
  Network,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { useProtocol } from "@/lib/data";
import { colorFor, timeAgo, usd } from "@/lib/format";
import { FlowGraph } from "@/components/flow";
import { Button, cx } from "@/components/ui";

const EXAMPLE = [
  { wallet: new PublicKey("11111111111111111111111111111112"), bps: 6000, role: "project" as const, label: "Your project", repoUrl: "" },
  { wallet: new PublicKey("SysvarC1ock11111111111111111111111111111111"), bps: 2500, role: "dependency" as const, label: "Library you use", repoUrl: "" },
  { wallet: new PublicKey("SysvarRent111111111111111111111111111111111"), bps: 1500, role: "dependency" as const, label: "Tool you rely on", repoUrl: "" },
];

export default function Landing() {
  const { data } = useProtocol();
  const grants = data?.grants ?? [];
  const funded = grants.reduce((a, g) => a + g.totalDeposited, 0n);
  const paid = grants.reduce((a, g) => a + g.totalReleased, 0n);
  const deps = new Set(data?.distributions.flatMap((d) => d.recipients.filter((r) => r.role !== "project").map((r) => r.wallet.toBase58())) ?? []);
  const latest = data?.records[0];
  const latestDist = latest && data?.distributions.find((d) => d.milestone.equals(latest.milestone));

  return (
    <div className="overflow-x-clip">

      {/* ─── Hero ─── */}
      <section className="grain relative -mt-[68px] overflow-hidden pt-[68px]">
        {/* Background glows — intentional, editorial, NOT gradient soup */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div
            className="glow animate-float"
            style={{
              width: 700, height: 700,
              left: "-12%", top: "-20%",
              background: "radial-gradient(ellipse, rgb(124 58 237 / 0.18) 0%, transparent 70%)",
            }}
          />
          <div
            className="glow animate-float"
            style={{
              width: 500, height: 500,
              right: "-8%", top: "5%",
              background: "radial-gradient(ellipse, rgb(99 102 241 / 0.12) 0%, transparent 70%)",
              animationDelay: "-4s",
            }}
          />
          <div
            className="glow animate-float"
            style={{
              width: 400, height: 400,
              left: "35%", bottom: "-10%",
              background: "radial-gradient(ellipse, rgb(167 139 250 / 0.08) 0%, transparent 70%)",
              animationDelay: "-8s",
            }}
          />
        </div>

        {/* Grid pattern overlay */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage: `linear-gradient(rgb(255 255 255 / 0.025) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255 / 0.025) 1px, transparent 1px)`,
            backgroundSize: "80px 80px",
            maskImage: "radial-gradient(ellipse 80% 60% at 50% 0%, black 40%, transparent 100%)",
          }}
        />

        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-64 bg-gradient-to-b from-transparent to-bg" />

        <div className="relative mx-auto max-w-[1280px] px-5 pb-24 pt-20 text-center sm:px-8 sm:pt-32">

          {/* Pill badge */}
          <div className="animate-fade-up inline-flex items-center gap-2 rounded-full border border-accent/20 bg-accent-soft px-4 py-2 text-[12.5px] font-medium text-accent">
            <Zap className="size-3.5 fill-current" />
            Grants on Solana — transparent, automatic, on-chain
          </div>

          {/* Headline */}
          <h1
            className="animate-fade-up mx-auto mt-8 max-w-5xl text-[48px] font-bold leading-[0.95] tracking-[-0.055em] [text-wrap:balance] [animation-delay:80ms] sm:text-[80px] lg:text-[100px]"
            style={{ color: "#f2f2f8" }}
          >
            Fund the work,{" "}
            <span
              style={{
                background: "linear-gradient(135deg, #a78bfa 0%, #7c3aed 50%, #6366f1 100%)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                backgroundClip: "text",
              }}
            >
              and the code
            </span>{" "}
            it stands on.
          </h1>

          <p className="animate-fade-up mx-auto mt-7 max-w-2xl text-[18px] leading-[1.65] text-fg-2 [animation-delay:160ms] sm:text-[20px]">
            UnicornMesh pays open-source projects as they hit milestones, and automatically shares every payment with the libraries and tools their work depends on.
          </p>

          <div className="animate-fade-up mt-10 flex flex-col items-center justify-center gap-3 [animation-delay:240ms] sm:flex-row">
            <Button href="/grants/new" variant="accent" size="lg" className="w-full sm:w-auto">
              Start a grant <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
            </Button>
            <Button href="/projects" variant="secondary" size="lg" className="w-full sm:w-auto">
              <FolderGit2 className="size-4" /> List your project
            </Button>
          </div>
          <p className="animate-fade-up mt-5 text-[12.5px] text-fg-3 [animation-delay:300ms]">No sign-up. Connect any Solana wallet. Every payment is public.</p>

          {/* Product visual */}
          <div className="animate-fade-up relative mx-auto mt-20 max-w-4xl [animation-delay:380ms]">
            {/* Floating badge: Milestone approved */}
            <div className="absolute -left-8 top-[42%] z-10 hidden rotate-[-3deg] items-center gap-2.5 rounded-2xl border border-line-2 bg-elev-2 px-4 py-3 text-left shadow-2xl md:flex">
              <span className="grid size-9 place-items-center rounded-xl bg-accent-soft">
                <BadgeCheck className="size-5 text-accent" />
              </span>
              <div>
                <div className="text-[13px] font-semibold text-fg">Milestone approved</div>
                <div className="text-[11.5px] text-fg-3">Everyone paid in one step</div>
              </div>
            </div>
            {/* Floating badge: Payment */}
            <div className="absolute -right-6 bottom-10 z-10 hidden rotate-[2.5deg] items-center gap-2.5 rounded-2xl border border-accent/20 bg-accent/10 px-4 py-3 text-left shadow-2xl backdrop-blur md:flex">
              <span className="grid size-9 place-items-center rounded-xl bg-accent/20">
                <HandCoins className="size-5 text-accent" />
              </span>
              <div>
                <div className="tabular text-[13px] font-semibold text-fg">+{latest ? usd(latest.amounts[1] ?? 0n) : "100"} USDC</div>
                <div className="text-[11.5px] text-fg-3">to an upstream library</div>
              </div>
            </div>

            {/* Main card */}
            <div
              className="rounded-[28px] p-5 shadow-[0_40px_120px_-30px_rgb(124_58_237/0.25)] ring-1 ring-white/[0.06] sm:p-10"
              style={{ background: "linear-gradient(145deg, #111118 0%, #0d0d14 100%)" }}
            >
              <div className="mb-6 flex items-center justify-between text-left">
                <div>
                  <div className="eyebrow">{latest ? "Latest real payout" : "How a payout splits"}</div>
                  <div className="mt-2 text-[18px] font-semibold tracking-tight text-fg">
                    {latest ? grants.find((g) => g.address.equals(latest.grant))?.name : "A 400 USDC milestone, approved"}
                  </div>
                </div>
                {latest && (
                  <Link href={`/grants/${latest.grant.toBase58()}`} className="hidden items-center gap-1 text-[13px] font-medium text-accent hover:text-fg transition sm:flex">
                    See grant <ArrowUpRight className="size-3.5" />
                  </Link>
                )}
              </div>
              <FlowGraph
                amount={latest ? latest.total : 400_000_000n}
                recipients={latestDist ? latestDist.recipients : EXAMPLE}
                sourceLabel={latest ? `Milestone ${latest.milestoneIndex + 1}` : "Milestone 1"}
                sourceSub={latest ? `Paid ${timeAgo(latest.executedAt)}` : "Approved"}
                state={latest ? "paid" : "preview"}
              />
            </div>
          </div>
        </div>
      </section>

      {/* ─── Live numbers ─── */}
      <section className="mx-auto max-w-[1280px] px-5 sm:px-8">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[24px] bg-line ring-1 ring-line lg:grid-cols-4">
          {[
            { k: "Committed to open source", v: `${usd(funded, true)}`, u: "USDC" },
            { k: "Paid out to maintainers", v: `${usd(paid, true)}`, u: "USDC" },
            { k: "Projects funded", v: String(new Set(grants.map((g) => g.project.toBase58())).size) },
            { k: "Dependencies supported", v: String(deps.size) },
          ].map((s) => (
            <div key={s.k} className="bg-elev p-6 sm:p-8">
              <div className="tabular text-[36px] font-bold tracking-[-0.04em] text-fg sm:text-[46px]">
                {data ? s.v : "—"}
                {s.u && <span className="ml-2 text-[14px] font-medium text-fg-3">{s.u}</span>}
              </div>
              <div className="mt-1.5 text-[13px] text-fg-3">{s.k}</div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-center text-[11.5px] text-fg-3">Live figures, read directly from the blockchain.</p>
      </section>

      {/* ─── How it works ─── */}
      <section className="mx-auto max-w-[1280px] px-5 pt-32 sm:px-8">
        <div className="max-w-2xl">
          <div className="eyebrow">How it works</div>
          <h2 className="mt-4 text-[40px] font-bold leading-[1.03] tracking-[-0.04em] text-fg sm:text-[56px]">
            Three steps.{" "}
            <span style={{ color: "#a78bfa" }}>No middlemen.</span>
          </h2>
        </div>
        <div className="mt-14 grid gap-4 md:grid-cols-3">
          {[
            { n: "01", icon: Layers, t: "Set milestones", b: "A funder sets aside USDC for a project and splits it into milestones, such as \u201cship v1\u201d or \u201cpublish the docs\u201d." },
            { n: "02", icon: Network, t: "Name the dependencies", b: "Decide what share of each payment goes to the libraries and tools the project is built on. Everyone sees the split up front." },
            { n: "03", icon: HandCoins, t: "Approve and everyone is paid", b: "When the work is done, the funder approves it. The project and every dependency are paid instantly, in one step." },
          ].map((s) => (
            <div
              key={s.n}
              className="group relative overflow-hidden rounded-[24px] border border-line p-8 transition-all duration-300 hover:-translate-y-1 hover:border-accent/30 hover:shadow-[0_20px_60px_-20px_rgb(124_58_237/0.2)]"
              style={{ background: "linear-gradient(145deg, #111118, #0d0d14)" }}
            >
              <div className="flex items-center justify-between">
                <span className="grid size-11 place-items-center rounded-2xl bg-accent-soft ring-1 ring-accent/20 transition group-hover:bg-accent/20">
                  <s.icon className="size-5 text-accent" />
                </span>
                <span className="text-[52px] font-black leading-none tracking-[-0.06em] text-white/[0.04]">{s.n}</span>
              </div>
              <h3 className="mt-10 text-[20px] font-bold tracking-tight text-fg">{s.t}</h3>
              <p className="mt-3 text-[14px] leading-relaxed text-fg-2">{s.b}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ─── Audiences ─── */}
      <section className="mx-auto max-w-[1280px] px-5 pt-32 sm:px-8">
        <div className="grid gap-4 lg:grid-cols-2">
          {/* For funders — dark card */}
          <div
            className="relative overflow-hidden rounded-[28px] p-8 sm:p-12"
            style={{ background: "linear-gradient(145deg, #111118 0%, #0a0a14 100%)", border: "1px solid rgb(124 58 237 / 0.2)" }}
          >
            <div
              className="pointer-events-none absolute -right-20 -top-20 size-80 rounded-full"
              style={{ background: "radial-gradient(ellipse, rgb(124 58 237 / 0.2) 0%, transparent 70%)" }}
            />
            <div className="eyebrow">For funders</div>
            <h3 className="mt-4 text-[32px] font-bold leading-[1.08] tracking-[-0.035em] text-fg sm:text-[40px]">
              Pay for results,{" "}
              <span style={{ color: "#a78bfa" }}>not promises.</span>
            </h3>
            <ul className="mt-8 space-y-4 text-[14px] text-fg-2">
              {[
                "Money is only released when you approve a milestone",
                "Your grant automatically supports the wider ecosystem",
                "Get back anything not spent, at any time",
                "Every payment is public and verifiable",
              ].map((t) => (
                <li key={t} className="flex gap-3">
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-accent-soft">
                    <Check className="size-3 text-accent" />
                  </span>
                  {t}
                </li>
              ))}
            </ul>
            <Button href="/grants/new" variant="accent" size="lg" className="mt-10">
              Start a grant <ArrowRight className="size-4" />
            </Button>
          </div>

          {/* For maintainers — lighter tinted card */}
          <div
            className="relative overflow-hidden rounded-[28px] p-8 sm:p-12"
            style={{ background: "linear-gradient(145deg, #100f1e 0%, #0a0a16 100%)", border: "1px solid rgb(99 102 241 / 0.15)" }}
          >
            <div
              className="pointer-events-none absolute -bottom-20 -right-20 size-80 rounded-full"
              style={{ background: "radial-gradient(ellipse, rgb(99 102 241 / 0.15) 0%, transparent 70%)" }}
            />
            <div className="eyebrow" style={{ color: "#818cf8" }}>For maintainers</div>
            <h3 className="mt-4 text-[32px] font-bold leading-[1.08] tracking-[-0.035em] text-fg sm:text-[40px]">
              Get paid when{" "}
              <span style={{ color: "#818cf8" }}>others build on you.</span>
            </h3>
            <ul className="mt-8 space-y-4 text-[14px] text-fg-2">
              {[
                "List your project once, with your repository and licence",
                "Projects that use your code can share their grants with you",
                "Payments land straight in your wallet, no invoices",
                "See every allocation and payment in one place",
              ].map((t) => (
                <li key={t} className="flex gap-3">
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full" style={{ background: "rgb(99 102 241 / 0.15)" }}>
                    <Check className="size-3" style={{ color: "#818cf8" }} />
                  </span>
                  {t}
                </li>
              ))}
            </ul>
            <Button href="/projects" variant="accent" size="lg" className="mt-10" style={{ background: "#4f46e5" }}>
              List your project <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      </section>

      {/* ─── Trust ─── */}
      <section className="mx-auto max-w-[1280px] px-5 pt-32 sm:px-8">
        <div className="grid gap-16 lg:grid-cols-[1fr_1.1fr] lg:items-start">
          <div>
            <div className="eyebrow">Built to be trusted</div>
            <h2 className="mt-4 text-[38px] font-bold leading-[1.05] tracking-[-0.04em] text-fg sm:text-[50px]">
              The rules are set{" "}
              <span style={{ color: "#a78bfa" }}>before</span>{" "}
              any money moves.
            </h2>
            <div className="mt-12 grid gap-8 sm:grid-cols-2">
              {[
                { icon: Lock, t: "Held in escrow", b: "Funds sit in a program-controlled account that no person can withdraw from on a whim." },
                { icon: ShieldCheck, t: "Locked splits", b: "Once funded, nobody can change who gets paid or how much." },
                { icon: BadgeCheck, t: "Human approval", b: "A person you choose approves each milestone. No bot or AI can release funds." },
                { icon: Eye, t: "Fully public", b: "Every grant, approval and payment can be checked on Solana Explorer." },
              ].map((f) => (
                <div key={f.t}>
                  <div className="grid size-10 place-items-center rounded-2xl bg-accent-soft ring-1 ring-accent/20">
                    <f.icon className="size-5 text-accent" />
                  </div>
                  <div className="mt-4 text-[16px] font-semibold text-fg">{f.t}</div>
                  <p className="mt-1.5 text-[14px] leading-relaxed text-fg-2">{f.b}</p>
                </div>
              ))}
            </div>
          </div>
          {/* Recent payments card */}
          <div
            className="rounded-[24px] p-6 ring-1 ring-white/[0.06] sm:p-8"
            style={{ background: "linear-gradient(145deg, #111118, #0d0d14)" }}
          >
            <div className="flex items-center justify-between">
              <div className="text-[16px] font-semibold text-fg">Recent payments</div>
              <Link href="/dashboard" className="flex items-center gap-1 text-[12.5px] font-medium text-accent hover:text-fg transition">
                View all <ArrowUpRight className="size-3.5" />
              </Link>
            </div>
            {data?.records.length ? (
              <ul className="mt-4 divide-y divide-line">
                {data.records.slice(0, 5).map((r) => {
                  const g = grants.find((g) => g.address.equals(r.grant));
                  const d = data.distributions.find((d) => d.milestone.equals(r.milestone));
                  return (
                    <li key={r.address.toBase58()}>
                      <Link href={`/grants/${r.grant.toBase58()}`} className="flex items-center gap-4 py-4 transition-opacity hover:opacity-70">
                        <div className="flex -space-x-2">
                          {r.amounts.slice(0, 3).map((_, i) => (
                            <span key={i} className="size-8 rounded-full ring-2 ring-elev" style={{ background: colorFor(i) }} />
                          ))}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14px] font-medium text-fg">{g?.name}</div>
                          <div className="truncate text-[12.5px] text-fg-3">
                            Split between {d?.recipients.map((x) => x.label).join(", ")}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="tabular text-[14px] font-bold text-accent">{usd(r.total)}</div>
                          <div className="text-[11.5px] text-fg-3">{timeAgo(r.executedAt)}</div>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-6 rounded-2xl border border-line bg-elev-2 p-6 text-center text-[13.5px] text-fg-3">Payments will appear here as soon as the first milestone is approved.</p>
            )}
          </div>
        </div>
      </section>

      {/* ─── CTA ─── */}
      <section className="mx-auto max-w-[1280px] px-5 pb-4 pt-32 sm:px-8">
        <div
          className="grain relative overflow-hidden rounded-[36px] px-6 py-20 text-center sm:py-28"
          style={{
            background: "linear-gradient(145deg, #0f0a1e 0%, #0a0a14 50%, #0d0a1a 100%)",
            border: "1px solid rgb(124 58 237 / 0.2)",
          }}
        >
          <div
            className="pointer-events-none absolute left-1/2 top-0 h-96 w-[800px] -translate-x-1/2 rounded-full"
            style={{ background: "radial-gradient(ellipse, rgb(124 58 237 / 0.22) 0%, transparent 65%)" }}
          />
          <div className="eyebrow relative">The future of open-source funding</div>
          <h2 className="relative mx-auto mt-5 max-w-3xl text-[38px] font-bold leading-[1.05] tracking-[-0.04em] text-fg sm:text-[58px]">
            Open source runs the world.{" "}
            <span
              style={{
                background: "linear-gradient(135deg, #c4b5fd 0%, #7c3aed 100%)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                backgroundClip: "text",
              }}
            >
              Let's fund it properly.
            </span>
          </h2>
          <div className="relative mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button href="/grants/new" variant="accent" size="lg" className="w-full sm:w-auto">
              Start a grant <ArrowRight className="size-4" />
            </Button>
            <Button href="/grants" size="lg" variant="outline" className="w-full border-white/10 text-fg-2 hover:bg-white/[0.04] hover:text-fg sm:w-auto">
              Browse grants
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
