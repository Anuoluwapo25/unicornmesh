"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { FolderGit2, GitBranch, Pencil, Plus, Scale, Search, Target } from "lucide-react";
import { useMemo, useState } from "react";
import { toBaseUnits, type ProjectView } from "@unicornmesh/sdk";
import { projectByWallet, useClient, useProtocol, useRefresh } from "@/lib/data";
import { repoName, usd } from "@/lib/format";
import { runTx } from "@/lib/tx";
import { WalletButton } from "@/components/wallet-button";
import { Address, Badge, Button, Card, Counter, Empty, Field, Input, Modal, PageHeader, ProgressBar, Skeleton, Textarea } from "@/components/ui";

export default function ProjectsPage() {
  const { publicKey } = useWallet();
  const { data, isLoading } = useProtocol();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState(false);
  const mine = publicKey ? projectByWallet(data, publicKey) : undefined;

  const stats = useMemo(() => {
    const m = new Map<string, { received: bigint; grants: Set<string>; asDep: Set<string> }>();
    if (!data) return m;
    const get = (k: string) => m.get(k) ?? (m.set(k, { received: 0n, grants: new Set(), asDep: new Set() }), m.get(k)!);
    for (const r of data.records) r.recipients.forEach((w, i) => (get(w.toBase58()).received += r.amounts[i]));
    for (const d of data.distributions)
      for (const r of d.recipients) {
        const s = get(r.wallet.toBase58());
        s.grants.add(d.grant.toBase58());
        if (r.role !== "project") s.asDep.add(d.grant.toBase58());
      }
    return m;
  }, [data]);

  const list = (data?.projects ?? []).filter((p) => {
    const s = q.toLowerCase();
    return !s || p.name.toLowerCase().includes(s) || p.repoUrl.toLowerCase().includes(s) || p.license.toLowerCase().includes(s);
  });

  return (
    <>
      <PageHeader
        eyebrow="Ecosystem"
        title="Open-source projects"
        body="Maintainers register a profile so funders can find them, as a grant recipient or as an upstream dependency that shares in other projects' grants."
        actions={
          publicKey ? (
            <Button variant="primary" onClick={() => setEditing(true)}>
              {mine ? <Pencil className="size-4" /> : <Plus className="size-4" />} {mine ? "Edit my profile" : "Register a project"}
            </Button>
          ) : (
            <WalletButton />
          )
        }
      />
      <div className="relative mb-6 sm:w-80">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-3" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, repo or licence" className="pl-9" />
      </div>
      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-56 rounded-2xl" />)}</div>
      ) : list.length === 0 ? (
        <Card>
          <Empty icon={<FolderGit2 className="size-5" />} title="No projects registered yet" body="Register your repository, licence and funding need. Your wallet becomes the address that receives funds." />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((p) => (
            <ProjectCard key={p.address.toBase58()} p={p} s={stats.get(p.owner.toBase58())} mine={!!publicKey && p.owner.equals(publicKey)} />
          ))}
        </div>
      )}
      {editing && <ProjectForm existing={mine} onClose={() => setEditing(false)} />}
    </>
  );
}

function ProjectCard({ p, s, mine }: { p: ProjectView; s?: { received: bigint; grants: Set<string>; asDep: Set<string> }; mine: boolean }) {
  const goal = p.fundingGoal;
  const received = s?.received ?? 0n;
  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-start gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-violet/25 to-accent/15 ring-1 ring-line-2">
          <FolderGit2 className="size-5 text-fg" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[15px] font-medium">{p.name}</h3>
            {mine && <Badge tone="accent">You</Badge>}
          </div>
          <a href={p.repoUrl} target="_blank" rel="noreferrer" className="mt-0.5 flex items-center gap-1 truncate font-mono text-[11px] text-fg-3 hover:text-fg">
            <GitBranch className="size-3" /> {repoName(p.repoUrl)}
          </a>
        </div>
      </div>
      <p className="mt-3 line-clamp-3 flex-1 text-[13px] leading-relaxed text-fg-2">{p.description || "No description."}</p>
      <div className="mt-4 flex flex-wrap gap-1.5">
        {p.license && <Badge><Scale className="size-3" /> {p.license}</Badge>}
        {(s?.asDep.size ?? 0) > 0 && <Badge tone="violet">Dependency in {s!.asDep.size} grant{s!.asDep.size > 1 ? "s" : ""}</Badge>}
      </div>
      {goal > 0n && (
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1 text-fg-3"><Target className="size-3" /> Funding need</span>
            <span className="tabular text-fg-2">{usd(received)} / {usd(goal)}</span>
          </div>
          <ProgressBar segments={[{ value: Number(received), color: "var(--color-green)" }, { value: Number(goal > received ? goal - received : 0n), color: "transparent" }]} />
        </div>
      )}
      <div className="mt-4 border-t border-line pt-3 text-xs text-fg-3">
        Recipient wallet <Address value={p.owner} />
      </div>
    </Card>
  );
}

function ProjectForm({ existing, onClose }: { existing?: ProjectView; onClose: () => void }) {
  const client = useClient();
  const refresh = useRefresh();
  const [name, setName] = useState(existing?.name ?? "");
  const [repoUrl, setRepoUrl] = useState(existing?.repoUrl ?? "");
  const [license, setLicense] = useState(existing?.license ?? "MIT");
  const [description, setDescription] = useState(existing?.description ?? "");
  const [goal, setGoal] = useState(existing ? (Number(existing.fundingGoal) / 1e6).toString() : "");
  const [busy, setBusy] = useState(false);
  const b = (s: string) => new TextEncoder().encode(s).length;
  let goalUnits: bigint | null = 0n;
  try {
    goalUnits = toBaseUnits(goal || "0");
  } catch {
    goalUnits = null;
  }
  const invalid = !name.trim() || b(name) > 64 || !/^https?:\/\//.test(repoUrl) || b(repoUrl) > 128 || b(license) > 24 || b(description) > 280 || goalUnits === null;

  return (
    <Modal open onClose={onClose} title={existing ? "Edit project profile" : "Register an open-source project"} wide>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Project name" right={<Counter value={name} max={64} />}>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. borsh-lite" />
          </Field>
          <Field label="Licence" right={<Counter value={license} max={24} />}>
            <Input value={license} onChange={(e) => setLicense(e.target.value)} placeholder="MIT, Apache-2.0…" />
          </Field>
        </div>
        <Field label="GitHub repository">
          <Input value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/org/repo" />
        </Field>
        <Field label="Description" right={<Counter value={description} max={280} />}>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What does it do and who depends on it?" />
        </Field>
        <Field label="Funding need (USDC)" hint="Informational. Shown as a progress bar against funds received.">
          <Input inputMode="decimal" value={goal} onChange={(e) => setGoal(e.target.value.replace(/[^\d.]/g, ""))} placeholder="5000" className="tabular" />
        </Field>
        <p className="text-xs leading-relaxed text-fg-3">
          Your profile is saved publicly on Solana and linked to the wallet you are using now. That wallet is where funders pay you.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={invalid}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              const r = await runTx(existing ? "Updating profile…" : "Registering project…", async () =>
                client.send([await client.registerProjectIx({ name: name.trim(), repoUrl: repoUrl.trim(), license: license.trim(), description: description.trim(), fundingGoal: goalUnits ?? 0n, update: !!existing })]),
              );
              setBusy(false);
              if (r) {
                refresh();
                onClose();
              }
            }}
          >
            {existing ? "Save changes" : "Register project"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
