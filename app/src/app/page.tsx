"use client";

import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Ban,
  CheckCircle2,
  Eye,
  FileSearch,
  GitPullRequest,
  HandCoins,
  Layers,
  Lock,
  Network,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Undo2,
} from "lucide-react";
import type { ReactNode } from "react";
import { useProtocol } from "@/lib/data";
import { PROGRAM_ID, explorerUrl } from "@/lib/config";
import { colorFor, short, timeAgo, usd } from "@/lib/format";
import { FlowGraph } from "@/components/flow";
import { Button, cx } from "@/components/ui";

const EXAMPLE = [
  { wallet: new PublicKey("11111111111111111111111111111112"), bps: 6000, role: "project" as const, label: "Your project", repoUrl: "" },
  { wallet: new PublicKey("SysvarC1ock11111111111111111111111111111111"), bps: 2500, role: "dependency" as const, label: "Library you use", repoUrl: "" },
  { wallet: new PublicKey("SysvarRent111111111111111111111111111111111"), bps: 1500, role: "dependency" as const, label: "Tool you rely on", repoUrl: "" },
];

export default function Landing() {
  const { data, isLoading } = useProtocol();
  const grants = data?.grants ?? [];
  const funded = grants.reduce((a, g) => a + g.totalDeposited, 0n);
  const paid = grants.reduce((a, g) => a + g.totalReleased, 0n);
  const deps = new Set(data?.distributions.flatMap((d) => d.recipients.filter((r) => r.role !== "project").map((r) => r.wallet.toBase58())) ?? []);
  const latest = data?.records[0];
  const latestDist = latest && data?.distributions.find((d) => d.milestone.equals(latest.milestone));

  return (
    <div className="overflow-x-clip">
      {/* ─── Hero ─── */}
      <section className="relative -mt-[68px] pt-[68px]">
        <div className="bg-grid pointer-events-none absolute inset-0" />
        <div className="glow-spot -top-40 left-1/2 h-[520px] w-[900px] -translate-x-1/2" />

        <div className="relative mx-auto grid max-w-[1200px] gap-14 px-5 pb-20 pt-16 sm:px-8 sm:pt-24 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:gap-16">
          <div>
            <a
              href={explorerUrl("address", PROGRAM_ID.toBase58())}
              target="_blank"
              rel="noreferrer"
              className="animate-fade-up inline-flex items-center gap-2 rounded-full bg-elev px-3.5 py-1.5 text-[13px] font-medium text-fg-2 ring-1 ring-line-2 transition hover:text-fg"
            >
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-green opacity-60" />
                <span className="relative inline-flex size-2 rounded-full bg-green" />
              </span>
              Live on Solana · {short(PROGRAM_ID, 4)}
              <ArrowUpRight className="size-3.5" />
            </a>

            <h1 className="animate-fade-up mt-7 text-[44px] font-semibold leading-[1.02] tracking-[-0.045em] text-fg [animation-delay:60ms] [text-wrap:balance] sm:text-[64px]">
              Fund the real work. <span className="text-fg-3">Filter out the fake.</span>
            </h1>

            <p className="animate-fade-up mt-6 max-w-xl text-[18px] leading-[1.6] text-fg-2 [animation-delay:120ms]">
              Open source is drowning in pull requests nobody asked for, many written by AI and claiming fixes they don&apos;t make. UnicornMesh pays maintainers for real milestones, and{" "}
              <strong className="font-semibold text-fg">PatchBond</strong> asks strangers for a small refundable bond. Real work gets every cent back. Slop pays the project.
            </p>

            <div className="animate-fade-up mt-9 flex flex-col gap-3 [animation-delay:180ms] sm:flex-row">
              <Button href="#patchbond" variant="accent" size="lg">
                See how PatchBond works <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
              </Button>
              <Button href="/grants/new" variant="outline" size="lg">
                Start a grant
              </Button>
            </div>
            <p className="animate-fade-up mt-5 text-[13px] text-fg-3 [animation-delay:220ms]">No sign-up. Any Solana wallet. Every decision is public and verifiable.</p>
          </div>

          <div className="animate-fade-up [animation-delay:200ms]">
            <VerdictMock />
          </div>
        </div>
      </section>

      {/* ─── Live numbers ─── */}
      <section className="mx-auto max-w-[1200px] px-5 sm:px-8">
        <div className="card grid grid-cols-2 overflow-hidden rounded-3xl lg:grid-cols-4">
          {[
            { k: "Committed to open source", v: usd(funded, true), u: "USDC" },
            { k: "Paid out to maintainers", v: usd(paid, true), u: "USDC" },
            { k: "Projects funded", v: String(new Set(grants.map((g) => g.project.toBase58())).size) },
            { k: "Dependencies supported", v: String(deps.size) },
          ].map((s, i) => (
            <div key={s.k} className={cx("p-6 sm:p-7", i % 2 === 1 && "border-l border-line", i < 2 && "border-b border-line lg:border-b-0", i === 2 && "lg:border-l lg:border-line")}>
              <div className="text-[13px] text-fg-3">{s.k}</div>
              {isLoading ? (
                <div className="skeleton mt-3 h-9 w-24 rounded-lg" />
              ) : (
                <div className="tabular mt-2 text-[32px] font-semibold tracking-[-0.03em] text-fg">
                  {data ? s.v : "0"}
                  {s.u && <span className="ml-1.5 text-[14px] font-medium text-fg-3">{s.u}</span>}
                </div>
              )}
            </div>
          ))}
        </div>
        <p className="mt-3 text-center text-[12.5px] text-fg-3">Read live from the Solana program, not from a database.</p>
      </section>

      {/* ─── PatchBond ─── */}
      <section id="patchbond" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 pt-28 sm:px-8">
        <SectionHead eyebrow="PatchBond" title="A refundable bond on pull requests nobody asked for." body="Under a dollar on a quiet repository. It costs a real contributor nothing, and makes flooding a repository with slop expensive." />

        <ol className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: GitPullRequest, t: "A stranger opens a PR", b: "The bot asks for a small USDC bond. Members, earlier contributors and assigned issues are exempt. No bond in 24 hours, the PR closes." },
            { icon: FileSearch, t: "Checks look for facts", b: "Failing CI, imports of files that don't exist, calls to functions that exist nowhere in the code. Each finding cites file and line." },
            { icon: Scale, t: "A signed verdict lands on-chain", b: "Pass, Slop or Unsure. The report's fingerprint is stored on Solana, so an edited comment no longer verifies." },
            { icon: HandCoins, t: "Money follows the verdict", b: "Pass or merged: refunded automatically. Slop: the maintainer may forfeit it. Unsure: a human decides." },
          ].map((s, i) => (
            <li key={s.t} className="card relative rounded-3xl p-6">
              <div className="flex items-center justify-between">
                <span className="grid size-10 place-items-center rounded-2xl bg-accent-soft text-accent-fg">
                  <s.icon className="size-5" />
                </span>
                <span className="tabular text-[13px] font-medium text-fg-3">0{i + 1}</span>
              </div>
              <h3 className="mt-6 text-[17px] font-semibold tracking-tight text-fg">{s.t}</h3>
              <p className="mt-2 text-[14.5px] leading-relaxed text-fg-2">{s.b}</p>
            </li>
          ))}
        </ol>

        {/* Who can move money */}
        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1.15fr]">
          <div className="relative flex flex-col overflow-hidden rounded-3xl bg-ink p-8 text-on-ink ring-1 ring-line sm:p-10">
            <div className="glow-spot -right-24 -top-24 size-72 opacity-80" />
            <ShieldCheck className="relative size-7 text-mint" />
            <h3 className="relative mt-6 text-[28px] font-semibold leading-tight tracking-[-0.03em] [text-wrap:balance]">No AI can take anyone&apos;s money.</h3>
            <p className="relative mt-4 text-[15.5px] leading-relaxed text-white/70">
              The bot can only ever give a bond back. Taking one needs the maintainer&apos;s own wallet, a written reason and a verdict, before a deadline. That rule lives in the Solana program, not in a promise.
            </p>
            <p className="relative mt-6 border-t border-white/10 pt-5 text-[13px] text-white/50 lg:mt-auto">When the bot tries to forfeit a bond in our demo, the program rejects it.</p>
          </div>

          <div className="card overflow-hidden rounded-3xl">
            <div className="border-b border-line px-6 py-4 text-[13px] font-medium text-fg-3">Who can move a bond</div>
            <ul className="divide-y divide-line">
              <Rule who="The bot (checker)" can="Records verdicts, refunds after a Pass" cannot="Forfeit, ever" />
              <Rule who="The maintainer" can="Refunds any time; forfeits on Slop or Unsure, with a reason" cannot="Forfeit after the deadline, or before a fresh verdict on a dispute" />
              <Rule who="The contributor" can="Disputes a verdict once, which blocks forfeit until it's reviewed again" />
              <Rule who="Anyone" can="Refunds after a Pass, or once the deadline passes" />
            </ul>
          </div>
        </div>

        {/* Pricing */}
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <Fact icon={<Undo2 className="size-4" />} tone="green" title="Good record, lower bond" body="Every refund lowers your bond on every repository that uses PatchBond, by up to 90%." />
          <Fact icon={<Layers className="size-4" />} tone="warn" title="Flood, and the price climbs" body="Each open bond on a repository raises the price for the next newcomer, so new accounts don't dodge it." />
          <Fact icon={<Ban className="size-4" />} tone="danger" title="Forfeits follow you" body="A forfeited bond doubles your next one, everywhere. Reputation is an on-chain record, not a profile." />
        </div>
      </section>

      {/* ─── Grants ─── */}
      <section className="mx-auto max-w-[1200px] px-5 pt-28 sm:px-8">
        <SectionHead
          eyebrow="Milestone grants"
          title="Fund the work, and the code it stands on."
          body="A funder sets aside USDC in milestones and names the dependencies that share each payment. When a milestone is approved, everyone is paid in one transaction."
        />
        <div className="card mt-12 rounded-[28px] p-5 sm:p-8">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="text-[13px] font-medium text-fg-3">{latest ? "Latest real payout" : "Example: a 400 USDC milestone, approved"}</div>
              <div className="mt-1 text-[18px] font-semibold tracking-tight text-fg">
                {latest ? grants.find((g) => g.address.equals(latest.grant))?.name : "60% to the project, 40% to what it depends on"}
              </div>
            </div>
            {latest && (
              <Link href={`/grants/${latest.grant.toBase58()}`} className="inline-flex items-center gap-1 text-[14px] font-medium text-accent-fg underline-offset-4 hover:underline">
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

        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {[
            { icon: Layers, t: "Set milestones", b: "Set aside USDC for a project, in steps like “ship v1” or “publish the docs”." },
            { icon: Network, t: "Name the dependencies", b: "Choose what share of each payment goes to the libraries the project is built on." },
            { icon: HandCoins, t: "Approve, and everyone is paid", b: "One approval pays the project and every dependency at once, publicly." },
          ].map((s) => (
            <div key={s.t} className="card rounded-3xl p-6">
              <s.icon className="size-5 text-accent-fg" />
              <h3 className="mt-4 text-[16px] font-semibold text-fg">{s.t}</h3>
              <p className="mt-1.5 text-[14.5px] leading-relaxed text-fg-2">{s.b}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ─── Trust ─── */}
      <section className="mx-auto max-w-[1200px] px-5 pt-28 sm:px-8">
        <SectionHead eyebrow="Built to be trusted" title="The rules are set before any money moves." />
        <div className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: Lock, t: "Held in escrow", b: "Grants and bonds sit in accounts controlled by the program. No person can take them out on a whim." },
            { icon: BadgeCheck, t: "Humans decide", b: "A person approves each milestone and each forfeit. Bots and AI can only confirm or give money back." },
            { icon: ShieldAlert, t: "Tamper-evident", b: "Every verdict is signed and its fingerprint is stored on-chain. Edits are caught." },
            { icon: Eye, t: "Fully public", b: "Every grant, bond, verdict and payment can be checked on Solana Explorer." },
          ].map((f) => (
            <div key={f.t}>
              <span className="grid size-10 place-items-center rounded-2xl bg-elev text-accent-fg ring-1 ring-line-2">
                <f.icon className="size-5" />
              </span>
              <div className="mt-4 text-[16px] font-semibold text-fg">{f.t}</div>
              <p className="mt-1.5 text-[14.5px] leading-relaxed text-fg-2">{f.b}</p>
            </div>
          ))}
        </div>

        {data?.records.length ? (
          <div className="card mt-14 rounded-3xl p-6 sm:p-8">
            <div className="flex items-center justify-between">
              <div className="text-[16px] font-semibold text-fg">Recent payments</div>
              <Link href="/dashboard" className="inline-flex items-center gap-1 text-[13.5px] font-medium text-accent-fg underline-offset-4 hover:underline">
                View all <ArrowUpRight className="size-3.5" />
              </Link>
            </div>
            <ul className="mt-3 divide-y divide-line">
              {data.records.slice(0, 4).map((r) => {
                const g = grants.find((g) => g.address.equals(r.grant));
                const d = data.distributions.find((d) => d.milestone.equals(r.milestone));
                return (
                  <li key={r.address.toBase58()}>
                    <Link href={`/grants/${r.grant.toBase58()}`} className="flex items-center gap-4 py-4 transition-opacity hover:opacity-70">
                      <div className="flex -space-x-2">
                        {r.amounts.slice(0, 3).map((_, i) => (
                          <span key={i} className="size-7 rounded-full ring-2 ring-elev" style={{ background: colorFor(i) }} />
                        ))}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14.5px] font-medium text-fg">{g?.name}</div>
                        <div className="truncate text-[13px] text-fg-3">Split between {d?.recipients.map((x) => x.label).join(", ")}</div>
                      </div>
                      <div className="text-right">
                        <div className="tabular text-[14.5px] font-semibold text-green">{usd(r.total)}</div>
                        <div className="text-[12px] text-fg-3">{timeAgo(r.executedAt)}</div>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </section>

      {/* ─── CTA ─── */}
      <section className="mx-auto max-w-[1200px] px-5 pt-28 sm:px-8">
        <div className="relative overflow-hidden rounded-[32px] bg-ink px-6 py-16 text-center text-on-ink ring-1 ring-line sm:py-20">
          <div className="glow-spot left-1/2 top-0 h-80 w-[720px] -translate-x-1/2 -translate-y-1/3" />
          <h2 className="relative mx-auto max-w-2xl text-[34px] font-semibold leading-[1.08] tracking-[-0.04em] [text-wrap:balance] sm:text-[48px]">
            AI should help open source, <span className="text-white/55">not drown it.</span>
          </h2>
          <p className="relative mx-auto mt-5 max-w-lg text-[16px] leading-relaxed text-white/70">Protect your repository with PatchBond, or fund the work and the code it depends on.</p>
          <div className="relative mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button href="/grants/new" size="lg" className="w-full bg-white text-ink ring-0 hover:bg-white/90 sm:w-auto">
              Start a grant <ArrowRight className="size-4" />
            </Button>
            <Button href="/projects" size="lg" variant="ghost" className="w-full text-white/80 hover:bg-white/10 hover:text-white sm:w-auto">
              List your project
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}

function SectionHead({ eyebrow, title, body }: { eyebrow: string; title: string; body?: string }) {
  return (
    <div className="max-w-3xl">
      <div className="eyebrow">{eyebrow}</div>
      <h2 className="mt-3 text-[32px] font-semibold leading-[1.1] tracking-[-0.035em] text-fg [text-wrap:balance] sm:text-[44px]">{title}</h2>
      {body && <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-fg-2">{body}</p>}
    </div>
  );
}

function Rule({ who, can, cannot }: { who: string; can: string; cannot?: string }) {
  return (
    <li className="grid gap-1.5 px-6 py-4 sm:grid-cols-[150px_1fr] sm:gap-4">
      <div className="text-[14.5px] font-semibold text-fg">{who}</div>
      <div className="space-y-1 text-[14.5px] leading-relaxed">
        <div className="flex gap-2 text-fg-2">
          <CheckCircle2 className="mt-[3px] size-4 shrink-0 text-green" />
          {can}
        </div>
        {cannot && (
          <div className="flex gap-2 text-fg-2">
            <Ban className="mt-[3px] size-4 shrink-0 text-danger" />
            {cannot}
          </div>
        )}
      </div>
    </li>
  );
}

function Fact({ icon, tone, title, body }: { icon: ReactNode; tone: "green" | "warn" | "danger"; title: string; body: string }) {
  const tones = { green: "bg-green/10 text-green", warn: "bg-warn/10 text-warn", danger: "bg-danger/10 text-danger" };
  return (
    <div className="card rounded-3xl p-6">
      <span className={cx("grid size-9 place-items-center rounded-xl", tones[tone])}>{icon}</span>
      <div className="mt-4 text-[16px] font-semibold text-fg">{title}</div>
      <p className="mt-1.5 text-[14.5px] leading-relaxed text-fg-2">{body}</p>
    </div>
  );
}

/** A PatchBond verdict as it appears on a pull request: the product, shown rather than described. */
function VerdictMock() {
  return (
    <div className="card-raised overflow-hidden rounded-[24px]">
      <div className="flex items-center gap-3 border-b border-line px-5 py-3.5">
        <GitPullRequest className="size-4 text-green" />
        <div className="min-w-0 flex-1 truncate text-[14px] font-medium text-fg">
          Add strict config validation <span className="font-normal text-fg-3">#102</span>
        </div>
        <span className="rounded-full bg-elev-2 px-2.5 py-1 text-[12px] font-medium text-fg-3">@mallory</span>
      </div>

      <div className="space-y-4 p-5">
        <div className="flex items-center gap-3 rounded-2xl bg-elev-2 px-4 py-3 text-[13.5px] text-fg-2">
          <Lock className="size-4 shrink-0 text-accent-fg" />
          <span className="flex-1">Bond posted</span>
          <span className="tabular font-semibold text-fg">0.50 USDC</span>
        </div>

        <div className="rounded-2xl ring-1 ring-danger/25">
          <div className="flex items-center gap-2 rounded-t-2xl bg-danger/[0.07] px-4 py-3">
            <span className="grid size-5 place-items-center rounded-full bg-danger text-[11px] font-bold text-bg">✕</span>
            <span className="text-[14px] font-semibold text-fg">Verdict: Slop</span>
            <span className="ml-auto rounded-full bg-elev px-2 py-0.5 text-[11.5px] font-medium text-fg-3 ring-1 ring-line">2 facts</span>
          </div>
          <div className="space-y-3 px-4 py-4">
            {[
              { name: "parseConfigV2()", line: "src/config.ts:12", code: "const cfg = parseConfigV2(path, { strict: true });" },
              { name: "validatePortRange()", line: "src/config.ts:13", code: "validatePortRange(cfg.port);" },
            ].map((f) => (
              <div key={f.name}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13.5px]">
                  <span className="text-fg">
                    Calls <code className="font-mono text-[12.5px] font-semibold">{f.name}</code>, which does not exist
                  </span>
                  <span className="font-mono text-[12px] text-fg-3">{f.line}</span>
                </div>
                <code className="mt-1.5 block overflow-x-auto whitespace-nowrap rounded-lg bg-elev-2 px-3 py-2 font-mono text-[12px] text-fg-2">{f.code}</code>
              </div>
            ))}
          </div>
        </div>

        <div className="grid gap-2 text-[13px]">
          <div className="flex items-center gap-2.5 px-1 text-fg-2">
            <Ban className="size-4 shrink-0 text-danger" />
            <span>
              Bot tries to forfeit → <span className="font-medium text-fg">rejected by the program</span>
            </span>
          </div>
          <div className="flex items-center gap-2.5 px-1 text-fg-2">
            <ShieldCheck className="size-4 shrink-0 text-green" />
            <span>
              Signature valid · fingerprint matches <span className="font-medium text-fg">on-chain</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
