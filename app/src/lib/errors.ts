/** Turns wallet / RPC / Anchor errors into a single readable sentence. */
export function explainError(e: unknown): string {
  const any = e as { message?: string; logs?: string[]; transactionLogs?: string[] };
  const text = [any?.message ?? String(e), ...(any?.logs ?? []), ...(any?.transactionLogs ?? [])].join("\n");
  if (/User rejected|rejected the request|Transaction cancelled/i.test(text)) return "You cancelled the request in your wallet.";
  const anchor = text.match(/Error Message: ([^."\n]+)/);
  if (anchor) return anchor[1];
  if (/insufficient lamports|insufficient funds for rent|Attempt to debit an account but found no record/i.test(text))
    return "Not enough SOL to pay fees. Get devnet SOL from faucet.solana.com.";
  if (/insufficient funds/i.test(text)) return "Insufficient token balance.";
  if (/Blockhash not found|block height exceeded/i.test(text)) return "The network was slow to confirm. Please try again.";
  return (any?.message ?? "Transaction failed").split("\n")[0].slice(0, 180);
}
