import type { ProjectSymbolMatch, ProjectSymbolMatchKind } from "@t3tools/contracts";

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Declaration keywords across the languages agents usually edit; a guess, not a parse.
const DECLARATION_KEYWORDS = [
  "function\\*?",
  "class",
  "interface",
  "type",
  "enum",
  "namespace",
  "module",
  "struct",
  "trait",
  "union",
  "mod",
  "fn",
  "def",
  "func",
  "fun",
  "val",
  "var",
  "let",
  "const",
  "static",
  "object",
  "protocol",
  "extension",
  "record",
  "macro_rules!",
].join("|");

const METHOD_MODIFIERS =
  "export|default|public|private|protected|internal|static|async|readonly|abstract|override|declare|get|set|final|open|pub(?:\\([^)]*\\))?";

const IMPORT_LINE =
  /^\s*(?:import\b|from\s+\S+\s+import\b|export\s*(?:type\s*)?\{|export\s+\*|use\s|using\s|require\s*\(|#include\b)/;

// Single-line string literals; a name only inside one is text (a log label, a fixture), not code.
const STRING_LITERAL = /(["'`])(?:\\.|(?!\1)[^\\])*\1/g;

export function classifySymbolLine(symbol: string, rawLine: string): ProjectSymbolMatchKind {
  if (IMPORT_LINE.test(rawLine)) return "import";
  const name = escapeRegExp(symbol);
  // A trailing lookahead stands in for \b, which treats `$` as a boundary.
  const end = "(?![\\p{L}\\p{N}_$])";
  const line = rawLine.replace(STRING_LITERAL, '""');
  if (!new RegExp(`(?<![\\p{L}\\p{N}_$])${name}${end}`, "u").test(line)) return "mention";
  const patterns = [
    new RegExp(`(?:^|[^\\p{L}\\p{N}_$.])(?:${DECLARATION_KEYWORDS})\\s+${name}${end}`, "u"),
    // Go methods: func (r *Recv) Name(
    new RegExp(`\\bfunc\\s*\\([^)]*\\)\\s*${name}${end}`, "u"),
    // Class methods and object-literal methods that open a body on the same line.
    new RegExp(
      `^\\s*(?:(?:${METHOD_MODIFIERS})\\s+)*\\*?${name}\\s*(?:<[^>]*>)?\\s*\\([^)]*\\)\\s*(?::[^=;]+)?\\{\\s*$`,
      "u",
    ),
    // Interface or service members: `readonly name: (...) => ...` and `name(...): T;`.
    new RegExp(`^\\s*readonly\\s+${name}\\s*[?:]`, "u"),
    // Module-level assignment in languages without a keyword (Python, Ruby constants).
    new RegExp(`^${name}\\s*=(?!=)`, "u"),
  ];
  return patterns.some((pattern) => pattern.test(line)) ? "definition" : "reference";
}

const KIND_ORDER: Record<ProjectSymbolMatchKind, number> = {
  definition: 0,
  reference: 1,
  import: 2,
  mention: 3,
};

export function classifySymbolMatches(
  symbol: string,
  matches: ReadonlyArray<Omit<ProjectSymbolMatch, "kind">>,
): Array<ProjectSymbolMatch> {
  return matches
    .map((match) => ({ ...match, kind: classifySymbolLine(symbol, match.lineContent) }))
    .toSorted((left, right) => KIND_ORDER[left.kind] - KIND_ORDER[right.kind]);
}

const LINE_MAX_LENGTH = 300;

/** Parses `git grep -n -z [<rev>] --` output; with a revision, paths carry a `<rev>:` prefix. */
export function parseGitGrepMatches(
  stdout: string,
  revision: string | undefined,
  truncated: boolean,
): Array<Omit<ProjectSymbolMatch, "kind">> {
  const prefix = revision === undefined ? "" : `${revision}:`;
  const lines = stdout.split("\n");
  // A truncated run can end mid-record.
  if (truncated || lines.at(-1) === "") lines.pop();
  return lines.flatMap((record) => {
    const [rawPath, lineNumber, ...content] = record.split("\0");
    if (rawPath === undefined || lineNumber === undefined || content.length === 0) return [];
    const path = rawPath.startsWith(prefix) ? rawPath.slice(prefix.length) : rawPath;
    const parsedLine = Number(lineNumber);
    if (path.length === 0 || !Number.isInteger(parsedLine) || parsedLine < 1) return [];
    const joined = content.join("\0");
    const line = joined.endsWith("\r") ? joined.slice(0, -1) : joined;
    return [
      {
        path,
        lineNumber: parsedLine,
        lineContent: Array.from(line).slice(0, LINE_MAX_LENGTH).join(""),
      },
    ];
  });
}

/**
 * PCRE forms of the declarations `classifySymbolLine` accepts, so git finds a name's definitions
 * across the repository before its many uses fill the result cap. A coarse first pass: `\\w`
 * stands in for Unicode letters, and the classifier checks each line again.
 */
export function definitionGrepPatterns(symbol: string): Array<string> {
  const name = symbol.replaceAll("$", "\\$");
  const end = "(?![\\w$])";
  return [
    `(?<![\\w$.])(?:${DECLARATION_KEYWORDS})\\s+${name}${end}`,
    `\\bfunc\\s*\\([^)]*\\)\\s*${name}${end}`,
    `^\\s*(?:(?:${METHOD_MODIFIERS})\\s+)*\\*?${name}\\s*(?:<[^>]*>)?\\s*\\([^)]*\\)\\s*(?::[^=;]+)?\\{\\s*$`,
    `^\\s*readonly\\s+${name}\\s*[?:]`,
    `^${name}\\s*=(?!=)`,
  ];
}

/** The folder of a repository-relative path, as a pathspec git can search; null for the root. */
export function symbolSearchFolder(path: string | undefined): string | null {
  if (path === undefined || path.startsWith("/") || path.split("/").includes("..")) return null;
  const slash = path.lastIndexOf("/");
  return slash <= 0 ? null : path.slice(0, slash + 1);
}
