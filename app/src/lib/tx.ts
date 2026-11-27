"use client";

import { toast } from "sonner";
import { explainError } from "./errors";
import { explorerUrl } from "./config";

/** Runs a wallet action with progress / success / error toasts linking to the explorer. */
export async function runTx<T extends string[] | string>(label: string, fn: () => Promise<T>): Promise<T | null> {
  const id = toast.loading(label, { description: "Confirm in your wallet…" });
  try {
    const out = await fn();
    const sigs = Array.isArray(out) ? out : [out];
    const last = sigs[sigs.length - 1];
    toast.success(label.replace(/…$/, ""), {
      id,
      description: sigs.length > 1 ? `${sigs.length} transactions confirmed` : "Confirmed on Solana",
      action: last ? { label: "Explorer", onClick: () => window.open(explorerUrl("tx", last), "_blank") } : undefined,
    });
    return out;
  } catch (e) {
    console.error(e);
    toast.error("Transaction failed", { id, description: explainError(e) });
    return null;
  }
}
