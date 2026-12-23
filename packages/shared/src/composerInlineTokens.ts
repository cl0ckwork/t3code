import { collectComposerContextReferences } from "./composerContextReferences.ts";
import { composerFileLinkPath } from "./composerTrigger.ts";
import { SCRIPT_PUNCTUATION } from "./markdownLinks.ts";
import { fileBasename } from "./path.ts";

// A transcript can shift an open chip. Only follow it if exactly one side still anchors it.
export function resolveComposerChipRange(
  original: string,
  current: string,
  { source, start, end }: { readonly source: string; readonly start: number; readonly end: number },
) {
  if (original.slice(start, end) !== source) return null;
  if (current === original) return { current, start, end };
  const before = current.startsWith(original.slice(0, end));
  const after = current.endsWith(original.slice(start));
  if (before === after) return null;
  const offset = after ? current.length - original.length : 0;
  return { current, start: start + offset, end: end + offset };
}

/** The formulas a Markdown parser finds in text, as source offsets. */
export type FindMathRanges = (
  text: string,
) => ReadonlyArray<{ readonly start: number; readonly end: number }>;

export type ComposerInlineToken =
  | {
      readonly type: "mention";
      readonly value: string;
      readonly source: string;
      readonly start: number;
      readonly end: number;
    }
  | {
      readonly type: "skill";
      readonly value: string;
      readonly source: string;
      readonly start: number;
      readonly end: number;
    };

export interface CollectComposerInlineTokensOptions {
  readonly preserveTrailingFrom?: ReadonlyArray<ComposerInlineToken>;
  /**
   * Frontends may render known provider slash skills as inline chips. This is
   * intentionally opt-in: server-side skill extraction remains `$`-only so a
   * provider command such as `/plan` can never become a Codex skill input.
   */
  readonly knownSlashSkillNames?: ReadonlySet<string>;
  /** Formulas keep their literal tokens; without it, nothing is read as math. */
  readonly findMath?: FindMathRanges;
  /** The text's own `collectComposerContextReferences` result, when the caller already has it. */
  readonly contextReferences?: ReadonlyArray<{ start: number; end: number }>;
}

interface MarkdownCodeRange {
  readonly start: number;
  readonly end: number;
  readonly isUnclosed: boolean;
}

function isEscaped(text: string, index: number): boolean {
  let slashCount = 0;
  for (let cursor = index - 1; cursor >= 0 && text[cursor] === "\\"; cursor -= 1) {
    slashCount += 1;
  }
  return slashCount % 2 === 1;
}

function lineEndAfter(text: string, start: number): number {
  const newline = text.indexOf("\n", start);
  return newline === -1 ? text.length : newline + 1;
}

function isBlankLineAt(text: string, start: number): boolean {
  let index = start;
  while (text[index] === " " || text[index] === "\t") index += 1;
  return index === text.length || text[index] === "\n";
}

