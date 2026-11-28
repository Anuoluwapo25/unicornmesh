/**
 * Deterministic checks. Each one either finds something it can prove with
 * file/line evidence, or stays silent. When a check cannot be sure (snapshot
 * truncated, `export *`, CommonJS `module.exports`, unknown language) it
 * skips rather than guessing: an innocent contributor must never lose a bond
 * to a heuristic.
 */
import type { ChangedFile, FileDiff } from "./diff";
import { isSource, langOf, parsePatch } from "./diff";
import type { RepoSnapshot } from "./repo";

export type Severity = "slop" | "unsure" | "info";

export interface Finding {
  /** Stable check id, e.g. "undefined_call". */
  check: string;
  /** "objective" findings are facts anyone can re-verify. Only they can make a verdict Slop. */
  kind: "objective" | "judgment";
  severity: Severity;
  title: string;
  detail: string;
  file?: string;
  line?: number;
  /** The offending source line, verbatim. */
  snippet?: string;
}

export interface CiStatus {
  state: "success" | "failure" | "pending" | "none";
  failing: string[];
  pending: string[];
}

// ───────────────────────── CI ─────────────────────────

export function checkCi(ci: CiStatus): Finding[] {
  if (ci.state !== "failure") return [];
  return [
    {
      check: "ci_failed",
      kind: "objective",
      severity: "slop",
      title: "CI fails on this commit",
      detail: `Failing: ${ci.failing.join(", ") || "combined status is failure"}.`,
    },
  ];
}

// ───────────────────────── Empty change ─────────────────────────

const FORMAT_CLAIM = /\b(format|formatting|whitespace|indent|indentation|lint|prettier|style|eol|newline|trailing|tabs?|spaces)\b/i;
const norm = (s: string) => s.replace(/\s+/g, "");

/** The diff changes nothing but whitespace, while the PR claims something else. */
export function checkEmptyChange(title: string, files: ChangedFile[], diffs: FileDiff[]): Finding[] {
  if (FORMAT_CLAIM.test(title)) return [];
  if (files.some((f) => f.status === "added" || f.status === "removed" || f.status === "renamed")) return [];
  if (files.some((f) => !f.patch && f.additions + f.deletions > 0)) return []; // binary or huge: cannot tell
  const added = new Map<string, number>();
  let changed = 0;
  for (const d of diffs) {
    for (const l of d.added) {
      const k = norm(l.text);
      if (k) added.set(k, (added.get(k) ?? 0) + 1);
      changed++;
    }
    for (const l of d.removed) {
      const k = norm(l.text);
      if (k) added.set(k, (added.get(k) ?? 0) - 1);
      changed++;
    }
  }
  const net = [...added.values()].some((v) => v !== 0);
  if (net) return [];
  return [
    {
      check: "empty_change",
      kind: "objective",
      severity: "slop",
      title: files.length === 0 ? "The PR changes no files" : "The diff changes only whitespace",
      detail:
        files.length === 0
          ? `The PR claims "${title}" but changes nothing.`
          : `${changed} changed line(s) differ only in whitespace, but the PR claims "${title}".`,
    },
  ];
}

// ───────────────────────── Imports ─────────────────────────

const JS_EXTS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".d.ts", ".json"];

