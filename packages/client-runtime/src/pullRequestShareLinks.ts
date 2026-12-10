import { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";

export interface PullRequestShareLink {
  readonly label: string;
  readonly url: string;
}

export interface PullRequestShare {
  readonly title: string;
  readonly number: number;
  readonly links: readonly PullRequestShareLink[];
}

/**
 * A prompt link that opens the pull request in the reader's own T3 Code: its linked thread, or a
 * worktree draft on its branch. Every T3 Code build reads it.
 */
export function pullRequestT3WorktreeLink(
  pullRequestUrl: string,
  origin = DEFAULT_HOSTED_APP_URL,
): string {
  const url = new URL("/new", origin);
  url.searchParams.set("pr", pullRequestUrl);
  return url.toString();
}

function appLink(host: "new" | "pull-requests", pullRequestUrl: string): string {
  const url = new URL(`t3code://${host}`);
  url.searchParams.set("pr", pullRequestUrl);
  return url.toString();
}

/**
 * Opens the reader's desktop app straight on the pull request's thread, or offers a worktree for
 * it. Every T3 Code desktop build reads it, and Slack keeps `t3code://` links clickable.
 */
export function pullRequestT3ThreadLink(pullRequestUrl: string): string {
  return appLink("new", pullRequestUrl);
}

/**
 * Opens the pull request's review in the desktop app. Only fork builds read it; app.t3.codes is
 * upstream's, so the hosted form of this link would never reach the review.
 */
export function pullRequestT3ReviewLink(pullRequestUrl: string): string {
  return appLink("pull-requests", pullRequestUrl);
}

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

function escapeMarkdown(value: string): string {
  return value.replace(/[\\`*_[\]<>]/g, (character) => `\\${character}`);
}

/**
 * Rich targets such as Slack paste the HTML as a bold title over named links; plain-text targets
 * get the same message as Markdown.
 */
export function formatPullRequestShare(share: PullRequestShare): {
  readonly markdown: string;
  readonly html: string;
} {
  const heading = `#${share.number}`;
  const markdown = [
    `**${escapeMarkdown(share.title)}** (${heading})`,
    share.links.map((link) => `[${escapeMarkdown(link.label)}](${link.url})`).join(" · "),
  ].join("\n");
  const html = [
    `<b>${escapeHtml(share.title)}</b> (${heading})`,
    share.links
      .map((link) => `<a href="${escapeHtml(link.url)}">${escapeHtml(link.label)}</a>`)
      .join(" · "),
  ].join("<br>");
  return { markdown, html: `<meta charset="utf-8">${html}` };
}
