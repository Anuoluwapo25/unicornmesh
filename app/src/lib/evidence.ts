export interface EvidenceDoc {
  links: string[];
  note: string;
  submittedAt: string;
}

export async function sha256(text: string): Promise<Uint8Array> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return new Uint8Array(buf);
}

export const canonicalEvidence = (doc: EvidenceDoc) =>
  JSON.stringify({ links: doc.links, note: doc.note, submittedAt: doc.submittedAt });

/** The on-chain evidence URI field holds the links, space separated (max 200 bytes). */
export const packLinks = (links: string[]) => links.join(" ");
export const unpackLinks = (uri: string) => uri.split(/\s+/).filter(Boolean);

export const toHex = (bytes: number[] | Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
