import { DEFAULT_HOSTED_APP_URL } from "@t3tools/shared/connectAuth";
import { buildPullRequestLink } from "@t3tools/shared/promptLinks";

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

/** Opens the pull request's review; only builds with the fork's pull request links read it. */
export function pullRequestT3ReviewLink(
  pullRequestUrl: string,
  origin = DEFAULT_HOSTED_APP_URL,
): string {
  return buildPullRequestLink(pullRequestUrl, origin);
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
