import { parseLinearIssueUrl } from "@t3tools/issue-tracker-linear/shared/issueUrl";

// Linear's GitHub integration starts the comment it posts on a pull request it attached to an
// issue with this marker; the first issue link after it is that issue.
const LINEAR_LINKBACK_MARKER = "<!-- linear-linkback -->";
const LINEAR_URL_PATTERN = /https:\/\/linear\.app\/[^\s"'<>()[\]]+/g;
const ISSUE_KEY_PATTERN = /(?<![A-Za-z0-9])([A-Za-z][A-Za-z0-9_]*)-([1-9][0-9]*)(?![0-9])/g;

function firstLinearIssueUrl(text: string): string | null {
  for (const [candidate] of text.matchAll(LINEAR_URL_PATTERN)) {
    const url = URL.parse(candidate);
    if (url !== null && parseLinearIssueUrl(url) !== null) return url.href;
  }
  return null;
}

/** The issue Linear says it attached the pull request to, from its linkback comment. */
export function linearLinkbackIssueUrl(
  comments: ReadonlyArray<{ readonly body: string }>,
): string | null {
  for (const comment of comments) {
    const markerAt = comment.body.indexOf(LINEAR_LINKBACK_MARKER);
    if (markerAt === -1) continue;
    const url = firstLinearIssueUrl(comment.body.slice(markerAt));
    if (url !== null) return url;
  }
  return null;
}

/**
 * The first `TEAM-123` key in the branch, then the title, then the body whose team the project
 * is bound to. Other teams are ignored, so `UTF-8` or `pr-2717` never count as issues.
 */
export function linearIssueKeyFromPullRequest(
  pullRequest: {
    readonly headBranch: string;
    readonly title: string;
    readonly body: string;
  },
  boundTeams: ReadonlyArray<string>,
): { readonly scope: string; readonly key: string } | null {
  if (boundTeams.length === 0) return null;
  const teams = new Map(boundTeams.map((team) => [team.toUpperCase(), team]));
  for (const text of [pullRequest.headBranch, pullRequest.title, pullRequest.body]) {
    for (const [, team, number] of text.matchAll(ISSUE_KEY_PATTERN)) {
      const scope = team === undefined ? undefined : teams.get(team.toUpperCase());
      if (scope !== undefined) return { scope, key: `${scope}-${number}` };
    }
  }
  return null;
}