// Source ranges where composer syntax is literal code. A full Markdown parser would be heavier
// on every draft update and would not keep the exact source ranges inline chips need.
function collectMarkdownCodeRanges(text: string): ReadonlyArray<MarkdownCodeRange> {
  const fencedRanges: MarkdownCodeRange[] = [];
  let lineStart = 0;
  let openFence: { readonly marker: string; readonly start: number } | undefined;

  while (lineStart < text.length) {
    const lineEnd = lineEndAfter(text, lineStart);
    const line = text.slice(lineStart, lineEnd);
    const fence = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line);

    if (!openFence) {
      if (fence && !isEscaped(text, lineStart + (fence[0].length - (fence[1]?.length ?? 0)))) {
        openFence = { marker: fence[1] ?? "", start: lineStart };
      }
    } else if (fence) {
      const marker = fence[1] ?? "";
      if (
        marker[0] === openFence.marker[0] &&
        marker.length >= openFence.marker.length &&
        /^[ \t]*(?:\n|$)/.test(line.slice(fence[0].length))
      ) {
        fencedRanges.push({ start: openFence.start, end: lineEnd, isUnclosed: false });
        openFence = undefined;
      }
    }

    lineStart = lineEnd;
  }

  if (openFence) {
    fencedRanges.push({ start: openFence.start, end: text.length, isUnclosed: true });
  }

  const inlineRanges: MarkdownCodeRange[] = [];
  let cursor = 0;
  let fenceIndex = 0;
  let openInline: { readonly marker: string; readonly start: number } | undefined;
  while (cursor < text.length) {
    let fencedRange = fencedRanges[fenceIndex];
    while (fencedRange && fencedRange.end <= cursor) {
      fenceIndex += 1;
      fencedRange = fencedRanges[fenceIndex];
    }
    if (fencedRange && fencedRange.start <= cursor) {
      cursor = fencedRange.end;
      continue;
    }

    // Inline code cannot cross a paragraph break, so a span still being typed ends at a blank line.
    if (openInline && text[cursor] === "\n" && isBlankLineAt(text, cursor + 1)) {
      inlineRanges.push({ start: openInline.start, end: cursor + 1, isUnclosed: true });
      openInline = undefined;
      cursor += 1;
      continue;
    }

    if (text[cursor] !== "`" || isEscaped(text, cursor)) {
      cursor += 1;
      continue;
    }

    let markerEnd = cursor + 1;
    while (text[markerEnd] === "`") {
      markerEnd += 1;
    }
    const marker = text.slice(cursor, markerEnd);

    if (!openInline) {
      openInline = { marker, start: cursor };
    } else if (marker === openInline.marker) {
      inlineRanges.push({ start: openInline.start, end: markerEnd, isUnclosed: false });
      openInline = undefined;
    }
    cursor = markerEnd;
  }

  if (openInline) {
    inlineRanges.push({ start: openInline.start, end: text.length, isUnclosed: true });
  }

  return [...fencedRanges, ...inlineRanges].sort((left, right) => left.start - right.start);
}

function rangeOverlapsMarkdownCode(
  ranges: ReadonlyArray<MarkdownCodeRange>,
  start: number,
  end: number,
): boolean {
  return ranges.some((range) => start < range.end && end > range.start);
}

/** True when the composer cursor is inside a fenced or inline Markdown code span. */
export function isComposerMarkdownCodePosition(text: string, position: number): boolean {
  const cursor = Math.max(0, Math.min(text.length, Math.floor(position)));
  return collectMarkdownCodeRanges(text).some(
    (range) =>
      range.start <= cursor && (cursor < range.end || (range.isUnclosed && cursor === range.end)),
  );
}

