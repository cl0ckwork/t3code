import type { AnnotationSide, TokenEventBase } from "@pierre/diffs";
import type { EnvironmentId, ProjectSymbolMatch, ProjectSymbolMatchKind } from "@t3tools/contracts";
import { plural, part, useGT } from "gt-react";
import { FlaskConicalIcon } from "lucide-react";
import { useState } from "react";

import { useRenderedAppearance } from "~/hooks/useTheme";
import { cn } from "~/lib/utils";
import { useFilesystemReadAccess } from "~/state/filesystem";
import { projectSymbolSearch } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";
import { Popover, PopoverPopup } from "../ui/popover";
import { HighlightedSearchLine } from "../search/HighlightedSearchLine";
import { Spinner } from "../ui/spinner";
import { rankSymbolMatches, symbolFromToken, symbolRanges } from "./symbolPeek.logic";

export interface SymbolPeekTarget {
  readonly environmentId: EnvironmentId;
  /** The folder diff paths are relative to; matches come back relative to it too. */
  readonly cwd: string;
  /** The commit each side of the diff shows; a side without one searches the checkout. */
  readonly revisions?: { readonly additions?: string; readonly deletions?: string };
  readonly diffPaths: ReadonlySet<string>;
  readonly onOpenMatch: (match: ProjectSymbolMatch, inDiff: boolean) => void;
}

interface PeekRequest {
  readonly symbol: string;
  readonly anchor: HTMLElement;
  readonly fromPath: string;
  readonly revision: string | undefined;
}

type TokenClickContext =
  | { readonly type: "diff"; readonly item: { readonly fileDiff: { readonly name: string } } }
  | { readonly type: "file"; readonly item: { readonly file: { readonly name: string } } };

const SHOWN_MATCHES_PER_SECTION = 40;

const KIND_MARK: Record<ProjectSymbolMatchKind, string> = {
  definition: "border-violet-500",
  reference: "border-info",
  import: "border-warning",
  mention: "border-muted-foreground/40",
};

/** The folder's last segment stays whole so a long path loses its middle, not its end. */
function splitPath(path: string): {
  readonly folderHead: string;
  readonly folderTail: string;
  readonly file: string;
} {
  const slash = path.lastIndexOf("/");
  const folder = path.slice(0, slash + 1);
  const tailStart = folder.lastIndexOf("/", folder.length - 2) + 1;
  return {
    folderHead: folder.slice(0, tailStart),
    folderTail: folder.slice(tailStart),
    file: path.slice(slash + 1),
  };
}

/** Cmd/Ctrl-click on an identifier in a diff opens a peek of where it is defined and used. */
export function useSymbolPeek(target: SymbolPeekTarget | null) {
  const [request, setRequest] = useState<PeekRequest | null>(null);
  const onTokenClick =
    target === null
      ? undefined
      : (
          props: TokenEventBase & { readonly side?: AnnotationSide },
          event: MouseEvent,
          context: TokenClickContext,
        ) => {
          if (!(event.metaKey || event.ctrlKey)) return;
          const symbol = symbolFromToken(props.tokenText);
          if (symbol === null) return;
          event.preventDefault();
          event.stopPropagation();
          setRequest({
            symbol,
            anchor: props.tokenElement,
            fromPath: context.type === "diff" ? context.item.fileDiff.name : context.item.file.name,
            revision: target.revisions?.[props.side ?? "additions"],
          });
        };
  const peek =
    target !== null && request !== null ? (
      <SymbolPeekPopover
        key={`${request.symbol}\0${request.fromPath}\0${request.revision ?? ""}`}
        target={target}
        request={request}
        onClose={() => setRequest(null)}
      />
    ) : null;
  return { onTokenClick, peek };
}

