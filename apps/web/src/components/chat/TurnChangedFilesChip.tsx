import type { RunId } from "@t3tools/contracts";
import { turnChanges, turnHasChanges } from "@t3tools/client-runtime/state/thread-repositories";
import { plural, part as gtPart, useGT } from "gt-react";
import { ChevronRightIcon, FileDiffIcon } from "lucide-react";
import { basenameOfPath } from "../../pierre-icons";
import type { TurnDiffSummary } from "../../types";
import { DiffStatLabel } from "./DiffStatLabel";

const NAMED_FILES = 2;

/** Fork: one line under a turn that changed files, so a turn and its diff stay linked. */
export function TurnChangedFilesChip(props: {
  summary: TurnDiffSummary;
  onOpenTurnDiff: (runId: RunId) => void;
}) {
  const gt = useGT();
  const { summary } = props;
  if (!turnHasChanges(summary)) return null;
  const { rootFiles, repositories, totals } = turnChanges(summary);
  const names = [...rootFiles, ...repositories.flatMap((repository) => repository.files)]
    .slice(0, NAMED_FILES)
    .map((file) => basenameOfPath(file.path));
  const unnamed = totals.count - names.length;
  const label = gt`${plural(
    { count: totals.count },
    {
      one: gtPart`${{ count: totals.count }} file changed`,
      other: gtPart`${{ count: totals.count }} files changed`,
    },
  )}`;

  return (
    <button
      type="button"
      className="mt-1.5 inline-flex max-w-full items-center gap-1.5 rounded-md border border-border/70 px-2 py-0.5 text-muted-foreground text-xs hover:bg-accent hover:text-foreground"
      aria-label={gt`${label}. Open diff`}
      onClick={() => props.onOpenTurnDiff(summary.runId)}
    >
      <FileDiffIcon aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="shrink-0">{label}</span>
      <DiffStatLabel additions={totals.additions} deletions={totals.deletions} layout="inline" />
      {names.length > 0 ? (
        <span aria-hidden="true" className="min-w-0 truncate font-mono">
          {names.join(", ")}
          {unnamed > 0 ? ` +${unnamed}` : ""}
        </span>
      ) : null}
      <ChevronRightIcon aria-hidden="true" className="size-3 shrink-0" />
    </button>
  );
}
