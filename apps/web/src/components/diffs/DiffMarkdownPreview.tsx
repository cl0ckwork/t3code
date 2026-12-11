import type { FileDiffContentsLoader, FileDiffMetadata } from "@pierre/diffs";
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { maskMarkdownFrontmatter } from "@t3tools/shared/markdownFrontmatter";
import { T, useGT } from "gt-react";
import { CodeIcon, EyeIcon } from "lucide-react";
import { Suspense, use } from "react";

import { resolveFileDiffPath } from "~/lib/diffRendering";

import ChatMarkdown from "../ChatMarkdown";
import { fileMarkdownBaseDir } from "../files/FileMarkdownPreview";
import { isMarkdownPreviewFile } from "../files/filePreviewMode";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export const isMarkdownDiff = (fileDiff: FileDiffMetadata): boolean =>
  isMarkdownPreviewFile(resolveFileDiffPath(fileDiff));

/** Fork: a previewed file keeps its header and loses its code rows; the preview fills the file's top annotation. */
export const withoutDiffRows = (fileDiff: FileDiffMetadata): FileDiffMetadata => ({
  ...fileDiff,
  hunks: [],
  splitLineCount: 0,
  unifiedLineCount: 0,
  ...(fileDiff.cacheKey === undefined ? {} : { cacheKey: `${fileDiff.cacheKey}:markdown-preview` }),
});

type PreviewText = { readonly text: string } | "failed";

// Keyed by the parsed diff, so a refresh that re-parses the file reads its contents again.
const previewTexts = new WeakMap<FileDiffMetadata, Promise<PreviewText>>();

function loadPreviewText(
  fileDiff: FileDiffMetadata,
  loadDiffFiles: FileDiffContentsLoader,
): Promise<PreviewText> {
  const cached = previewTexts.get(fileDiff);
  if (cached) return cached;
  const loaded = loadDiffFiles(fileDiff).then(
    (files): PreviewText => ({
      text: (fileDiff.type === "deleted" ? files.oldFile?.contents : files.newFile.contents) ?? "",
    }),
    (): PreviewText => "failed",
  );
  previewTexts.set(fileDiff, loaded);
  return loaded;
}

interface DiffMarkdownPreviewProps {
  readonly fileDiff: FileDiffMetadata;
  readonly loadDiffFiles: FileDiffContentsLoader;
  readonly cwd: string | undefined;
  readonly environmentId?: EnvironmentId | undefined;
  readonly threadRef?: ScopedThreadRef | undefined;
}

function LoadedMarkdownPreview(props: DiffMarkdownPreviewProps) {
  const loaded = use(loadPreviewText(props.fileDiff, props.loadDiffFiles));
  if (loaded === "failed") {
    return (
      <p className="px-4 py-3 text-muted-foreground text-xs">
        <T>The file contents could not be loaded for a preview.</T>
      </p>
    );
  }
  const path = resolveFileDiffPath(props.fileDiff);
  return (
    <ChatMarkdown
      text={maskMarkdownFrontmatter(loaded.text)}
      cwd={props.cwd}
      imageBaseDir={props.cwd === undefined ? undefined : fileMarkdownBaseDir(props.cwd, path)}
      threadRef={props.threadRef}
      environmentId={props.environmentId}
      className="max-w-4xl px-6 py-5 font-sans text-foreground"
    />
  );
}

export function DiffMarkdownPreview(props: DiffMarkdownPreviewProps) {
  return (
    <Suspense
      fallback={
        <p className="px-4 py-3 text-muted-foreground text-xs">
          <T>Loading preview…</T>
        </p>
      }
    >
      <LoadedMarkdownPreview {...props} />
    </Suspense>
  );
}

export function MarkdownPreviewToggle(props: {
  readonly previewing: boolean;
  readonly onToggle: () => void;
}) {
  const gt = useGT();
  const label = props.previewing ? gt`Show code` : gt`Preview Markdown`;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="icon-micro"
          variant="ghost-muted"
          aria-label={label}
          aria-pressed={props.previewing}
          onClick={(event) => {
            event.stopPropagation();
            props.onToggle();
          }}
        />
      }
      label={label}
    >
      {props.previewing ? <CodeIcon className="size-3.5" /> : <EyeIcon className="size-3.5" />}
    </SharedTooltipTrigger>
  );
}

/** Adds or removes one path from a set of previewed paths. */
export const togglePreviewPath = (
  paths: ReadonlySet<string>,
  path: string,
): ReadonlySet<string> => {
  const next = new Set(paths);
  if (!next.delete(path)) next.add(path);
  return next;
};
