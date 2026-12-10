import { useAtomValue } from "@effect/atom-react";
import { StackActions, useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { resolveChangeRequestLinkTarget } from "@t3tools/client-runtime/change-request-links";
import { parsePullRequestLink } from "@t3tools/client-runtime/prompt-links";
import { promptLinkRepositoryName } from "@t3tools/shared/promptLinks";
import { useGT } from "gt-react-native";
import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";

import { EmptyState } from "../../components/ui/EmptyState";
import { m } from "../../i18n/messages";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { environmentProjects } from "../../state/projects";
import { environmentServerConfigsAtom } from "../../state/server";
import { promptLinkShellsSettledAtom } from "../prompt-links/newTaskPromptLink";

type PullRequestLinkParams = { readonly pr?: string | readonly string[] };

function firstString(value: unknown): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === "string" && first.length > 0 ? first : null;
}

/**
 * `pull-requests?pr=<url>`: a shared link names only the pull request, so this device's own
 * project and machine are found for it once every reachable machine has reported its projects.
 */
export function PullRequestLinkScreen({ route }: StaticScreenProps<PullRequestLinkParams>) {
  const gt = useGT();
  const navigation = useNavigation();
  const settled = useAtomValue(promptLinkShellsSettledAtom);
  const projects = useAtomValue(environmentProjects.projectsAtom);
  const serverConfigs = useAtomValue(environmentServerConfigsAtom);
  const pr = firstString(route.params?.pr);
  const parsed = pr === null ? null : parsePullRequestLink(`?${new URLSearchParams({ pr })}`, m);
  const target =
    settled && parsed?.ok
      ? resolveChangeRequestLinkTarget({
          url: parsed.value.url,
          projects,
          configLoaded: (environmentId) => serverConfigs.has(environmentId),
          lendHostProject: true,
        })
      : null;

  const targetParams =
    target === null
      ? null
      : {
          environmentId: String(target.project.environmentId),
          projectId: String(target.project.id),
          repository: target.repository,
          number: target.number,
          ...(target.host === undefined ? {} : { host: target.host }),
        };
  const targetKey = targetParams === null ? null : JSON.stringify(targetParams);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- replaces this placeholder with the pull request's screen once the projects that resolve the link have arrived
  useEffect(() => {
    if (targetKey === null) return;
    navigation.dispatch(StackActions.replace("PullRequest", JSON.parse(targetKey)));
  }, [navigation, targetKey]);

  if (parsed === null || !parsed.ok) {
    return (
      <EmptyState
        variant="plain"
        title={gt`Could not open link`}
        detail={parsed?.error ?? gt`This link names a pull request T3 Code cannot read.`}
      />
    );
  }
  if (!settled || target !== null) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator />
      </View>
    );
  }
  const name = `${promptLinkRepositoryName(parsed.value.repository)}#${parsed.value.number}`;
  const pullRequestUrl = parsed.value.url;
  return (
    <EmptyState
      variant="plain"
      title={gt`None of your projects can open ${{ pullRequest: name }}`}
      detail={gt`Add a project for this repository on one of your machines, then open the link again.`}
      actionLabel={gt`Open in browser`}
      onAction={() => void tryOpenExternalUrl(pullRequestUrl)}
    />
  );
}