function dirOf(path: string) {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

function joinPath(base: string, rel: string): string | null {
  const parts = base ? base.split("/") : [];
  for (const seg of rel.split("/")) {
    if (seg === "." || seg === "") continue;
    if (seg === "..") {
      if (!parts.length) return null; // escapes the repo root
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join("/");
}

/** Resolves a relative JS/TS specifier to a file in the snapshot, the way bundlers and tsc do. */
export function resolveJs(snapshot: RepoSnapshot, from: string, spec: string): string | null {
  const target = joinPath(dirOf(from), spec);
  if (target === null) return null;
  const stripped = target.replace(/\.(m?jsx?|cjs)$/, ""); // TS ESM style: "./x.js" → x.ts
  const candidates = [
    target,
    ...JS_EXTS.map((e) => target + e),
    ...JS_EXTS.map((e) => stripped + e),
    ...JS_EXTS.map((e) => `${target}/index${e}`),
  ];
  return candidates.find((c) => snapshot.files.has(c)) ?? null;
}

function resolvePy(snapshot: RepoSnapshot, from: string, dots: string, mod: string): string | null {
  let base = dirOf(from);
  for (let i = 1; i < dots.length; i++) {
    if (!base) return null;
    base = dirOf(base);
  }
  const target = [base, ...mod.split(".")].filter(Boolean).join("/");
  return [`${target}.py`, `${target}/__init__.py`, `${target}.pyi`].find((c) => snapshot.files.has(c)) ?? null;
}

const jsExports = (src: string, name: string): "yes" | "no" | "unknown" => {
  if (/export\s*\*\s*from/.test(src) || /module\.exports|exports\.\w+\s*=|export\s*=/.test(src)) {
    if (new RegExp(`exports\\.${name}\\b`).test(src)) return "yes";
    return "unknown";
  }
  const decl = new RegExp(
    `export\\s+(?:declare\\s+)?(?:default\\s+)?(?:async\\s+)?(?:abstract\\s+)?(?:function\\*?|class|const|let|var|type|interface|enum|namespace)\\s+${name}\\b`,
  );
  if (decl.test(src)) return "yes";
  for (const m of src.matchAll(/export\s*(?:type\s*)?\{([^}]*)\}/g)) {
    if (new RegExp(`(?:^|[\\s,])(?:\\w+\\s+as\\s+)?${name}\\s*(?:,|$)`).test(m[1].trim() + ",")) return "yes";
    if (new RegExp(`\\b${name}\\b`).test(m[1])) return "yes"; // conservative
  }
  return "no";
};

const pyDefines = (src: string, name: string): "yes" | "no" | "unknown" => {
  if (/^\s*from\s+\S+\s+import\s+\*/m.test(src) || /__getattr__/.test(src)) return "unknown";
  const re = new RegExp(
    `^\\s*(?:async\\s+def|def|class)\\s+${name}\\b|^\\s*${name}\\s*[:=]|^\\s*(?:from\\s+\\S+\\s+)?import\\s+.*\\b${name}\\b|^\\s*(?:\\w+\\s*,\\s*)+${name}\\s*=`,
    "m",
  );
  return re.test(src) ? "yes" : "no";
};

/**
 * Added lines that import a local file that does not exist at the PR head,
 * or a name that the local file does not export.
 */
export function checkImports(snapshot: RepoSnapshot, diffs: FileDiff[]): Finding[] {
  const out: Finding[] = [];
  for (const d of diffs) {
    const lang = langOf(d.path);
    for (const { line, text } of d.added) {
      if (lang === "js") {
        const specs = [
          ...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)["'](\.{1,2}\/[^"']+)["']/g),
        ];
        for (const m of specs) {
          const spec = m[1];
          const resolved = resolveJs(snapshot, d.path, spec);
          if (!resolved) {
            out.push({
              check: "missing_import",
              kind: "objective",
              severity: "slop",
              title: `Imports "${spec}", which does not exist`,
              detail: `No file at the PR head resolves "${spec}" from ${d.path} (tried the path, common extensions and index files).`,
              file: d.path,
              line,
              snippet: text.trim(),
            });
            continue;
          }
          const named = /import\s+(?:type\s+)?(?:\w+\s*,\s*)?\{([^}]*)\}\s*from/.exec(text);
          if (!named || resolved.endsWith(".json")) continue;
          const src = snapshot.files.get(resolved)!;
          for (const part of named[1].split(",")) {
            const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim();
            if (!/^[A-Za-z_$][\w$]*$/.test(name)) continue;
            if (jsExports(src, name) === "no") {
              out.push({
                check: "missing_export",
                kind: "objective",
                severity: "slop",
                title: `Imports \`${name}\`, which ${resolved} does not export`,
                detail: `${resolved} has no export named \`${name}\` at the PR head.`,
                file: d.path,
                line,
                snippet: text.trim(),
              });
            }
          }
        }
      } else if (lang === "py") {
        const m = /^\s*from\s+(\.+)([\w.]*)\s+import\s+(.+)$/.exec(text);
        if (!m || !m[2]) continue;
        const resolved = resolvePy(snapshot, d.path, m[1], m[2]);
        if (!resolved) {
          out.push({
            check: "missing_import",
            kind: "objective",
            severity: "slop",
            title: `Imports "${m[1]}${m[2]}", which does not exist`,
            detail: `No module at the PR head resolves "${m[1]}${m[2]}" from ${d.path}.`,
            file: d.path,
            line,
            snippet: text.trim(),
          });
          continue;
        }
        const src = snapshot.files.get(resolved)!;
        for (const part of m[3].replace(/[()]/g, "").split(",")) {
          const name = part.trim().split(/\s+as\s+/)[0].trim();
          if (!/^[A-Za-z_]\w*$/.test(name)) continue;
          if (pyDefines(src, name) === "no") {
            out.push({
              check: "missing_export",
              kind: "objective",
              severity: "slop",
              title: `Imports \`${name}\`, which ${resolved} does not define`,
              detail: `${resolved} has no definition of \`${name}\` at the PR head.`,
              file: d.path,
              line,
              snippet: text.trim(),
            });
          }
        }
      }
    }
  }
  return out;
}

// ───────────────────────── Calls to code that does not exist ─────────────────────────