export const SKILL_TRAILING_PUNCTUATION = `*~.,;:!?…)]}"'’”»`;
const SKILL_TRAILING_END = String.raw`\s|$|${SCRIPT_PUNCTUATION.source}`;
export const SKILL_TRAILING_BOUNDARY = String.raw`(?=${SKILL_TRAILING_END}|[${SKILL_TRAILING_PUNCTUATION.replace("]", "\\]")}]+(?=${SKILL_TRAILING_END}))`;
// Amounts and ranges of them (`$20k`, `$40mn`, `$50-100k`) are money, as in composerTrigger.ts.
const AMOUNT = String.raw`[0-9][0-9_]*(?:[kK]|[mMbBtT]n?|[eE][0-9]+)?`;
// Bold, italic and strikethrough markers may wrap a skill (`**$review**`), as they do a file link.
const SKILL_MENTION_SOURCE = String.raw`((?:^|\s|${SCRIPT_PUNCTUATION.source})[*~]*)\p{Sc}(?!${AMOUNT}(?:-${AMOUNT})?(?![a-zA-Z0-9_-]|:[a-zA-Z0-9_-]))(?=[a-zA-Z0-9:_-]*[a-zA-Z])([a-zA-Z0-9][a-zA-Z0-9_-]*(?::[a-zA-Z0-9_-]+)*)`;
// Keep bare `$name` and `$name:` unchipped at end-of-input while typing.
const SKILL_TOKEN_REGEX = new RegExp(
  `${SKILL_MENTION_SOURCE}(?!(?::)?$)${SKILL_TRAILING_BOUNDARY}`,
  "gu",
);
export const SKILL_MENTION_PATTERN = new RegExp(
  `${SKILL_MENTION_SOURCE}${SKILL_TRAILING_BOUNDARY}`,
  "gu",
);
const SLASH_SKILL_TOKEN_REGEX = new RegExp(
  String.raw`((?:^|\s|${SCRIPT_PUNCTUATION.source})[*~]*)\/([a-zA-Z][a-zA-Z0-9_-]*(?::[a-zA-Z0-9_-]+)*)(?!(?::)?$)${SKILL_TRAILING_BOUNDARY}`,
  "gu",
);
// Markers that wrap a formula from the left: `($x$)`, `（$x$）`, `**$a + b$**`.
const FORMULA_OPEN_MARKERS = "(（*~";
const WRAPPED_FORMULA_REGEX = /\$\$[^$]+\$\$|\$(?!\s)[^$\r\n]*[^$\s]\$/y;
const MENTION_TOKEN_REGEX = /(^|\s)@(?:"((?:\\.|[^"\\])*)"|([^\s@"]+))(?=\s)/g;
// Bound unmatched-bracket rescans to avoid quadratic work; only basenames survive, and common filesystems cap them at 255.
const MAX_FILE_LINK_LABEL_LENGTH = 512;
// Sentence punctuation typed after a chip, as in `[a.md](a.md). Thanks`, is not part of the link, nor are bold, italic or strikethrough markers (`**[a.md](a.md)**`) or wrapping parentheses (`([a.md](a.md))`) or guillemets, single guillemets and German or Danish quotes (`«[a.md](a.md)»`, `‹[a.md](a.md)›`, `„[a.md](a.md)“`).
// Full-width punctuation bounds the link without a space, as CJK text writes `（[a.md](a.md)）。谢谢`.
const MENTION_TRAILING_CHARS = ".,!?;:…’”»›";
const FILE_LINK_TRAILING_CHARS = `*~)"'«“‘‹${MENTION_TRAILING_CHARS}`;
const FILE_LINK_OPEN_REGEX = new RegExp(
  `((?:^|\\s|${SCRIPT_PUNCTUATION.source})[(*~"'“‘«»„‚‹›]*)\\[((?:\\\\.|&#9[13];|&(?!#9[13];)|[^[\\]\\\\&]){0,${MAX_FILE_LINK_LABEL_LENGTH}})\\]\\(`,
  "gu",
);
const FILE_LINK_DESTINATION_REGEX = new RegExp(
  `([^)\\s]+)\\)(?=[${FILE_LINK_TRAILING_CHARS}]*(?:\\s|${SCRIPT_PUNCTUATION.source}))`,
  "uy",
);
const FILE_LINK_DESTINATION_RUN_REGEX = /[^)\s]*/y;
// One class, disjoint from SCRIPT_PUNCTUATION, so the repetition cannot backtrack exponentially.
const TRAILING_TOKEN_DELIMITER_REGEX = new RegExp(
  `^(?:[${FILE_LINK_TRAILING_CHARS}]|${SCRIPT_PUNCTUATION.source})*$`,
  "u",
);
const URI_SCHEME_REGEX = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const WINDOWS_DRIVE_PATH_REGEX = /^[A-Za-z]:[\\/]/;
const SCOPED_PACKAGE_REFERENCE_REGEX =
  /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*(?:\/[^\s@"]+)*$/;
const DECORATOR_CALL_REFERENCE_REGEX = /^[\p{ID_Start}_$][\p{ID_Continue}.$\u200c\u200d]*\(/u;
const MENTION_TRAILING_PUNCTUATION_REGEX = new RegExp(
  `[${MENTION_TRAILING_CHARS}]|${SCRIPT_PUNCTUATION.source}`,
  "u",
);

function stripTrailingMentionPunctuation(path: string): string {
  let end = path.length;
  const extraCloseParens = { ")": 0, "）": 0 };
  for (const char of path) {
    if (char === ")" || char === "）") extraCloseParens[char] += 1;
    else if (char === "(") extraCloseParens[")"] -= 1;
    else if (char === "（") extraCloseParens["）"] -= 1;
  }
  while (end > 0) {
    const char = path[end - 1] ?? "";
    if (char === ")" || char === "）") {
      if (extraCloseParens[char] <= 0) break;
      extraCloseParens[char] -= 1;
    } else if (char === "（" || !MENTION_TRAILING_PUNCTUATION_REGEX.test(char)) break;
    end -= 1;
  }
  return path.slice(0, end);
}

// Full-width punctuation starts a link without a space, so unclosed links in CJK text would rescan
// to the same `)` or whitespace from every mark. A destination that failed there fails the same
// way for each later link whose destination starts before it, so those are skipped.
function* fileLinkMatches(text: string) {
  if (!text.includes("](")) return;
  const open = new RegExp(FILE_LINK_OPEN_REGEX);
  let failedThrough = -1;
  for (let match = open.exec(text); match; match = open.exec(text)) {
    const destinationStart = match.index + match[0].length;
    FILE_LINK_DESTINATION_REGEX.lastIndex = destinationStart;
    const destination =
      destinationStart > failedThrough ? FILE_LINK_DESTINATION_REGEX.exec(text) : null;
    if (!destination) {
      if (destinationStart > failedThrough) {
        FILE_LINK_DESTINATION_RUN_REGEX.lastIndex = destinationStart;
        FILE_LINK_DESTINATION_RUN_REGEX.exec(text);
        failedThrough = FILE_LINK_DESTINATION_RUN_REGEX.lastIndex;
      }
      open.lastIndex = match.index + 1;
      continue;
    }
    open.lastIndex = FILE_LINK_DESTINATION_REGEX.lastIndex;
    yield {
      index: match.index,
      prefix: match[1] ?? "",
      label: match[2] ?? "",
      encodedPath: destination[1] ?? "",
      end: open.lastIndex,
    };
  }
}

function collectMentionTokens(text: string): ComposerInlineToken[] {
  const matches: ComposerInlineToken[] = [];

  for (const match of fileLinkMatches(text)) {
    const { prefix } = match;
    const label = match.label.replace(
      /\\(.)|&#9(1|3);/g,
      (_match, escaped?: string, code?: string) => escaped ?? (code === "1" ? "[" : "]"),
    );
    const { encodedPath } = match;
    if (encodedPath.startsWith("//")) {
      continue;
    }
    let path = encodedPath;
    try {
      path = decodeURIComponent(encodedPath);
    } catch {}
    const hasExternalScheme = URI_SCHEME_REGEX.test(path) && !WINDOWS_DRIVE_PATH_REGEX.test(path);
    path = composerFileLinkPath(encodedPath, path);
    const separatorIndex = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
    const basename = separatorIndex >= 0 ? path.slice(separatorIndex + 1) : path;
    if (!path || hasExternalScheme || label !== basename) {
      continue;
    }
    const start = match.index + prefix.length;
    const { end } = match;
    matches.push({
      type: "mention",
      value: path,
      source: text.slice(start, end),
      start,
      end,
    });
  }

  if (text.includes("@")) {
    for (const match of text.matchAll(MENTION_TOKEN_REGEX)) {
      const fullMatch = match[0];
      const prefix = match[1] ?? "";
      const quotedPath = match[2];
      const rawPath = match[3] ?? "";
      const path =
        quotedPath !== undefined
          ? quotedPath.replace(/\\(["\\])/g, "$1")
          : stripTrailingMentionPunctuation(rawPath);
      if (
        !path ||
        (quotedPath === undefined &&
          (SCOPED_PACKAGE_REFERENCE_REGEX.test(path) || DECORATOR_CALL_REFERENCE_REGEX.test(path)))
      ) {
        continue;
      }
      const start = (match.index ?? 0) + prefix.length;
      const trimmed = quotedPath === undefined ? rawPath.length - path.length : 0;
      const end = start + fullMatch.length - prefix.length - trimmed;
      matches.push({
        type: "mention",
        value: path,
        source: text.slice(start, end),
        start,
        end,
      });
    }
  }

  return matches;
}

/**
 * Formulas in composer text, ignoring `$` and `\[` inside file links such as `posts.$postId.tsx`
 * and `t3-context://` references. Links are masked with letters, not spaces, so a leading link
 * cannot become an indented code block. Bare `@path` mentions stay unmasked so `@README.md$` can
 * still close a formula.
 */
export function composerMathRanges(
  text: string,
  findMath: FindMathRanges,
  mentions: ReadonlyArray<ComposerInlineToken> = collectMentionTokens(text),
  contextReferences: ReadonlyArray<{
    start: number;
    end: number;
  }> = collectComposerContextReferences(text),
) {
  const links = [
    ...mentions.filter((mention) => mention.type === "mention" && mention.source.startsWith("[")),
    ...contextReferences,
  ];
  let masked = "";
  let maskedThrough = 0;
  for (const { start, end } of links.sort((a, b) => a.start - b.start)) {
    if (end <= maskedThrough) continue;
    masked += text.slice(maskedThrough, start) + "x".repeat(end - Math.max(start, maskedThrough));
    maskedThrough = end;
  }
  masked += text.slice(maskedThrough);
  // CJK writes `$a，$b` without an ASCII space; after a `$` on the same line, read the mark as one
  // so the skill's `$` cannot close a formula (the earlier `$` keeps the line from indenting).
  masked = masked.replace(SKILL_MENTION_PATTERN, (match, prefix: string, _: string, at: number) => {
    if (!/^[^ \r\n]/.test(prefix) || match[prefix.length] !== "$") return match;
    const opener = masked.lastIndexOf("$", at);
    return opener >= 0 && !/[\r\n]/.test(masked.slice(opener, at)) ? ` ${match.slice(1)}` : match;
  });
  // A `$` after emphasis markers opens a skill (`*$review*`), so a formula closing on it is prose.
  const markedSkills = new Set(
    [...text.matchAll(SKILL_MENTION_PATTERN)]
      .filter((match) => /[*~]$/.test(match[1] ?? ""))
      .map((match) => match.index + (match[1] ?? "").length),
  );
  // `$20 ($x$)` and `$review **$x$**` pair the stray `$` with the wrapped formula's opening `$`.
  // No formula ends in `(`, and emphasis closing right after a formula wraps it, so read again
  // with those markers as spaces. That reading stands only if each such `$` then opens a formula
  // and every other formula survives (`$2 + ($是$x$` would lose `$x$`).
  let ranges = findMath(masked);
  const openers = new Set<number>();
  let unwrapped = "";
  let cursor = 0;
  for (const { end } of ranges) {
    const opener = end - 1;
    let from = opener;
    while (from > cursor && FORMULA_OPEN_MARKERS.includes(masked.charAt(from - 1))) from -= 1;
    // Markers open after a space or script punctuation; full-width `（` needs neither.
    if (
      from > 0 &&
      !/\s/.test(masked.charAt(from - 1)) &&
      !SCRIPT_PUNCTUATION.test(masked.charAt(from - 1))
    ) {
      from = masked.indexOf("（", from);
    }
    if (from < 0 || from >= opener) continue;
    WRAPPED_FORMULA_REGEX.lastIndex = opener;
    if (!WRAPPED_FORMULA_REGEX.test(masked)) continue;
    const markers = masked.slice(from, opener);
    const mirrored = [...markers].reverse().join("");
    if (!/[(（]/.test(markers) && !masked.startsWith(mirrored, WRAPPED_FORMULA_REGEX.lastIndex)) {
      continue;
    }
    openers.add(opener);
    unwrapped += masked.slice(cursor, from) + " ".repeat(markers.length);
    cursor = opener;
  }
  if (openers.size > 0) {
    const reread = findMath(unwrapped + masked.slice(cursor));
    const ends = new Map(reread.map(({ start, end }) => [start, end]));
    // Some parsers read `($$x$$)` after a stray `$` as `$x$`; that one may grow into `$$x$$`.
    let wrappedEnd = 0;
    const stands = ranges.every(({ start, end }) => {
      if (!openers.has(end - 1)) {
        if (markedSkills.has(end - 1) || ends.get(start) === end) return true;
        // `($x$+$y$)` also pairs `$x$`'s closing `$` with `$y$`'s opening one. A formula has a
        // letter or digit; the `+` joining two formulas does not.
        const joinsFormulas =
          start === wrappedEnd - 1 && !/[\p{L}\p{N}]/u.test(masked.slice(start + 1, end - 1));
        if (!joinsFormulas) return end <= wrappedEnd;
      }
      wrappedEnd = ends.get(end - 1) ?? 0;
      return wrappedEnd > 0;
    });
    if (stands) ranges = reread;
  }
  ranges = ranges.filter(({ end }) => !markedSkills.has(end - 1));
  return ranges.map(({ start, end }) => ({
    start,
    end,
    source: text.slice(start, end),
  }));
}

export function collectComposerInlineTokens(
  text: string,
  options: CollectComposerInlineTokensOptions = {},
): ReadonlyArray<ComposerInlineToken> {
  const markdownCodeRanges = collectMarkdownCodeRanges(text);
  const matches = collectMentionTokens(text).filter(
    (match) => !rangeOverlapsMarkdownCode(markdownCodeRanges, match.start, match.end),
  );

  if (/\p{Sc}/u.test(text)) {
    for (const match of text.matchAll(SKILL_TOKEN_REGEX)) {
      const fullMatch = match[0];
      const prefix = match[1] ?? "";
      const value = match[2] ?? "";
      if (!value) {
        continue;
      }
      const start = (match.index ?? 0) + prefix.length;
      const end = start + fullMatch.length - prefix.length;
      if (rangeOverlapsMarkdownCode(markdownCodeRanges, start, end)) {
        continue;
      }
      matches.push({
        type: "skill",
        value,
        source: text.slice(start, end),
        start,
        end,
      });
    }
  }

  const knownSlashSkillNames = options.knownSlashSkillNames;
  if (knownSlashSkillNames && knownSlashSkillNames.size > 0) {
    for (const match of text.matchAll(SLASH_SKILL_TOKEN_REGEX)) {
      const fullMatch = match[0];
      const prefix = match[1] ?? "";
      const value = match[2] ?? "";
      if (!value || !knownSlashSkillNames.has(value)) {
        continue;
      }
      const start = (match.index ?? 0) + prefix.length;
      const end = start + fullMatch.length - prefix.length;
      if (rangeOverlapsMarkdownCode(markdownCodeRanges, start, end)) {
        continue;
      }
      matches.push({
        type: "skill",
        value,
        source: text.slice(start, end),
        start,
        end,
      });
    }
  }

  for (const token of options.preserveTrailingFrom ?? []) {
    if (
      token.end === text.length &&
      text.slice(token.start, token.end) === token.source &&
      !rangeOverlapsMarkdownCode(markdownCodeRanges, token.start, token.end) &&
      !matches.some(
        (match) =>
          match.type === token.type && match.start === token.start && match.end === token.end,
      )
    ) {
      matches.push(token);
    }
  }

  // TeX can contain literal skill and file tokens, especially inside \text{}.
  // They remain formula source rather than becoming composer context chips.
  // Confirmed trailing file links are masked too, so a kept chip is not read as TeX.
  const math =
    matches.length > 0 && options.findMath
      ? composerMathRanges(text, options.findMath, matches, options.contextReferences)
      : [];
  const sorted = excludeOverlappingRanges(matches, math).sort(
    (left, right) => left.start - right.start || right.end - left.end,
  );
  const resolved: ComposerInlineToken[] = [];
  let cursor = 0;
  for (const token of sorted) {
    if (token.start < cursor) {
      continue;
    }
    resolved.push(token);
    cursor = token.end;
  }
  return resolved;
}

/** Items that overlap none of the `excluded` ranges, in their original order. */
export function excludeOverlappingRanges<
  T extends { readonly start: number; readonly end: number },
>(
  items: ReadonlyArray<T>,
  excluded: ReadonlyArray<{ readonly start: number; readonly end: number }>,
): T[] {
  if (items.length === 0 || excluded.length === 0) return [...items];
  const sorted = [...excluded].sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Array<{ start: number; end: number }> = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last && range.start < last.end) {
      if (range.end > last.end) last.end = range.end;
    } else {
      merged.push({ start: range.start, end: range.end });
    }
  }
  return items.filter((item) => {
    let low = 0;
    let high = merged.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (merged[mid]!.end > item.start) high = mid;
      else low = mid + 1;
    }
    const range = merged[low];
    return range === undefined || range.start >= item.end;
  });
}

/**
 * Sending trims the space that confirms a trailing chip, so a sent prompt reopened for editing
 * gets it back. `collect` is the composer's own token reader, which waits for that space.
 */
export function restoreTrailingTokenSpace(
  text: string,
  collect: (text: string) => ReadonlyArray<{ readonly end: number }>,
): string {
  const endsInToken = (value: string) =>
    collect(value).some((token) => TRAILING_TOKEN_DELIMITER_REGEX.test(text.slice(token.end)));
  return !endsInToken(text) && endsInToken(`${text} `) ? `${text} ` : text;
}

/** Shows each `@`-file link by its file name, as its composer chip does, for one-line previews. */
export function composerFileLinksToPlainText(text: string): string {
  let result = "";
  let cursor = 0;
  // The composer reads a link as a mention only before whitespace, so one may end the text.
  for (const token of collectMentionTokens(`${text} `)) {
    if (!token.source.startsWith("[")) continue;
    result += text.slice(cursor, token.start) + fileBasename(token.value);
    cursor = token.end;
  }
  return result + text.slice(cursor);
}
