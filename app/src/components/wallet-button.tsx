"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { ChevronDown, Copy, ExternalLink, LogOut, Wallet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button, Modal, cx } from "./ui";
import { short } from "@/lib/format";
import { explorerUrl } from "@/lib/config";

export function WalletButton({ className }: { className?: string }) {
  const { wallets, select, connect, disconnect, publicKey, wallet, connecting } = useWallet();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [pending, setPending] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // After select(), connect once the adapter is ready.
  useEffect(() => {
    if (pending && wallet && !publicKey) {
      connect()
        .catch((e) => toast.error("Could not connect", { description: e?.message }))
        .finally(() => setPending(false));
    }
  }, [pending, wallet, publicKey, connect]);

  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  if (publicKey) {
    const addr = publicKey.toBase58();
    return (
      <div ref={ref} className={cx("relative", className)}>
        <button
          onClick={() => setMenu((m) => !m)}
          className="flex h-9 items-center gap-2 rounded-xl bg-elev-2 pl-1.5 pr-2.5 text-[13px] ring-1 ring-line-2 transition hover:bg-elev-3"
        >
          {wallet?.adapter.icon ? (
            <img src={wallet.adapter.icon} alt="" className="size-6 rounded-lg" />
          ) : (
            <span className="size-6 rounded-lg bg-gradient-to-br from-accent to-violet" />
          )}
          <span className="font-mono text-xs">{short(addr)}</span>
          <ChevronDown className="size-3.5 text-fg-3" />
        </button>
        {menu && (
          <div className="card absolute right-0 top-11 z-50 w-56 rounded-xl p-1.5 animate-fade-up">
            <MenuItem icon={<Copy className="size-3.5" />} onClick={() => { navigator.clipboard.writeText(addr); toast.success("Address copied"); setMenu(false); }}>
              Copy address
            </MenuItem>
            <MenuItem icon={<ExternalLink className="size-3.5" />} onClick={() => window.open(explorerUrl("address", addr), "_blank")}>
              View in explorer
            </MenuItem>
            <MenuItem icon={<LogOut className="size-3.5" />} onClick={() => { disconnect(); setMenu(false); }}>
              Disconnect
            </MenuItem>
          </div>
        )}
      </div>
    );
  }

  const detected = wallets.filter((w) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable);
  return (
    <>
      <Button variant="primary" size="sm" className={cx("h-9", className)} onClick={() => setOpen(true)} loading={connecting}>
        <Wallet className="size-4" />
        <span className="hidden sm:inline">Connect wallet</span>
        <span className="sm:hidden">Connect</span>
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Connect a Solana wallet">
        {detected.length === 0 ? (
          <div className="text-[13px] leading-relaxed text-fg-2">
            No Solana wallet was detected in this browser. Install{" "}
            <a className="text-accent-fg underline" href="https://phantom.com" target="_blank" rel="noreferrer">Phantom</a>,{" "}
            <a className="text-accent-fg underline" href="https://solflare.com" target="_blank" rel="noreferrer">Solflare</a> or{" "}
            <a className="text-accent-fg underline" href="https://backpack.app" target="_blank" rel="noreferrer">Backpack</a>, switch it to{" "}
            <b className="text-fg">Devnet</b>, then reload.
          </div>
        ) : (
          <div className="space-y-1.5">
            {detected.map((w) => (
              <button
                key={w.adapter.name}
                onClick={() => {
                  select(w.adapter.name);
                  setPending(true);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left ring-1 ring-line transition hover:bg-fg/[0.04] hover:ring-line-2"
              >
                <img src={w.adapter.icon} alt="" className="size-8 rounded-lg" />
                <span className="flex-1 text-sm font-medium">{w.adapter.name}</span>
                <span className="text-[11px] text-accent-fg">Detected</span>
              </button>
            ))}
            <p className="pt-3 text-xs text-fg-3">Make sure your wallet is set to Devnet.</p>
          </div>
        )}
      </Modal>
    </>
  );
}

function MenuItem({ icon, children, onClick }: { icon: React.ReactNode; children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-fg-2 hover:bg-fg/[0.05] hover:text-fg">
      {icon}
      {children}
    </button>
  );
}
