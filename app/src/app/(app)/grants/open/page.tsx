"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { Megaphone, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toBaseUnits } from "@unicornmesh/sdk";

import { useClient } from "@/lib/data";
import { USDC_MINT } from "@/lib/config";
import { usd } from "@/lib/format";
import { runTx } from "@/lib/tx";
import { WalletButton } from "@/components/wallet-button";
import { Button, Card, CardHeader, Field, Input, PageHeader, Textarea } from "@/components/ui";

const amountOk = (s: string) => /^\d+(\.\d{1,6})?$/.test(s.trim()) && Number(s) > 0;

export default function NewOpenCall() {
  const { publicKey } = useWallet();
  const client = useClient();
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [milestones, setMilestones] = useState([{ title: "", amount: "" }]);
  const [busy, setBusy] = useState(false);
  const total = milestones.reduce((a, m) => a + (amountOk(m.amount) ? toBaseUnits(m.amount.trim()) : 0n), 0n);
  const ok = name.trim() && milestones.every((m) => m.title.trim() && amountOk(m.amount)) && USDC_MINT;

  const create = async () => {
    const mint = USDC_MINT;
    if (!mint) return;
    setBusy(true);
    let grant: string | null = null;
    const done = await runTx("Posting the open call…", async () => {
      const r = await client.createOpenCallIxs({
        name: name.trim(),
        description: description.trim(),
        mint,
        milestones: milestones.map((m) => ({ title: m.title.trim(), description: "", amount: toBaseUnits(m.amount.trim()) })),
      });
      grant = r.grant.toBase58();
      return client.send(r.ixs);
    });
    setBusy(false);
    if (done && grant) router.push(`/grants/${grant}`);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Open call"
        title="Let projects apply."
        body="Describe the work and set the milestones. Projects apply with a pitch and their repo; you pick one. The winner names the dependencies it builds on, then you fund it, from your wallet or over x402."
      />
      <Card>
        <CardHeader icon={<Megaphone className="size-4" />} title="The call" />
        <div className="space-y-5 px-6 pb-6 pt-2">
          <Field label="Name">
            <Input placeholder="e.g. A faster Solana account indexer" value={name} onChange={(e) => setName(e.target.value)} maxLength={64} />
          </Field>
          <Field label="What should the project do?">
            <Textarea rows={3} placeholder="The outcome you want, and how you'll judge it." value={description} onChange={(e) => setDescription(e.target.value)} maxLength={280} />
          </Field>
          <div>
            <div className="mb-2 text-[14px] font-medium text-fg">Milestones</div>
            <div className="space-y-2">
              {milestones.map((m, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[1fr_140px_auto]">
                  <Input placeholder={`Milestone ${i + 1}, e.g. "Ship v1"`} value={m.title} onChange={(e) => setMilestones(milestones.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} maxLength={64} />
                  <Input placeholder="USDC" inputMode="decimal" value={m.amount} onChange={(e) => setMilestones(milestones.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
                  <Button variant="ghost" aria-label="Remove milestone" disabled={milestones.length === 1} onClick={() => setMilestones(milestones.filter((_, j) => j !== i))}>
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
            </div>
            {milestones.length < 16 && (
              <Button size="sm" variant="outline" className="mt-3" onClick={() => setMilestones([...milestones, { title: "", amount: "" }])}>
                <Plus className="size-4" /> Add a milestone
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
            <div className="text-[14px] text-fg-2">
              Total <span className="tabular font-semibold text-fg">{usd(total)} USDC</span> · nothing is paid until you fund a chosen project
            </div>
            {publicKey ? (
              <Button variant="accent" loading={busy} disabled={!ok} onClick={create}>
                Post the open call
              </Button>
            ) : (
              <WalletButton />
            )}
          </div>
          {!USDC_MINT && <p className="text-[13px] text-danger">Set NEXT_PUBLIC_USDC_MINT in app/.env.local to create grants.</p>}
        </div>
      </Card>
    </div>
  );
}
