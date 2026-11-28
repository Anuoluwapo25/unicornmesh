"use client";

import { Buffer } from "buffer";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { useState, type ReactNode } from "react";
import { RPC_URL } from "@/lib/config";

if (typeof window !== "undefined" && !(window as any).Buffer) (window as any).Buffer = Buffer;

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } }));
  return (
    <QueryClientProvider client={qc}>
      <ConnectionProvider endpoint={RPC_URL} config={{ commitment: "confirmed" }}>
        {/* Wallet Standard wallets (Phantom, Solflare, Backpack…) are detected automatically. */}
        <WalletProvider wallets={[]} autoConnect>
          {children}
          <Toaster
            theme="light"
            position="bottom-right"
            toastOptions={{
              style: {
                background: "#ffffff",
                border: "1px solid rgba(18,20,23,.1)",
                color: "#121417",
                borderRadius: 18,
                fontSize: 14,
                boxShadow: "0 12px 32px -12px rgba(18,20,23,.25)",
              },
            }}
          />
        </WalletProvider>
      </ConnectionProvider>
    </QueryClientProvider>
  );
}
