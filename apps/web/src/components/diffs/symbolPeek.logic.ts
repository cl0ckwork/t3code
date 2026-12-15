import type { ProjectSymbolMatch } from "@t3tools/contracts";
import { isTestChangedFile } from "@t3tools/shared/changedFileKind";

const IDENTIFIER = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;
// Words that are never worth a lookup: keywords and literals every language repeats.
const SKIPPED_WORDS = new Set([
  "abstract",
  "any",
  "as",
  "async",
  "await",
  "bigint",
  "boolean",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "declare",
  "def",
  "default",
  "delete",
  "do",
  "elif",
  "else",
  "enum",
  "export",
  "extends",
  "False",
  "false",
  "fn",
  "for",
  "from",
  "func",
  "function",
  "get",
  "if",
  "impl",
  "implements",
  "import",
  "in",
  "instanceof",
  "interface",
  "keyof",
  "lambda",
  "let",
  "match",
  "mod",
  "mut",
  "never",
  "new",
  "nil",
  "None",
  "null",
  "number",
  "object",
  "of",
  "override",
  "pass",
  "private",
  "protected",
  "pub",
  "public",
  "readonly",
  "return",
  "satisfies",
  "self",
  "set",
  "static",
  "string",
  "struct",
  "super",
  "switch",
  "symbol",
  "this",
  "throw",
  "trait",
  "True",
  "true",
  "try",
  "type",
  "typeof",
  "undefined",
  "unknown",
  "use",
  "var",
  "void",
  "while",
  "with",
  "yield",
]);

export function symbolFromToken(tokenText: string): string | null {
  const text = tokenText.trim();
  return IDENTIFIER.test(text) && !SKIPPED_WORDS.has(text) && text.length <= 128 ? text : null;
}

/**
 * The server already lists definitions, references, imports, then mentions in text. Within each kind, a file in
 * the diff under review comes first, then a file beside the one clicked, then the rest. Matches in tests and test
 * support (the same rule as "Hide test files") are split off so they can sit apart, after everything else.
 */
export function rankSymbolMatches(
  matches: ReadonlyArray<ProjectSymbolMatch>,
  diffPaths: ReadonlySet<string>,
  fromPath: string,
): { readonly code: Array<ProjectSymbolMatch>; readonly tests: Array<ProjectSymbolMatch> } {
  const folder = fromPath.includes("/") ? fromPath.slice(0, fromPath.lastIndexOf("/") + 1) : "";
  const proximity = (match: ProjectSymbolMatch) =>
    diffPaths.has(match.path) ? 0 : folder !== "" && match.path.startsWith(folder) ? 1 : 2;
  const kindOrder = { definition: 0, reference: 1, import: 2, mention: 3 } as const;
  const ranked = matches.toSorted(
    (left, right) =>
      kindOrder[left.kind] - kindOrder[right.kind] || proximity(left) - proximity(right),
  );
  return {
    code: ranked.filter((match) => !isTestChangedFile(match.path)),
    tests: ranked.filter((match) => isTestChangedFile(match.path)),
  };
}

const IDENTIFIER_CHARACTER = /[\p{L}\p{N}_$]/u;

/** Where `symbol` stands as a whole word in `line`, the way the server matched it. */
export function symbolRanges(line: string, symbol: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  for (let start = line.indexOf(symbol); start !== -1; start = line.indexOf(symbol, start + 1)) {
    const end = start + symbol.length;
    const before = line[start - 1];
    const after = line[end];
    if (
      (before === undefined || !IDENTIFIER_CHARACTER.test(before)) &&
      (after === undefined || !IDENTIFIER_CHARACTER.test(after))
    ) {
      ranges.push({ start, end });
    }
  }
  return ranges;
}
