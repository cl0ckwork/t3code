import type { ContextMenuItem, ContextMenuSource } from "@t3tools/contracts";
import {
  type SourceControlDefinition,
  UNKNOWN_SOURCE_CONTROL_CLIENT,
} from "@t3tools/client-runtime/source-control-clients";

import { msg } from "gt-react";

import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import { m, type MessageResolver } from "~/i18n/messages";
import { readLocalApi } from "~/localApi";

import { toastManager } from "../ui/toast";

export type PullRequestLinkContextMenuAction =
  | "copy-link"
  | "open-external"
  | "copy-linear-link"
  | "open-linear";

export const openOnHostLabel = (
  host: SourceControlDefinition,
  resolve: MessageResolver = m,
): string =>
  host === UNKNOWN_SOURCE_CONTROL_CLIENT
    ? resolve(msg("Open on host"))
    : resolve(msg`Open on ${{ host: host.label }}`);

function pullRequestLinkContextMenuItems(
  openLabel: string,
  linearUrl: string | null,
): readonly ContextMenuItem<PullRequestLinkContextMenuAction>[] {
  return [
    { id: "copy-link", label: m(msg("Copy link")), icon: "copy" },
    { id: "open-external", label: openLabel },
    ...(linearUrl === null
      ? []
      : ([
          {
            id: "copy-linear-link",
            label: m(msg("Copy Linear link")),
            icon: "copy",
            separatorBefore: true,
          },
          { id: "open-linear", label: m(msg("Open on Linear")) },
        ] satisfies ContextMenuItem<PullRequestLinkContextMenuAction>[])),
  ];
}

export async function showPullRequestLinkContextMenu({
  url,
  openLabel,
  linearUrl = null,
  position,
  source,
}: {
  readonly url: string;
  readonly openLabel: string;
  /** The pull request's Linear issue; its items are left out when there is none. */
  readonly linearUrl?: string | null;
  readonly position: { readonly x: number; readonly y: number };
  readonly source: ContextMenuSource;
}): Promise<void> {
  const api = readLocalApi();
  if (!api) return;
  let action: PullRequestLinkContextMenuAction | null = null;
  try {
    action = await api.contextMenu.show(
      pullRequestLinkContextMenuItems(openLabel, linearUrl),
      position,
      source,
    );
  } catch {
    return;
  }
  try {
    const target =
      action === "copy-link" || action === "open-external" ? url : (linearUrl ?? undefined);
    if (target === undefined) return;
    if (action === "copy-link" || action === "copy-linear-link")
      await writeTextToClipboard(target, {
        target: "link",
        unavailableMessage: msg("Clipboard API is unavailable while copying link."),
        failureMessage: msg("Failed to copy link to the clipboard."),
      });
    else if (action === "open-external" || action === "open-linear")
      await api.shell.openExternal(target);
  } catch {
    toastManager.add({
      type: "error",
      title:
        action === "copy-link" || action === "copy-linear-link"
          ? m(msg("Could not copy the link"))
          : m(msg("Could not open the link")),
    });
  }
}