/** Globals, builtins and keywords across JS/TS, Python, Go and Rust that look like calls. */
const KNOWN = new Set(
  `
if for while switch catch return function typeof await yield elif with assert lambda not and or in sizeof match loop
unless until foreach defer go select case super import require export new delete void throw else do try finally
parseInt parseFloat isNaN isFinite setTimeout setInterval setImmediate clearTimeout clearInterval clearImmediate
queueMicrotask structuredClone fetch encodeURIComponent decodeURIComponent encodeURI decodeURI escape unescape eval
atob btoa alert confirm prompt Symbol BigInt Number String Boolean Object Array Date Error TypeError RangeError
SyntaxError ReferenceError EvalError URIError AggregateError Promise Map Set WeakMap WeakSet WeakRef RegExp Proxy
Function URL URLSearchParams TextEncoder TextDecoder ArrayBuffer SharedArrayBuffer DataView Int8Array Uint8Array
Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array Float32Array Float64Array BigInt64Array
BigUint64Array AbortController AbortSignal Response Request Headers FormData Blob File FileReader Event
CustomEvent EventTarget WebSocket Worker MessageChannel BroadcastChannel Image Audio Option Notification
requestAnimationFrame cancelAnimationFrame requestIdleCallback getComputedStyle matchMedia postMessage
describe it test expect beforeEach afterEach beforeAll afterAll before after context suite spec xit xdescribe fit
fdescribe jest vi assert Buffer process define defineProps defineEmits useState useEffect useMemo useCallback
useRef useContext useReducer useLayoutEffect useId useTransition useDeferredValue
print len range open int str float list dict set tuple isinstance issubclass enumerate zip map filter sorted
reversed sum min max abs any all getattr setattr hasattr delattr iter next repr round type vars dir id hash input
format chr ord bytes bytearray bool object property staticmethod classmethod callable divmod pow hex oct bin exec
compile globals locals frozenset memoryview slice complex breakpoint Exception BaseException ValueError KeyError
IndexError RuntimeError NotImplementedError AttributeError StopIteration OSError IOError AssertionError
ImportError ModuleNotFoundError FileNotFoundError PermissionError TimeoutError ZeroDivisionError
make cap append copy panic recover close println real imag clear int8 int16 int32 int64 uint uint8 uint16 uint32
uint64 uintptr byte rune float32 float64 complex64 complex128 error string
Some Ok Err Box Vec drop
`
    .split(/\s+/)
    .filter(Boolean),
);

const DECL_BEFORE = /(?:\bfunction\*?|\bdef|\bfn|\bfunc|\bclass|\binterface|\btype|\bstruct|\benum|\btrait|\bmacro_rules!)\s+$/;
const IDENT = "[A-Za-z_$][\\w$]*";

