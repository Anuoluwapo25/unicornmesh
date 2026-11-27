"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { Droplets } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "./ui";
import { CLUSTER, USDC_MINT, explorerUrl } from "@/lib/config";
import { useRefresh, useUsdcBalance } from "@/lib/data";
import { usd } from "@/lib/format";

/** Devnet-only: mints test USDC from the server-held faucet authority. */
export function FaucetButton() {
  const { publicKey } = useWallet();
  const { data: bal } = useUsdcBalance(publicKey);
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  if (CLUSTER === "mainnet-beta" || !USDC_MINT || !publicKey) return null;

  return (
    <Button
      size="sm"
      variant="ghost"
      className="h-9 ring-1 ring-line"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const res = await fetch("/api/faucet", { method: "POST", body: JSON.stringify({ wallet: publicKey.toBase58() }) });
          const j = await res.json();
          if (!res.ok) throw new Error(j.error ?? "Faucet unavailable");
          toast.success(`Received ${j.amount} test USDC`, {
            action: { label: "Explorer", onClick: () => window.open(explorerUrl("tx", j.signature), "_blank") },
          });
          refresh();
        } catch (e: any) {
          toast.error("Faucet", { description: e.message });
        } finally {
          setBusy(false);
        }
      }}
    >
      {!busy && <Droplets className="size-3.5 text-sky" />}
      <span className="tabular">{bal !== undefined ? usd(bal) : "—"}</span>
      <span className="text-fg-3">USDC</span>
    </Button>
  );
}
