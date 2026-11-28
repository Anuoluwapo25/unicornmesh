"use client";

import Link from "next/link";
import { ArrowUpRight, Check, Copy, Loader2, X } from "lucide-react";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import type { PublicKey } from "@solana/web3.js";
import { explorerUrl } from "@/lib/config";
import { short } from "@/lib/format";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function Card({ className, children, ...rest }: ComponentProps<"div">) {
  return (
    <div className={cx("card rounded-3xl", className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({ title, hint, action, icon }: { title: ReactNode; hint?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-6 pb-2 pt-5">
      <div className="flex min-w-0 items-center gap-3">
        {icon && <span className="grid size-9 place-items-center rounded-2xl bg-elev-2 text-fg-2">{icon}</span>}
        <div className="min-w-0">
          <h3 className="text-[16px] font-semibold tracking-tight text-fg">{title}</h3>
          {hint && <p className="mt-0.5 text-[13px] text-fg-3">{hint}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

type ButtonProps = ComponentProps<"button"> & {
  variant?: "primary" | "accent" | "secondary" | "ghost" | "danger" | "outline";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  href?: string;
};

export function Button({ variant = "secondary", size = "md", loading, className, children, href, disabled, ...rest }: ButtonProps) {
  const cls = cx(
    "group inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition-all duration-200 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40",
    size === "sm" && "h-9 px-4 text-[13px]",
    size === "md" && "h-11 px-5 text-[14px]",
    size === "lg" && "h-[52px] px-7 text-[15px]",
    variant === "primary" && "bg-fg text-bg shadow-[0_6px_16px_-8px_rgb(0_0_0/0.45)] hover:bg-fg/85",
    variant === "accent" && "bg-accent text-on-accent shadow-[0_8px_24px_-10px_var(--color-accent)] hover:bg-accent-2",
    variant === "secondary" && "bg-elev-2 text-fg ring-1 ring-line-2 hover:bg-elev-3",
    variant === "outline" && "bg-transparent text-fg ring-1 ring-line-2 hover:bg-fg/[0.04]",
    variant === "ghost" && "text-fg-2 hover:bg-fg/[0.05] hover:text-fg",
    variant === "danger" && "bg-danger/10 text-danger hover:bg-danger/20",
    className,
  );
  const inner = (
    <>
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </>
  );
  if (href) {
    return (
      <Link href={href} className={cls} onClick={rest.onClick as any}>
        {inner}
      </Link>
    );
  }
  return (
    <button className={cls} disabled={disabled || loading} {...rest}>
      {inner}
    </button>
  );
}

const TONES = {
  neutral: "bg-fg/[0.05] text-fg-2",
  accent: "bg-accent-soft text-accent-fg",
  violet: "bg-violet/10 text-violet",
  sky: "bg-sky/10 text-sky",
  warn: "bg-warn/10 text-warn",
  danger: "bg-danger/10 text-danger",
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ tone = "neutral", dot, children, className }: { tone?: Tone; dot?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium", TONES[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export function Stat({ label, value, sub, icon, accent }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; accent?: boolean }) {
  return (
    <div
      className={cx(
        "relative overflow-hidden rounded-3xl p-6",
        accent ? "bg-ink text-on-ink ring-1 ring-line shadow-[0_20px_40px_-20px_rgb(0_0_0/0.5)]" : "card",
      )}
    >
      {accent && <div className="pointer-events-none absolute -right-12 -top-12 size-40 rounded-full bg-mint/20 blur-2xl" />}
      <div className={cx("relative flex items-center justify-between text-[13px] font-medium", accent ? "text-on-ink/70" : "text-fg-2")}>
        <span>{label}</span>
        <span className={accent ? "text-mint" : "text-fg-3"}>{icon}</span>
      </div>
      <div className="tabular relative mt-4 text-[34px] font-semibold leading-none tracking-[-0.03em]">{value}</div>
      {sub && <div className={cx("relative mt-2.5 text-[13px]", accent ? "text-on-ink/60" : "text-fg-3")}>{sub}</div>}
    </div>
  );
}

export function Address({ value, label, link = true }: { value: PublicKey | string; label?: string; link?: boolean }) {
  const [copied, setCopied] = useState(false);
  const s = typeof value === "string" ? value : value.toBase58();
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[12.5px] text-fg-2">
      {link ? (
        <a href={explorerUrl("address", s)} target="_blank" rel="noreferrer" className="underline decoration-line-2 underline-offset-4 hover:text-fg hover:decoration-fg-3">
          {label ?? short(s)}
        </a>
      ) : (
        <span>{label ?? short(s)}</span>
      )}
      <button
        type="button"
        aria-label="Copy address"
        onClick={(e) => {
          e.preventDefault();
          navigator.clipboard.writeText(s);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        }}
        className="rounded p-1 text-fg-3 hover:bg-fg/[0.05] hover:text-fg"
      >
        {copied ? <Check className="size-3 text-accent-fg" /> : <Copy className="size-3" />}
      </button>
    </span>
  );
}

export function TxLink({ sig, label = "View on Explorer" }: { sig: string; label?: string }) {
  return (
    <a href={explorerUrl("tx", sig)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] font-medium text-accent-fg hover:underline underline-offset-4">
      {label}
      <ArrowUpRight className="size-3.5" />
    </a>
  );
}

export function Usdc({ value, className, unit = true }: { value: ReactNode; className?: string; unit?: boolean }) {
  return (
    <span className={cx("tabular", className)}>
      {value}
      {unit && <span className="ml-1 text-[0.7em] font-medium text-fg-3">USDC</span>}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("skeleton rounded-2xl", className)} />;
}

export function Empty({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      {icon && <div className="mb-5 grid size-14 place-items-center rounded-3xl bg-elev-2 text-fg-2">{icon}</div>}
      <p className="text-[17px] font-semibold tracking-tight text-fg">{title}</p>
      {body && <p className="mt-2 max-w-sm text-[14px] leading-relaxed text-fg-2">{body}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function Field({ label, hint, error, children, right }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; right?: ReactNode }) {
  return (
    <label className="block">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[14px] font-medium text-fg">{label}</span>
        {right}
      </div>
      {children}
      {error ? <p className="mt-2 text-[13px] text-danger">{error}</p> : hint ? <p className="mt-2 text-[13px] text-fg-3">{hint}</p> : null}
    </label>
  );
}

const inputCls =
  "w-full rounded-2xl bg-elev px-4 text-[15px] text-fg ring-1 ring-line-2 placeholder:text-fg-3 outline-none transition focus:ring-2 focus:ring-accent";

export function Input({ className, ...rest }: ComponentProps<"input">) {
  return <input className={cx(inputCls, "h-12", className)} {...rest} />;
}

export function Textarea({ className, ...rest }: ComponentProps<"textarea">) {
  return <textarea className={cx(inputCls, "min-h-[104px] resize-y py-3 leading-relaxed", className)} {...rest} />;
}

export function Select({ className, children, ...rest }: ComponentProps<"select">) {
  return (
    <select className={cx(inputCls, "h-12 appearance-none pr-8", className)} {...rest}>
      {children}
    </select>
  );
}

export function Counter({ value, max }: { value: string; max: number }) {
  const n = new TextEncoder().encode(value).length;
  return <span className={cx("tabular text-[12px]", n > max ? "text-danger" : "text-fg-3")}>{n}/{max}</span>;
}

export function PageHeader({ eyebrow, title, body, actions }: { eyebrow?: ReactNode; title: ReactNode; body?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-10 flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-3 text-[13px] font-medium uppercase tracking-[0.12em] text-accent-fg">{eyebrow}</div>}
        <h1 className="display text-[40px] font-semibold leading-[1.05] tracking-[-0.035em] text-fg sm:text-[52px]">{title}</h1>
        {body && <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-fg-2">{body}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className={cx("relative max-h-[92vh] w-full overflow-y-auto rounded-t-[28px] bg-elev shadow-2xl animate-fade-up sm:rounded-[28px]", wide ? "sm:max-w-2xl" : "sm:max-w-md")}>
        <div className="sticky top-0 z-10 flex items-center justify-between bg-elev/95 px-6 pb-3 pt-6 backdrop-blur">
          <h3 className="text-[19px] font-semibold tracking-tight">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-full bg-elev-2 text-fg-2 hover:text-fg">
            <X className="size-4" />
          </button>
        </div>
        <div className="px-6 pb-6 pt-2">{children}</div>
      </div>
    </div>
  );
}

export function ProgressBar({ segments, className }: { segments: { value: number; color: string; label?: string }[]; className?: string }) {
  const total = Math.max(1, segments.reduce((a, s) => a + s.value, 0));
  return (
    <div className={cx("flex h-2 w-full overflow-hidden rounded-full bg-fg/[0.07]", className)}>
      {segments.map((s, i) =>
        s.value > 0 ? (
          <div key={i} title={s.label} className="h-full transition-all duration-700" style={{ width: `${(s.value / total) * 100}%`, background: s.color }} />
        ) : null,
      )}
    </div>
  );
}
