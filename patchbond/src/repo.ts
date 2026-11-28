import { gunzipSync } from "node:zlib";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/** The repository's text files at one commit (the PR head, which includes the PR's own changes). */
export interface RepoSnapshot {
  sha: string;
  files: Map<string, string>;
  /** True if some files were skipped for size, so absence of a symbol is not proof. */
  truncated: boolean;
}

export const SNAPSHOT_LIMITS = { maxFileBytes: 512 * 1024, maxTotalBytes: 64 * 1024 * 1024, maxFiles: 20_000 };
const SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|target|vendor|\.next|coverage|__pycache__|\.venv)(\/|$)/;
const TEXT_EXT =
  /\.(m?[jt]sx?|cjs|cts|mts|py|pyi|rs|go|json|toml|ya?ml|md|txt|d\.ts|vue|svelte|astro|sh|rb|java|kt|c|h|cc|cpp|hpp|cs|php|swift|sql|graphql|proto|css|scss|html)$/i;

/** AppleDouble metadata (`._name`) written by macOS tar is never source. */
const wanted = (path: string) => !SKIP_DIR.test(path) && TEXT_EXT.test(path) && !/(^|\/)\._/.test(path);

/**
 * Reads a GitHub tarball (`GET /repos/{o}/{r}/tarball/{sha}`): gzip'd ustar
 * with pax headers. Strips the leading `{owner}-{repo}-{sha}/` directory.
 */
export function snapshotFromTarball(sha: string, gz: Uint8Array): RepoSnapshot {
  const buf = gunzipSync(gz);
  const files = new Map<string, string>();
  let truncated = false;
  let total = 0;
  let offset = 0;
  let paxPath: string | null = null;
  const str = (start: number, len: number) => {
    const s = buf.subarray(start, start + len);
    const end = s.indexOf(0);
    return s.subarray(0, end === -1 ? s.length : end).toString("utf8");
  };
  while (offset + 512 <= buf.length) {
    const header = buf.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const name = str(offset, 100);
    const size = parseInt(str(offset + 124, 12).trim() || "0", 8);
    const type = String.fromCharCode(header[156] || 48);
    const prefix = str(offset + 345, 155);
    const dataStart = offset + 512;
    offset = dataStart + Math.ceil(size / 512) * 512;

    if (type === "x") {
      // pax extended header for the next entry: "len path=...\n"
      const body = buf.subarray(dataStart, dataStart + size).toString("utf8");
      const m = /\d+ path=([^\n]*)\n/.exec(body);
      paxPath = m ? m[1] : null;
      continue;
    }
    if (type === "g") continue; // global pax header (GitHub puts the commit here)
    const full = paxPath ?? (prefix ? `${prefix}/${name}` : name);
    paxPath = null;
    if (type !== "0" && type !== "\0") continue; // only regular files
    const path = full.split("/").slice(1).join("/");
    if (!path || !wanted(path)) continue;
    if (size > SNAPSHOT_LIMITS.maxFileBytes || total + size > SNAPSHOT_LIMITS.maxTotalBytes || files.size >= SNAPSHOT_LIMITS.maxFiles) {
      truncated = true;
      continue;
    }
    total += size;
    files.set(path, buf.subarray(dataStart, dataStart + size).toString("utf8"));
  }
  return { sha, files, truncated };
}

/** Reads a directory on disk (used by the demo and tests). */
export function snapshotFromDir(sha: string, dir: string): RepoSnapshot {
  const files = new Map<string, string>();
  const walk = (d: string) => {
    for (const entry of readdirSync(d)) {
      const p = join(d, entry);
      const rel = relative(dir, p).split("\\").join("/");
      if (SKIP_DIR.test(rel)) continue;
      if (statSync(p).isDirectory()) walk(p);
      else if (wanted(rel)) files.set(rel, readFileSync(p, "utf8"));
    }
  };
  walk(dir);
  return { sha, files, truncated: false };
}
