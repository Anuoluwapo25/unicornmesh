"use client";

import { Buffer } from "buffer";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { useState, type ReactNode } from "react";
import { RPC_URL } from "@/lib/config";
import { useTheme } from "./theme-toggle";

if (typeof window !== "undefined" && !(window as any).Buffer) (window as any).Buffer = Buffer;

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } }));
  return (
    <QueryClientProvider client={qc}>
      <ConnectionProvider endpoint={RPC_URL} config={{ commitment: "confirmed" }}>
        {/* Wallet Standard wallets (Phantom, Solflare, Backpack…) are detected automatically. */}
        <WalletProvider wallets={[]} autoConnect>
          {children}
          <ThemedToaster />
        </WalletProvider>
      </ConnectionProvider>
    </QueryClientProvider>
  );
}

function ThemedToaster() {
  const theme = useTheme();
  return (
    <Toaster
      theme={theme}
      position="bottom-right"
      toastOptions={{
        style: {
          background: "var(--color-elev)",
          border: "1px solid var(--color-line-2)",
          color: "var(--color-fg)",
          borderRadius: 16,
          fontSize: 14,
          boxShadow: "var(--shadow-raised)",
        },
      }}
    />
  );
}
