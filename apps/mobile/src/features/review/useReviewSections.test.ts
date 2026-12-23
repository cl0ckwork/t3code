// oxlint-disable t3code/no-mock-soup-in-tests -- fork test: mocks the RPC hooks to check thread-scoped review requests
import { AuthFilesystemReadScope, EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

const sessionAtom = vi.hoisted(() => ({}));

vi.mock("@effect/atom-react", async () => ({
  RegistryContext: undefined,
  useAtomValue: (atom: unknown) => (atom === "turn-diffs" ? {} : []),
}));
vi.mock("@t3tools/client-runtime/state/thread-checkpoints", () => ({
  deriveThreadCheckpointSummaries: () => [],
}));
vi.mock("../../state/session", () => ({
  environmentSession: { sessionStateAtom: () => sessionAtom },
}));
vi.mock("../../state/presentation", () => ({
  useEnvironmentConnection: () => ({
    isReady: true,
    connection: { phase: "connected", error: null },
  }),
  useEnvironmentPresentation: () => ({
    isReady: true,
    presentation: { connection: { phase: "connected", error: null } },
  }),
}));
// The hook is called directly, outside a React render.
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useMemo: <T>(factory: () => T) => factory(),
  useContext: () => undefined,
}));
// The hook runs outside a GT provider, so its resolver falls back to English.
vi.mock("gt-react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("gt-react-native")>();
  return { ...actual, useMessages: () => actual.mSource };
});
vi.mock("../../state/use-thread-selection", () => ({
  useThreadSelection: () => ({ selectedThreadProject: null }),
}));
vi.mock("../../state/use-selected-thread-worktree", () => ({
  useSelectedThreadWorktree: () => ({ selectedThreadCwd: null }),
}));
vi.mock("../../state/vcs", () => ({
  vcsEnvironment: { status: vi.fn() },
}));
vi.mock("../../state/use-thread-detail", () => ({
  useSelectedThreadProjection: () => ({ projection: {} }),
}));
vi.mock("../../state/query", () => ({
  useEnvironmentQuery: (atom: unknown) => ({
    data: atom === sessionAtom ? { authenticated: true, scopes: [AuthFilesystemReadScope] } : null,
    error: null,
    isPending: false,
    refresh: vi.fn(),
  }),
}));
vi.mock("../../state/queries", () => ({
  useCheckpointDiff: () => ({ data: null, error: null, isPending: false, refresh: vi.fn() }),
}));
vi.mock("../../state/review", () => ({
  lastReviewGitSectionsAtom: () => "git-sections",
  reviewEnvironment: { diffPreview: vi.fn() },
}));
vi.mock("../../state/reviewTurnDiffs", () => ({
  lastReviewTurnDiffsAtom: () => "turn-diffs",
}));
vi.mock("./reviewState", () => ({ setReviewSelectedSectionId: vi.fn() }));
vi.mock("../../state/preferences", () => ({
  mobilePreferencesAtom: "preferences",
  saveMobilePreferences: {},
}));
vi.mock("../../state/use-atom-command", () => ({ useAtomCommand: () => vi.fn() }));

import { reviewEnvironment } from "../../state/review";
import { useReviewSections } from "./useReviewSections";

it("does not request live workspace diffs from a host without thread-scoped review support", () => {
  const result = useReviewSections({
    environmentId: EnvironmentId.make("environment"),
    threadId: ThreadId.make("thread"),
    supportsThreadScopedReviewDiffs: false,
    threadScopedReviewDiffsUnavailable: true,
    reviewCache: {
      threadKey: "environment:thread",
      selectedSectionId: null,
      expandedFileIdsBySection: {},
      revealedLargeFileIdsBySection: {},
      viewedFileIdsBySection: {},
    },
  });

  expect(reviewEnvironment.diffPreview).not.toHaveBeenCalled();
  expect(result.error).toBe("Update this host to view live workspace diffs.");
});
