import {
  linearIssueKeyFromPullRequest,
  linearLinkbackIssueUrl,
} from "@t3tools/client-runtime/pull-request-linear-issue";
import { issueTrackerBindings } from "@t3tools/client-runtime/state/issue-trackers";
import {
  IssueTrackerKind,
  issueTrackerBindingScopes,
  type EnvironmentId,
  type ProjectId,
} from "@t3tools/contracts";

import { useServerConfigs } from "~/state/entities";
import { issueEnvironment } from "~/state/issues";
import { issueTrackerEnvironment } from "~/state/issueTrackers";
import { useEnvironmentQuery } from "~/state/query";

const LINEAR = IssueTrackerKind.make("linear");

/**
 * The Linear issue a pull request belongs to: the one Linear's own linkback comment names, else a
 * key in the branch, title or body for a team the project is bound to, confirmed by the tracker.
 * Null when neither finds one, so the Linear menu items stay hidden rather than guess.
 */
export function usePullRequestLinearIssueUrl(
  environmentId: EnvironmentId,
  pullRequest: {
    readonly projectId: ProjectId;
    readonly headBranch: string;
    readonly title: string;
    readonly body: string;
    readonly comments: ReadonlyArray<{ readonly body: string }>;
  } | null,
): string | null {
  const linkback = pullRequest === null ? null : linearLinkbackIssueUrl(pullRequest.comments);
  const issuesSupported =
    useServerConfigs().get(environmentId)?.environment.capabilities.issues === true;
  const lookUpKey = linkback === null && pullRequest !== null && issuesSupported;
  const trackers = useEnvironmentQuery(
    lookUpKey ? issueTrackerEnvironment.connections({ environmentId, input: {} }) : null,
  ).data;
  const binding =
    pullRequest === null ? undefined : issueTrackerBindings(trackers)[pullRequest.projectId];
  const candidate =
    lookUpKey && binding?.tracker === LINEAR
      ? linearIssueKeyFromPullRequest(pullRequest, issueTrackerBindingScopes(binding))
      : null;
  const issue = useEnvironmentQuery(
    candidate === null || pullRequest === null
      ? null
      : issueEnvironment.detail({
          environmentId,
          input: { projectId: pullRequest.projectId, tracker: LINEAR, ...candidate },
        }),
  ).data;
  return linkback ?? issue?.url ?? null;
}
