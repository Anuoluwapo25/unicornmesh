/** A changed file as GitHub's "list pull request files" API returns it. */
export interface ChangedFile {
  path: string;
  status: "added" | "modified" | "removed" | "renamed" | "copied" | "changed" | "unchanged";
  previousPath?: string;
  /** Unified diff hunk text. GitHub omits it for binary or very large files. */
  patch?: string;
  additions: number;
  deletions: number;
}

export interface DiffLine {
  /** Line number in the new file (added lines) or old file (removed lines). */
  line: number;
  text: string;
}

export interface FileDiff {
  path: string;
  added: DiffLine[];
  removed: DiffLine[];
}

/** Parses a GitHub unified-diff patch into added and removed lines with line numbers. */
export function parsePatch(path: string, patch: string | undefined): FileDiff {
  const out: FileDiff = { path, added: [], removed: [] };
  if (!patch) return out;
  let oldLine = 0;
  let newLine = 0;
  for (const raw of patch.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      continue;
    }
    if (raw.startsWith("\\")) continue; // "\ No newline at end of file"
    if (raw.startsWith("+")) out.added.push({ line: newLine++, text: raw.slice(1) });
    else if (raw.startsWith("-")) out.removed.push({ line: oldLine++, text: raw.slice(1) });
    else {
      oldLine++;
      newLine++;
    }
  }
  return out;
}

const SOURCE_EXT = /\.(m?[jt]sx?|cjs|cts|mts|py|rs|go)$/i;
export const isSource = (path: string) => SOURCE_EXT.test(path);
export const langOf = (path: string): "js" | "py" | "rs" | "go" | null => {
  if (/\.(m?[jt]sx?|cjs|cts|mts)$/i.test(path)) return "js";
  if (/\.py$/i.test(path)) return "py";
  if (/\.rs$/i.test(path)) return "rs";
  if (/\.go$/i.test(path)) return "go";
  return null;
};
