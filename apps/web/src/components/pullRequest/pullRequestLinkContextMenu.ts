import type { ContextMenuItem, ContextMenuSource } from "@t3tools/contracts";
import {
  formatPullRequestShare,
  pullRequestT3ReviewLink,
  pullRequestT3ThreadLink,
} from "@t3tools/client-runtime/pull-request-share-links";
import {
  type SourceControlDefinition,
  sourceControlClients,
  UNKNOWN_SOURCE_CONTROL_CLIENT,
} from "@t3tools/client-runtime/source-control-clients";

import { type M, mSource, getMessages, msg } from "gt-react";

import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import type { MessageResolver } from "~/i18n/messages";
import { readLocalApi } from "~/localApi";

import { toastManager } from "../ui/toast";

export type PullRequestLinkContextMenuAction =
  | "copy-link"
  | "copy-share-links"
  | "open-external"
  | "copy-linear-link"
  | "open-linear";

export const openOnHostLabel = (
  host: SourceControlDefinition,
  resolve: MessageResolver = mSource,
): string =>
  host === UNKNOWN_SOURCE_CONTROL_CLIENT
    ? resolve(msg("Open on host"))
    : resolve(msg`Open on ${{ host: host.label }}`);

export interface PullRequestShareSource {
  readonly url: string;
  readonly title: string;
  readonly number: number;
  readonly provider: string;
  readonly linearUrl: string | null;
}

/** Copies the host, Linear, and T3 Code links as one message for chat tools such as Slack. */
export async function copyPullRequestShareLinks(source: PullRequestShareSource): Promise<void> {
  const m = await getMessages();
  const host = sourceControlClients.get(source.provider);
  const { markdown, html } = formatPullRequestShare({
    title: source.title,
    number: source.number,
    links: [
      { label: host === UNKNOWN_SOURCE_CONTROL_CLIENT ? source.url : host.label, url: source.url },
      ...(source.linearUrl === null ? [] : [{ label: m(msg("Linear")), url: source.linearUrl }]),
      { label: m(msg("T3 thread")), url: pullRequestT3ThreadLink(source.url) },
      { label: m(msg("T3 review")), url: pullRequestT3ReviewLink(source.url) },
    ],
  });
  try {
    await writeTextToClipboard(
      markdown,
      {
        target: "links",
        unavailableMessage: msg("Clipboard API is unavailable while copying links."),
        failureMessage: msg("Failed to copy links to the clipboard."),
      },
      { "text/html": html },
    );
    toastManager.add({ type: "success", title: m(msg("Links copied")) });
  } catch {
    toastManager.add({ type: "error", title: m(msg("Could not copy the links")) });
  }
}

function pullRequestLinkContextMenuItems(
  openLabel: string,
  linearUrl: string | null,
  m: M,
): readonly ContextMenuItem<PullRequestLinkContextMenuAction>[] {
  return [
    { id: "copy-link", label: m(msg("Copy link")), icon: "copy" },
    { id: "copy-share-links", label: m(msg("Copy all links")), icon: "copy" },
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
  title,
  number,
  provider,
  openLabel,
  linearUrl = null,
  position,
  source,
}: {
  readonly url: string;
  readonly title: string;
  readonly number: number;
  readonly provider: string;
  readonly openLabel: string;
  /** The pull request's Linear issue; its items are left out when there is none. */
  readonly linearUrl?: string | null;
  readonly position: { readonly x: number; readonly y: number };
  readonly source: ContextMenuSource;
}): Promise<void> {
  const m = await getMessages();
  const api = readLocalApi();
  if (!api) return;
  let action: PullRequestLinkContextMenuAction | null = null;
  try {
    action = await api.contextMenu.show(
      pullRequestLinkContextMenuItems(openLabel, linearUrl, m),
      position,
      source,
    );
  } catch {
    return;
  }
  if (action === "copy-share-links") {
    await copyPullRequestShareLinks({ url, title, number, provider, linearUrl });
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
