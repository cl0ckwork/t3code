import { useAtomValue } from "@effect/atom-react";
import { parsePullRequestLink } from "@t3tools/client-runtime/prompt-links";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { promptLinkRepositoryName } from "@t3tools/shared/promptLinks";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { msg, useLocale, useMessages } from "gt-react";
import { useEffect } from "react";

import { openOnHostLabel } from "./pullRequestLinkContextMenu";
import { useOpenLink } from "~/browser/useOpenLink";
import { pullRequestLinkPanelTarget } from "~/lib/openPullRequestLink";
import { usePrimaryEnvironmentId } from "~/state/environments";
import { allReachableShellsLiveAtom } from "~/state/shell";
import { readPullRequestListPreferences } from "./pullRequestListPreferences";
import { PullRequestsPage } from "./PullRequestsPage";
import { toastManager } from "../ui/toast";

/**
 * The Pull requests page, which also opens a shared pull request link (`?pr=<url>`). The link
 * names only the pull request, so this reader's own project and machine are found for it.
 */
export function PullRequestsRouteView() {
  const pr = useSearch({ from: "/_chat/pull-requests", select: (search) => search.pr });
  const projectsSettled = useAtomValue(allReachableShellsLiveAtom);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const navigate = useNavigate();
  const locale = useLocale();
  const m = useMessages();
  const openLink = useOpenLink(undefined);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a cold launch from a link has no projects yet; the link resolves once every reachable machine has reported them
  useEffect(() => {
    if (pr === undefined || !projectsSettled) return;
    const parsed = parsePullRequestLink(`?${new URLSearchParams({ pr })}`, m, { locale });
    const target = parsed.ok
      ? pullRequestLinkPanelTarget({
          url: parsed.value.url,
          environmentId: undefined,
          projectId: undefined,
          primaryEnvironmentId,
          lendHostProject: true,
        })
      : null;
    if (parsed.ok && target !== null) {
      void navigate({
        to: "/pull-requests",
        replace: true,
        search: {
          ...readPullRequestListPreferences(),
          involvement: "all",
          state: "all",
          repository: target.repository,
          number: target.number,
          selectedProjectId: target.project.id,
          selectedEnvironmentId: target.project.environmentId,
          selectedUrl: parsed.value.url,
          ...(target.host === undefined ? {} : { selectedHost: target.host }),
        },
      });
      return;
    }
    void navigate({
      to: "/pull-requests",
      replace: true,
      search: readPullRequestListPreferences(),
    });
    if (!parsed.ok) {
      toastManager.add({ type: "error", title: parsed.error });
      return;
    }
    const pullRequestUrl = parsed.value.url;
    const name = `${promptLinkRepositoryName(parsed.value.repository)}#${parsed.value.number}`;
    toastManager.add({
      type: "error",
      title: m(msg`None of your projects can open ${{ pullRequest: name }}`),
      description: m(
        msg("Add a project for this repository on one of your machines, then open the link again."),
      ),
      actionProps: {
        children: openOnHostLabel(
          sourceControlClients.parseChangeRequestUrl(pullRequestUrl)?.definition ??
            sourceControlClients.get("unknown"),
          m,
        ),
        onClick: () => void openLink(pullRequestUrl).catch(console.error),
      },
    });
  }, [locale, m, navigate, openLink, pr, primaryEnvironmentId, projectsSettled]);

  return <PullRequestsPage />;
}