function SymbolPeekPopover({
  target,
  request,
  onClose,
}: {
  readonly target: SymbolPeekTarget;
  readonly request: PeekRequest;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const appearance = useRenderedAppearance();
  const access = useFilesystemReadAccess(target.environmentId);
  const result = useEnvironmentQuery(
    access.canReadFiles
      ? projectSymbolSearch({
          environmentId: target.environmentId,
          input: {
            cwd: target.cwd,
            symbol: request.symbol,
            nearPath: request.fromPath,
            ...(request.revision === undefined ? {} : { revision: request.revision }),
          },
        })
      : null,
  );
  const ranked =
    result.data === null
      ? { code: [], tests: [] }
      : rankSymbolMatches(result.data.matches, target.diffPaths, request.fromPath);
  const byKind = (kind: ProjectSymbolMatchKind) =>
    ranked.code.filter((match) => match.kind === kind);
  const sections = [
    {
      key: "definition",
      mark: "definition" as const,
      title: gt`Definitions`,
      matches: byKind("definition"),
    },
    {
      key: "reference",
      mark: "reference" as const,
      title: gt`Usages`,
      matches: byKind("reference"),
    },
    { key: "import", mark: "import" as const, title: gt`Imports`, matches: byKind("import") },
    {
      key: "mention",
      mark: "mention" as const,
      title: gt`Mentions in text`,
      matches: byKind("mention"),
    },
    { key: "tests", mark: null, title: gt`Tests`, matches: ranked.tests },
  ].filter((section) => section.matches.length > 0);
  const searchedCheckoutInstead =
    request.revision !== undefined && result.data?.snapshot === "checkout";

  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <PopoverPopup
        anchor={request.anchor}
        side="bottom"
        align="start"
        width="lg"
        padding="compact"
        className="w-[min(36rem,calc(100vw-2rem))]"
      >
        <div className="flex min-w-0 flex-col gap-2 text-xs">
          <div className="flex items-center gap-2">
            <code className="truncate font-mono font-medium text-foreground">{request.symbol}</code>
            {result.isPending ? <Spinner className="size-3" /> : null}
            {result.data !== null ? (
              <span className="ml-auto shrink-0 text-muted-foreground">
                {gt`${plural(
                  { count: result.data.matches.length },
                  {
                    one: part`${{ count: result.data.matches.length }} match`,
                    other: part`${{ count: result.data.matches.length }} matches`,
                  },
                )}`}
              </span>
            ) : null}
          </div>
          {!access.canReadFiles && !access.isPending ? (
            <p className="text-muted-foreground">{gt`You need file access on this environment to look up symbols.`}</p>
          ) : null}
          {result.error !== null ? <p className="text-destructive">{result.error}</p> : null}
          {searchedCheckoutInstead ? (
            <p className="text-muted-foreground">
              {gt`This commit is not available, so the results come from the local checkout.`}
            </p>
          ) : null}
          {result.data !== null && result.data.matches.length === 0 ? (
            <p className="text-muted-foreground">{gt`No matches found.`}</p>
          ) : null}
          <div className="flex max-h-80 flex-col gap-2 overflow-y-auto">
            {sections.map((section) => {
              const isTests = section.mark === null;
              const inDiffCount = section.matches.filter((match) =>
                target.diffPaths.has(match.path),
              ).length;
              return (
                <section
                  key={section.key}
                  className={cn(
                    "flex flex-col gap-0.5",
                    isTests && "mt-1 border-t border-border/60 pt-2",
                  )}
                >
                  <h3 className="flex items-center gap-1.5 px-1 pb-0.5 font-medium text-muted-foreground">
                    {section.mark === null ? (
                      <FlaskConicalIcon className="size-3 shrink-0" aria-hidden />
                    ) : (
                      <span
                        className={cn(
                          "size-2 shrink-0 rounded-full border-2",
                          KIND_MARK[section.mark],
                        )}
                      />
                    )}
                    {section.title}
                    {isTests ? <span className="font-normal">{section.matches.length}</span> : null}
                    {inDiffCount > 0 && !isTests ? (
                      <span className="font-normal text-success">
                        {gt({
                          context: "how many matches are in files of the diff being reviewed",
                        })`${{
                          count: inDiffCount,
                        }} in diff`}
                      </span>
                    ) : null}
                  </h3>
                  {section.matches.slice(0, SHOWN_MATCHES_PER_SECTION).map((match) => (
                    <SymbolMatchRow
                      key={`${match.path}:${match.lineNumber}`}
                      match={match}
                      symbol={request.symbol}
                      inDiff={target.diffPaths.has(match.path)}
                      isTest={isTests}
                      theme={appearance}
                      onOpen={() => {
                        target.onOpenMatch(match, target.diffPaths.has(match.path));
                        onClose();
                      }}
                    />
                  ))}
                </section>
              );
            })}
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function SymbolMatchRow({
  match,
  symbol,
  inDiff,
  isTest,
  theme,
  onOpen,
}: {
  readonly match: ProjectSymbolMatch;
  readonly symbol: string;
  readonly inDiff: boolean;
  readonly isTest: boolean;
  readonly theme: ReturnType<typeof useRenderedAppearance>;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const { folderHead, folderTail, file } = splitPath(match.path);
  const line = match.lineContent.trim();
  return (
    <button
      type="button"
      className={cn(
        "flex min-w-0 flex-col items-start rounded-r-md border-l-2 py-1 pr-1 pl-2 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none",
        isTest
          ? "border-muted-foreground/30 opacity-60 hover:opacity-100 focus-visible:opacity-100"
          : KIND_MARK[match.kind],
        inDiff && !isTest && "bg-success/8",
      )}
      onClick={onOpen}
    >
      <span className="flex w-full min-w-0 items-center gap-1.5">
        <span className="max-w-full shrink-0 truncate font-medium text-foreground">
          {file}
          <span className="font-normal text-muted-foreground">:{match.lineNumber}</span>
        </span>
        <span className="flex min-w-0 text-muted-foreground/60">
          <span className="min-w-0 truncate">{folderHead}</span>
          <span className="shrink-0">{folderTail}</span>
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {isTest ? (
            <span className="rounded-sm bg-muted px-1 text-2xs font-medium text-muted-foreground">
              {gt({ context: "match is in a test file" })`Tests`}
            </span>
          ) : null}
          {inDiff ? (
            <span className="rounded-sm bg-success/16 px-1 text-2xs font-medium text-success">
              {gt({ context: "file is part of the diff being reviewed" })`In diff`}
            </span>
          ) : null}
        </span>
      </span>
      <code className="w-full truncate font-mono whitespace-pre">
        <HighlightedSearchLine
          match={{
            path: match.path,
            lineNumber: match.lineNumber,
            lineContent: line,
            matchRanges: symbolRanges(line, symbol),
          }}
          path={match.path}
          theme={theme}
        />
      </code>
    </button>
  );
}