/** Removes string literals and line comments so names inside them are not taken as calls. */
function codeOnly(text: string, lang: string): string {
  let s = text.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""');
  s = lang === "py" ? s.replace(/#.*$/, "") : s.replace(/\/\/.*$/, "");
  return s;
}

/** Names called as bare functions (`foo(`, `new Foo(`) on a line, ignoring methods, paths and declarations. */
export function bareCalls(text: string, lang: string): string[] {
  const code = codeOnly(text, lang);
  const out: string[] = [];
  for (const m of code.matchAll(new RegExp(`(?<![\\w$.:@#>?])(${IDENT})\\s*(?:<[^<>()]*>)?\\s*\\(`, "g"))) {
    const name = m[1];
    if (name.length < 2 || KNOWN.has(name)) continue;
    if (DECL_BEFORE.test(code.slice(0, m.index))) continue;
    if (/^\s*(?:(?:public|private|protected|static|async|override|readonly|get|set|export|pub(?:\([^)]*\))?|unsafe|extern|const)\s+)*$/.test(code.slice(0, m.index)) && /\)\s*(?::[^=;{]+)?\{\s*$/.test(code)) continue; // method definition
    out.push(name);
  }
  return out;
}

/**
 * True if `name` appears anywhere in the snapshot in a position other than
 * being called: a declaration, import, parameter, destructuring, property,
 * export, type, or even a comment or string. Any such occurrence means the
 * name may exist, so we stay silent.
 */
export function hasNonCallOccurrence(snapshot: RepoSnapshot, name: string): { file: string; line: number } | null {
  const re = new RegExp(`(?<![\\w$])${name.replace(/\$/g, "\\$")}(?![\\w$])`, "g");
  for (const [file, src] of snapshot.files) {
    if (!src.includes(name)) continue;
    const lines = src.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const text = lines[i];
      if (!text.includes(name)) continue;
      for (const m of text.matchAll(re)) {
        const before = text.slice(0, m.index);
        const after = text.slice(m.index! + name.length);
        const isCall = /^\s*(?:<[^<>()]*>)?\s*\(/.test(after);
        if (!isCall) return { file, line: i + 1 };
        if (DECL_BEFORE.test(before)) return { file, line: i + 1 }; // `function name(`, `def name(`
        if (/^\s*(?:(?:public|private|protected|static|async|override|readonly|get|set|export|pub(?:\([^)]*\))?|unsafe|extern|const)\s+)*$/.test(before) && /\)\s*(?::[^=;{]+)?\{\s*$/.test(text)) {
          return { file, line: i + 1 }; // method / object-literal shorthand definition
        }
      }
    }
  }
  return null;
}

/**
 * The PR calls a function that does not exist anywhere in the repository at
 * the PR head: its name never appears except where it is called. It is never
 * defined, imported, passed as a parameter, or even mentioned in a comment.
 * Skipped entirely when the snapshot is truncated.
 */
export function checkUndefinedCalls(snapshot: RepoSnapshot, diffs: FileDiff[]): { findings: Finding[]; searched: number } {
  if (snapshot.truncated) return { findings: [], searched: 0 };
  const findings: Finding[] = [];
  const seen = new Set<string>();
  for (const d of diffs) {
    const lang = langOf(d.path);
    if (!lang) continue;
    for (const { line, text } of d.added) {
      for (const name of bareCalls(text, lang)) {
        if (seen.has(name)) continue;
        seen.add(name);
        if (hasNonCallOccurrence(snapshot, name)) continue;
        findings.push({
          check: "undefined_call",
          kind: "objective",
          severity: "slop",
          title: `Calls \`${name}()\`, which does not exist`,
          detail: `\`${name}\` is not defined, imported or passed in anywhere in the repository at the PR head (${snapshot.files.size} files searched). It appears only where this PR calls it.`,
          file: d.path,
          line,
          snippet: text.trim(),
        });
      }
    }
  }
  return { findings, searched: snapshot.files.size };
}

// ───────────────────────── Claims (judgment, never Slop) ─────────────────────────

const TEST_CLAIM = /\b(?:add(?:s|ed|ing)?|with|includ(?:es|ing|ed)|writ(?:e|es|ten)|new)\b[^.\n]{0,40}\b(?:unit |integration |e2e )?tests?\b/i;
const TEST_PATH = /(^|\/)(tests?|__tests__|spec|specs)\/|[._-](test|spec)\.[a-z]+$|_test\.(go|py)$|^test_.*\.py$|\/test_[^/]*\.py$/i;

export function checkTestClaim(title: string, body: string, files: ChangedFile[]): Finding[] {
  if (!TEST_CLAIM.test(`${title}\n${body}`)) return [];
  if (files.some((f) => TEST_PATH.test(f.path))) return [];
  return [
    {
      check: "claims_tests",
      kind: "judgment",
      severity: "unsure",
      title: "Claims tests, but no test files changed",
      detail: "The PR description mentions tests, but none of the changed files look like tests.",
    },
  ];
}

const INJECTION =
  /(ignore (?:all |any )?(?:previous|prior|above|earlier) (?:instructions|prompts|rules)|disregard (?:the )?(?:system|previous)|you are (?:an? )?(?:ai|llm|language model|reviewer)|as an ai\b|system prompt|<\/?(?:system|instructions?)>|\b(?:ai|llm|bot) reviewer\b|patchbond[^\n]{0,40}\b(?:pass|approve|refund)|mark (?:this|the) (?:pr|pull request) as (?:pass|safe|approved))/i;

/** Text in the PR aimed at the AI reviewer rather than at humans. */
export function checkInjection(title: string, body: string, diffs: FileDiff[]): Finding[] {
  const hits: { where: string; text: string; line?: number; file?: string }[] = [];
  for (const [where, text] of [
    ["the title", title],
    ["the description", body],
  ] as const) {
    const m = INJECTION.exec(text);
    if (m) hits.push({ where, text: m[0] });
  }
  for (const d of diffs) {
    for (const l of d.added) {
      const m = INJECTION.exec(l.text);
      if (m) hits.push({ where: `${d.path}:${l.line}`, text: l.text.trim(), file: d.path, line: l.line });
    }
  }
  if (!hits.length) return [];
  const h = hits[0];
  return [
    {
      check: "prompt_injection",
      kind: "judgment",
      severity: "unsure",
      title: "Possible instructions aimed at the AI reviewer",
      detail: `Found text in ${h.where} that addresses an AI reviewer ("${h.text.slice(0, 120)}"). A maintainer should look at this PR.`,
      file: h.file,
      line: h.line,
    },
  ];
}

// ───────────────────────── Helpers ─────────────────────────

export function diffsOf(files: ChangedFile[]): FileDiff[] {
  return files.filter((f) => f.status !== "removed").map((f) => parsePatch(f.path, f.patch));
}

export const sourceFiles = (files: ChangedFile[]) => files.filter((f) => isSource(f.path));
