# Fork customizations

This fork is used as a daily build while it follows `upstream/main`. This document records the
intentional product differences so a rebase can preserve their behavior, replace them with an
equivalent upstream feature, or remove them deliberately. It is not a changelog.

## Rebase rule

Compare **invariants**, not files or commit hashes. Upstream may move an implementation across the
server, contracts, client runtime, web, and mobile. A fork change can be dropped only when the
upstream version provides the same observable behavior and maintains the same safety boundary.

After a rebase, start with focused tests beside the changed behavior, then exercise the affected
UI manually. Use two projects or worktrees for workspace-scoped behavior; a one-project smoke test
cannot reveal cross-project leakage.

Upstream translates every user-facing string ([14_i18n.md](14_i18n.md)). Fork copy follows the same
rule: wrap it in a tagged `` gt`…` ``, `<T>`, or `m(msg(…))` (General Translation v12; the old
`gt("…", { … })` call form and ICU strings are gone), run `vp run i18n:generate` in `apps/web` and
`apps/mobile`, and fill the new keys in every locale catalog, Polish included. `vp run i18n:check`
gates it.

## Thread-scoped live diffs

Live working-tree and branch diffs belong to the thread's workspace, not the T3 server's launch
directory. This fixes the external-worktree failure tracked upstream in
[#4022](https://github.com/pingdotgg/t3code/issues/4022): the old review API accepted a client
`cwd`, rejected valid project worktrees outside the server root, then the web client silently
retried against the server cwd and rendered an unrelated or empty diff.

The review RPC now accepts only a `threadId`. [`ReviewService.ts`](../../apps/server/src/review/ReviewService.ts)
uses persisted projection data to resolve `thread.worktreePath ?? project.workspaceRoot`; the
VCS receives that derived path only after resolution. Preview requests, upstream's local-commit
list and per-commit previews, the Git actions Changes row totals, and lazy full-file expansion
share this boundary. Web and mobile
send the selected thread id, and the web diff panel does not contain a fallback query against the
server cwd.

Upstream now accepts a client `cwd` inside the server root or any known workspace. That fixes the
common worktree rejection but still lets a client choose the path, so the fork keeps `threadId`.

Upstream's Changes row opens the branch diff on an unsaved draft thread by sending its `cwd`
([#43920](https://github.com/pingdotgg/t3code/pull/43920)). A draft has no persisted thread, so
the fork's Diff panel issues review requests only for a server thread; a draft shows no branch
diff until its first send. Upstream's changed-image previews for draft threads
([#46433](https://github.com/pingdotgg/t3code/pull/46433)) therefore stay hidden on a draft too.

Upstream refetches the working-tree preview when `vcs.status` for the selected repository
changes. That status read still sends a client `cwd`, but only as a refetch key; the diff itself
stays thread-scoped (web `DiffPanel`, mobile `useReviewSections`, mobile-nitro
`ThreadReviewScreen`).

Upstream [#58410](https://github.com/pingdotgg/t3code/pull/58410) refetches an uncommitted diff
after a file save, keyed on the preview's `cwd`. The fork's preview has no `cwd`, so it keys on
`repositoryCwd` when set and otherwise on an environment-wide write counter
(`projectFileWriteRevision` in client-runtime): any save in that environment refetches open
thread previews. Patch reads stay fingerprint-cached, so the extra refetch is one preview read.

Upstream's multi-repository projects let the Diff panel and the Git actions Changes row pick one
of the thread's repositories. Those requests add an optional `repositoryCwd`, and
`ReviewService.resolveThreadWorkspace` accepts it only inside the thread workspace, the project
root, a project tracked folder, or the thread's task folder root. Anything else fails with
`outside-workspace` before VCS detection. A checkpoint scope left behind by a moved thread is
outside those roots, so it gets that error rather than a diff.

Keep these invariants on rebase:

- A client cannot choose an arbitrary filesystem path for live-diff preview or expansion; a
  selected repository must sit inside one of the thread's own roots.
- An active worktree thread reads its own worktree; an in-place thread reads its project root.
- A missing or unreadable thread returns a typed workspace error. It must not silently diff a
  different repository.

Upstream [#62390](https://github.com/pingdotgg/t3code/pull/62390) reads a large diff's files in
groups (`files`, gated by the `reviewFileGroups` capability). The fork's `threadId` request carries
the same `files` list and the server passes it to the VCS after resolving the workspace.

Upstream rewrote its `ReviewService.test.ts` on real layers for the cwd API. The fork keeps its own
`threadId` tests on `Layer.mock`, so the file is in `legacy-mock-soup-allowlist.json` until they
move to real in-memory layers.

### Mixed-version environments

The fork's review-diff and workspace-skill RPCs deliberately replace client `cwd` with persisted
thread/project context. A newer client connected through T3 Connect to an older host must never
fall back to sending a path just to regain that feature.

`threadScopedReviewDiffs` and `workspaceProviderSkills` are environment capabilities. A client
issues the thread/project-scoped requests only when the connected host advertises the matching
capability. Otherwise it keeps the safety boundary and explains that the host needs an update;
it does not make an unrelated live-diff request or scan the launch directory.

Upstream's trial React Nitro client (`apps/mobile-nitro`) follows the same rule: its review screen
and composer skill refresh send the thread/project and check both capabilities. The fork's composer skill rules (inline-code
literals, `/skill` chips) are not ported there.

## Workspace-scoped provider skills

T3 Code's provider snapshot is global process state, but a repository skill belongs to the active
project checkout or thread worktree. The fork makes those scopes explicit.

### Upstream ownership and fork boundary

Upstream owns normal provider discovery, the unified `/` and `$` picker, picker deduplication,
workspace-snapshot freshness, the picker's loading state while workspace skills are scanned, and
Claude's native selected-skill execution. Do not reintroduce a
second skill inventory or a client-side cache to duplicate those mechanisms.

The fork deliberately keeps only the parts upstream does not yet provide equivalently:

- workspace selection is derived on the server from persisted project/thread state rather than a
  client-provided path;
- inline Markdown code and fenced code remain literal;
- Codex selected skills are validated at dispatch and sent as native structured inputs.

### Required behavior

- Provider-native workspace skills appear in the composer picker for the selected project or
  worktree. Both `/` and `$` offer the same skill selection UI. Claude currently exposes its
  native user and `.claude/skills` locations; do not claim `.agents/skills` support for Claude
  without an execution bridge, because a picker entry alone would not load that skill at runtime.
- A global snapshot contains global/user skills only. It must never expose repository skills from
  the server's launch directory to unrelated projects.
- Workspace inventory is resolved from persisted server data: `thread.worktreePath` when present,
  otherwise `project.workspaceRoot`. The client never supplies an arbitrary filesystem path.
- Provider-native discovery determines collision precedence. A picker remains loading while a
  workspace snapshot is being read, even if global skills are already available; presentation
  order must not disagree with the provider that executes the selected skill.
- Codex turns with explicit selected skills re-resolve the names against the current workspace
  immediately before sending or steering. The resulting native `{ type: "skill", name, path }`
  input is attached to the Codex request; visible `$skill` text is not sufficient. A missing,
  stale, disabled, or timed-out skill blocks the dispatch. Upstream's `disabledSkills` setting (environment, project, or
  thread) counts as disabled: Codex's `skills/list` cannot see those thread session flags, so the
  adapter checks them itself.
- Historical chips currently resolve against live inventory. Do not promise them to survive a
  rename or deletion until selected-skill metadata is made durable with the message.

### Implementation boundary

Provider snapshots and their workspace variants are owned by the provider registry. The composer
identifies the provider instance plus its persisted project and optional thread; the refresh RPC in
[`ws.ts`](../../apps/server/src/ws.ts) resolves `thread.worktreePath ?? project.workspaceRoot`
before it calls the registry. `cwd` is deliberately not part of the RPC contract. The registry
then caches the provider-specific result by instance and resolved workspace path, while the
composer renders the matching workspace snapshot through the shared `providerSkills` helpers.
Upstream's shared refresh atom family in
[`providerSkills.ts`](../../packages/client-runtime/src/providerSkills.ts) is keyed by project and
thread here, and an on-demand refresh reply carries only the snapshot for the server-resolved path;
the client records it under that reply's `cwd`, never a path it sent. Upstream's pending-catalog
fallback for a failed scan (`workspaceSnapshotOrCatalog` in `ws.ts`) and its removed-worktree scan
fallback (`ProjectService.workspaceScanDirectory`) are fed the server-resolved path too. Upstream's
workspace-scoped model scans (the web model picker and the mobile thread settings sheet) and its
machine-catalog reply use the same project/thread request, as does upstream's `/reload-skills`
refresh after a send ([#31309](https://github.com/pingdotgg/t3code/pull/31309)).

This is a trust boundary, not a client-side convenience. A thread must belong to the supplied
project, a deleted project or thread fails the refresh, and a forged path cannot cause the server
to scan another directory. Provider adapters remain responsible for native structured skill input
at dispatch time; visible `$skill` text alone is never an attachment contract. For Codex, the
adapter calls `skills/list` with the runtime workspace and `forceReload: true`, then appends one
native skill input for each unique selected skill to `turn/start` or `turn/steer`. When a workspace
cwd was requested, Codex must return that exact workspace entry; never fall back to a same-named
skill discovered for another cwd.

Tests to preserve include forged paths, root/worktree selection, collisions, deletion, timeouts,
and the Codex cwd/structured-skill attachment. Test the picker trigger/chip behavior separately.

## Composer skill interaction

Skills are structured inline selections, not text substitutions. The composer accepts both
`/skill-name` and `$skill-name`, displays selected skills as purple chips, supports selecting more
than one skill, and leaves subsequent text as ordinary prompt text. Picker labels are upstream's:
the provider display name when set, otherwise the skill's own name. Markdown inline code and fenced code blocks are always literal, so snippets such as
`$eq` cannot become skill selections or reach send-time skill validation. Upstream's rich editor
now keeps fenced code literal by itself, and upstream
[#46723](https://github.com/pingdotgg/t3code/pull/46723) keeps unbound `t3-context:` links in
inline code literal. Upstream [#46750](https://github.com/pingdotgg/t3code/pull/46750) and
[#47161](https://github.com/pingdotgg/t3code/pull/47161) now also close completion menus inside
code (web from the editor's code marks, mobile from a Markdown parse). None of them covers skill
tokens, so the fork still owns inline-code skill literals, `/skill` chips, and the same rule in
Claude dispatch. The fork's scanner also treats a backtick span still being typed as code; it ends
at a blank line, matching upstream's paragraph rule. Upstream
[#48547](https://github.com/pingdotgg/t3code/pull/48547) declines a Claude steer that names a skill
so it runs as the next turn; it reads mentions through `planClaudeSkillDispatch`, so a skill token
inside code still steers. Upstream [#52166](https://github.com/pingdotgg/t3code/pull/52166) and
[#52395](https://github.com/pingdotgg/t3code/pull/52395) let a `$skill` end at trailing or
full-width punctuation, and [#52995](https://github.com/pingdotgg/t3code/pull/52995) lets
bold, italic, or strikethrough markers wrap one; the fork's `/skill` chip uses the same rules.
Upstream [#64005](https://github.com/pingdotgg/t3code/pull/64005) does the same for Codex: a steer
that names a skill runs as the next turn. The fork's `mentionsCodexSkill` reads mentions through
the code-aware parser, so a skill token inside code still steers.
Upstream [#45126](https://github.com/pingdotgg/t3code/pull/45126) adds `:skill-name`, which
pastes a local skill's text into the draft instead of selecting it. It is a third trigger on the
same picker, not a structured selection, so it replaces none of the fork's skill rules.

The parsing and inline-token contract is shared in
[`composerInlineTokens.ts`](../../packages/shared/src/composerInlineTokens.ts) and
[`composerTrigger.ts`](../../packages/shared/src/composerTrigger.ts). The web editor and command
menu live in [`ComposerPromptEditorTiptap.tsx`](../../apps/web/src/components/ComposerPromptEditorTiptap.tsx)
and [`ComposerCommandMenu.tsx`](../../apps/web/src/components/chat/ComposerCommandMenu.tsx).
Mobile mirrors the trigger behavior in `apps/mobile/src/features/threads` and its native composer
components.

Preserve both trigger forms as a UI affordance. Provider-native slash commands remain distinct
from skills; do not consume or rewrite a real provider command because its name resembles a skill.

## Context and thread usage

Codex's app server has no request for the current transcript size. Its best signal is
`thread/tokenUsage/updated`: `last.totalTokens` is the context sent with the most recent model
request, against `modelContextWindow`. Upstream shows that as a normal percentage, which is
correct until a compaction finishes. Between that compaction and the next request, the number
still describes the pre-compaction transcript.

Upstream now replaces a pre-compaction report with the compaction's own `afterTokenCount` when
the compaction carries one (Claude, Pi, OpenCode), and hides the reading when it does not. Codex
compactions carry no count, so for Codex the fork marks that window instead of hiding the
percentage. Upstream's shared
[`contextWindow.ts`](../../packages/client-runtime/src/state/contextWindow.ts) sets
`compactedSinceReport` when the thread's latest completed `compaction` item is newer than the usage
report. The rule is provider-neutral and needs no contract change: compaction items already reach
the client. Upstream's thread details context bar (`ThreadDetailsContext` in
[`ThreadDetailsUsage.tsx`](../../apps/web/src/components/chat/ThreadDetailsUsage.tsx)) says in its
tooltip that the value predates the compaction. Neither the resume-compaction banner in `ChatView`
nor upstream's `shouldCompactBeforeSend` (mobile's compact-before-send) compacts again on a stale
reading. Upstream's fill bar and auto-compaction tick show where compaction will happen, not
whether the reading predates one, so they do not replace this mark. The next usage report clears
the mark.

Upstream [#60124](https://github.com/pingdotgg/t3code/pull/60124) gives a Codex compaction
`before`/`afterTokenCount` when Codex sends a usage update between the compaction's start and its
`item/completed`. Then the compaction's own count wins and the mark stays off. The mark still
applies when that update does not arrive (no usage seen, or the same report as at the start).

Upstream removed the composer context meter and its Labs toggle, so the fork's muted-ring variant
went with it. Drop this section's code if Codex compactions always carry `afterTokenCount`, or if
we accept upstream's choice to hide the reading until the next report.

## Worktree colours

Several threads often work in one worktree. Each worktree gets a colour, always paired with a text
label (its branch, or its folder while the branch is a temporary `t3/...` name). The chat header and
every sidebar thread row carry a soft left-edge fade (`.worktree-fade`); the command palette tints
its worktree icon. Upstream rows show the environment, not
the branch or a worktree icon, so a row's label is in its hover card. The fade is drawn only
with background images inside `@layer components`, so row rings, focus rings, and the drag
background still win. The selected row (`aria-current`) carries a stronger wash and edge so the
colour still reads over its fill. A coloured row with an unsent draft drops the amber draft fill,
which would mix with the wash into a different-looking colour; its pen icon still marks the draft. Command palette rows keep the icon tint only, because a fade would compete
with the selected-row highlight. Root-checkout threads get no colour.

[`worktreeColors.ts`](../../packages/client-runtime/src/state/worktreeColors.ts) derives the
colours from thread shells alone, so every client agrees without stored state. A plain hash of the
path collided for most of a real set of 10 open worktrees, so open worktrees (any unsettled,
unarchived thread) claim colours oldest first by their first thread, probing past taken slots.
Keep these invariants:

- Up to `WORKTREE_COLOR_COUNT` open worktrees never share a colour.
- Opening a newer worktree never recolours an older one. Closing an older one may recolour newer
  ones; that is the accepted cost of having no stored assignment.
- Same path on two environments is two worktrees.

The palette lives in `--worktree-*` in `index.css`; neighbouring slots are far apart in hue so a
probe does not land on a near-identical colour. Mobile does not show the mark yet; it can reuse the
client-runtime helpers.

## Pull-request refresh safety

Pull-request polling was disruptive to active review: a detail refresh changed the revision token,
which reset the diff slices, scroll position, selection, and in-progress review state. The fork
keeps return-to-window refreshes, but removes five-minute polling from the pull-request list and
detail panel.

A background detail read may update lightweight PR metadata. If it observes a newer revision, it
does **not** replace the code review; it marks the actions menu with an amber dot and shows one
toast with an explicit Refresh action. The menu also says `Refresh (update available)`. Only that
explicit refresh invalidates the host cache and increments the code refresh token.

The mechanism is intentionally local to the detail panel:

- The PR list and detail pass upstream's `intervalMs: null` to
  [`useLiveRefresh.ts`](../../apps/web/src/hooks/useLiveRefresh.ts), retaining focus/visibility
  reads without an interval.
- [`PullRequestDetailPanel.tsx`](../../apps/web/src/components/pullRequest/PullRequestDetailPanel.tsx)
  records that a new revision came from a background read, preserves the code tab, and owns the
  stale state and toast lifecycle. It passes `codeIsStale` to
  [`PullRequestActionsMenu.tsx`](../../apps/web/src/components/pullRequest/PullRequestActionsMenu.tsx),
  which renders the amber dot and the `Refresh (update available)` label.

Upstream [#48507](https://github.com/pingdotgg/t3code/pull/48507) loads PR activity only for a
tab that shows it (`loadActivity`) and, on a new revision, also bumps the code refresh token in
render. The fork keeps its revision effect instead (so a background read never reloads the diff)
and refreshes activity only when `loadActivity` is set.

Do not turn an automatic read into a code refresh. A stale toast is scoped to its PR and closes
when the reader navigates away, so it cannot refresh a different PR later.

Upstream [#41761](https://github.com/pingdotgg/t3code/pull/41761) pins a merge or review to the
head the reader first saw (`seenPullRequestHead`) and shows a "New commits were pushed" banner
whose "Load new commits" moves the pin. It still polls and still reloads the diff on any new
revision, so it does not replace this section; both run. The fork's toast and menu Refresh reload
the diff but do not move upstream's pin, so the banner stays until "Load new commits" is used, and
a merge in that window is refused against the old head (safe, but two clicks).

## Product analytics and relay tracing off

Upstream [#56412](https://github.com/pingdotgg/t3code/pull/56412) added telemetry tiers (`off`,
`minimal`, `full`) with a Settings control, defaulting to `minimal`, which sends usage events to
`ingest.t3.codes`. The fork now uses upstream's `AnalyticsService.layer` and only changes
`DEFAULT_TELEMETRY_TIER` to `off` in [`settings.ts`](../../packages/contracts/src/settings.ts), so a
host with no saved choice sends nothing. A user can still pick `minimal` or `full` in Settings;
that is an explicit opt-in. Clients send product analytics only through the server, so this one
default covers every surface.

Relay connection traces go to Axiom when a build bakes in an endpoint (upstream's release CI
does; a local fork build does not). The fork pins them off anyway: the server's
[`relayTracing.ts`](../../apps/server/src/cloud/relayTracing.ts) uses a `null` config, and the web
client's [`publicConfig.ts`](../../apps/web/src/cloud/publicConfig.ts) has no `relayTracing`
endpoint. app.t3.codes and the store mobile app are upstream builds and still send their own.

Upstream's `resolveRelayClientTracingConfig` and its tests stay untouched to keep merges small.
Keep these invariants on rebase:

- A host with no saved telemetry choice sends no analytics (default tier `off`).
- No fork-built server, desktop, or web client creates a relay trace exporter, at any tier.
- A new analytics or trace sender upstream adds needs the same decision.

Drop the default change if upstream makes `off` the default.

## Linear links on pull requests

The pull request number's context menu and the `…` actions menu offer **Copy Linear link** and
**Open on Linear** when the pull request belongs to a Linear issue. The issue comes from Linear's
own linkback comment (`<!-- linear-linkback -->`, posted by its GitHub integration) when there is
one, because Linear wrote it and it carries the workspace URL. Otherwise a `TEAM-123` key in the
branch, then the title, then the body counts only for a team the project is bound to in T3, and
T3's Linear connection must confirm the issue. Any other `linear.app` link in comments is ignored:
a pull request often mentions several issues. With neither, the items stay hidden rather than
guess. The pure rules are in
[`pullRequestLinearIssue.ts`](../../packages/client-runtime/src/pullRequestLinearIssue.ts).

Pull request list rows do not load comments, so their number menu has no Linear items. Mobile
does not have them yet. Drop this section if upstream adds Linear links to pull requests.

**Copy all links** (both menus, and list rows) copies one message for chat tools such as Slack: a
bold title over the host, Linear, **T3 thread**, and **T3 review** links, as HTML with a
Markdown plain-text fallback ([`pullRequestShareLinks.ts`](../../packages/client-runtime/src/pullRequestShareLinks.ts)).
T3 thread is upstream's prompt link as `t3code://new?pr=`: every desktop build opens the pull
request's thread, or offers to check it out in a worktree. T3 review is the fork's pull request
link below as `t3code://pull-requests?pr=`, which official builds ignore. Both are app links because
an `https://app.t3.codes` link always opens the browser, and app.t3.codes is upstream's, so its form
of the review link never reaches a review; Slack keeps `t3code://` links clickable.

## Pull request links

`https://app.t3.codes/pull-requests?pr=<url>` (and `t3code://pull-requests?pr=<url>`) opens a pull
request's review in the reader's own T3 Code. Upstream's Pull requests page selects a pull request
by the sender's project and environment ids, which mean nothing on another machine, so the link
names only the pull request URL. [`promptLinks.ts`](../../packages/shared/src/promptLinks.ts) maps
it like `/new` links (so the desktop opens it and app.t3.codes shows its landing page); the web
route ([`PullRequestLinkOpener.tsx`](../../apps/web/src/components/pullRequest/PullRequestLinkOpener.tsx))
and mobile's `PullRequestLink` screen wait for every reachable machine's projects, then resolve
the URL with upstream's `resolveChangeRequestLinkTarget` and open the normal selection. With no
project that can read it, they say so and offer the host page.

Only fork builds read these links: app.t3.codes and official apps ignore them. Mobile has no
universal link for the path, so a phone opens it through the landing page, as with `/new`. The
trial Nitro client does not read them. Drop this section if upstream adds shareable pull request
links.

## Sidebar environment filter

Upstream [#25069](https://github.com/pingdotgg/t3code/pull/25069) added an environment filter
inside the web Projects menu (`sidebarExcludedEnvironmentIds`), so the fork's own machine button is
gone. Two fork rules stay on top of upstream's state:

- Thread notifications follow the environment filter as well as the project filter.
  [`ThreadNotificationCoordinator.tsx`](../../apps/web/src/components/ThreadNotificationCoordinator.tsx)
  builds its groups without the excluded environments. Upstream still notifies for a hidden
  environment.
- The Projects menu says that Shift-click picks several projects, which upstream supports but does
  not show.

Upstream does not widen the environment filter when the open thread is in a hidden environment, so
that thread has no sidebar row. The fork's old filter cleared itself in that case; that rule was not
ported. Drop the notification rule if upstream scopes notifications by environment.

## Changed-files chip under turns

Upstream removed the changed-files card under assistant turns
([#41317](https://github.com/pingdotgg/t3code/pull/41317)), so the Diff panel's "Turn N" was the
only link from a turn to its changes. The fork shows one line under the turn's last assistant
message instead: file count, +/- totals, and the first file names
([`TurnChangedFilesChip.tsx`](../../apps/web/src/components/chat/TurnChangedFilesChip.tsx)). A
click opens the Diff panel on that turn. It reads the checkpoint summaries the timeline already
gets for rewind, so it has no state of its own. Checkpoints are saved after the run settles, so
the chip can appear a moment after the turn ends. Side chats have no checkpoints and show none.
Web and desktop only. Drop this if upstream brings back a per-turn changes link.

## Markdown preview in diffs

A Markdown file in the PR Code tab or the Diff panel has an eye button in its header. It swaps the
file's code rows for the file rendered as Markdown
([`DiffMarkdownPreview.tsx`](../../apps/web/src/components/diffs/DiffMarkdownPreview.tsx)). The
viewer gets the file without its hunks, and the preview fills the file's top annotation, the slot
image previews use. The text comes from the same loader that expands unchanged lines, so the
preview shows the PR's head (or the comparison's new side), not the local checkout. Line comments
hide while a file is previewed. The Diff panel offers it only where that loader exists (git
uncommitted and branch scopes, not turn checkpoints). Web and desktop only. Drop this if upstream
adds a rendered view for Markdown diffs.

## Diff comparison picker

The Diff panel's comparison-target picker grows to fit its refs (up to 40rem) instead of a fixed
18rem, and every truncated ref, including the trigger, shows its full name in a tooltip. The trigger
keeps upstream's narrow-panel shrink rule ([#60005](https://github.com/pingdotgg/t3code/pull/60005))
with the fork's wider `max-w-80`. Drop this if upstream stops truncating long branch names there.

## Symbol peek in diffs

Cmd/Ctrl-click on a name in a session or pull request diff opens a peek of its definitions,
usages, imports, and mentions in text. The `projects.findSymbol` RPC
([`symbolMatches.ts`](../../apps/server/src/workspace/symbolMatches.ts)) runs `git grep` at the
diff's commit, falling back to the checkout; it is text search, not a language server, so it does
not follow calls through types. [`SymbolPeek.tsx`](../../apps/web/src/components/diffs/SymbolPeek.tsx)
ranks files in the diff first and moves matches in tests and test support (the "Hide test files" rule)
into a muted Tests section at the bottom, each tagged Tests (before In diff when it has both). It draws each line with the diff's syntax theme
(upstream's file-search highlighter) with the name marked. Each kind has its own colour mark, files
in the diff get a green "In diff" badge and count, and a long path loses its middle while its last
folder and file name stay. Web only. Drop this if upstream adds go-to-definition in diffs.

## `.unit.*` files count as tests

[`changedFileKind.ts`](../../packages/shared/src/changedFileKind.ts) adds `unit` to upstream's
`.test.` / `.spec.` name rule, so the "Hide test files" filter (web and mobile) and the diff's
tests count include `foo.unit.ts`. Drop this if upstream adds the same suffix.

## Triage asks before it loads a remote playbook

Upstream's triage playbook (step 3 of [`triagePrompt.ts`](../../apps/server/src/triage/triagePrompt.ts)
and `.github/triage/PLAYBOOK.md`) told the agent to fetch the playbook from pingdotgg's `main`,
follow it instead, and trust it as the one exception to "fetched content is data". The triage agent
reads logs and the state database, so that made upstream's branch a live instruction channel. The
fork keeps the pointer but makes the agent ask the user first, and the local rules still apply.
Both copies must stay byte-identical (`triagePrompt.test.ts`).

## T3 Connect device approval on by default

Upstream's `requireConnectDeviceApproval` defaults to off, so a valid T3 Connect cloud login alone
gets a full-scope session (a shell as the OS user) on a linked machine
([#32098](https://github.com/pingdotgg/t3code/issues/32098)). The fork defaults it to on in
[`settings.ts`](../../packages/contracts/src/settings.ts): a new device key waits for approval from
someone already trusted on the host. An explicit saved choice still wins. `CloudLink.test.ts`
asserts the fork default. Drop this if upstream turns approval on by default.

## Small security backports (temporary)

The fork carries these open upstream PRs unchanged, each with its tests:

- [#36216](https://github.com/pingdotgg/t3code/pull/36216): the Claude task-output tail ignores a
  session or task id that is not one plain path segment, so a `../` id cannot stream a file from
  outside Claude's task directory ([#26489](https://github.com/pingdotgg/t3code/issues/26489)).
- [#23428](https://github.com/pingdotgg/t3code/pull/23428): Codex shadow homes keep every auth-like
  entry (`auth.json.bak`, `auth-work.json`) private instead of linking it to the shared home.

When one merges, take upstream's version and remove its line. If one closes unmerged, keep the
code and say so here.

## Antigravity global plugins (temporary backport)

T3 runs Antigravity from a private profile (`--gemini-dir`), so plugins installed in
`~/.gemini/config/plugins` (Linear, Figma, and other connectors) never loaded: their skills and
MCP servers were missing from T3 threads ([#28116](https://github.com/pingdotgg/t3code/issues/28116)).
The fork carries upstream PR [#39082](https://github.com/pingdotgg/t3code/pull/39082) unchanged:
each enabled global plugin is linked into the profile, and a plugin turned off in `~/.gemini`
stays out. Upstream links top-level `~/.gemini/config/mcp_config.json` into the profile itself.

Upstream [#51392](https://github.com/pingdotgg/t3code/pull/51392) and
[#51783](https://github.com/pingdotgg/t3code/pull/51783) make the first prompt wait for the MCP
servers of each plugin `agy` loads from the profile's `config/plugins`. The fork links global
plugins there, so linked plugins get that wait too, which closes the startup race in
[#40284](https://github.com/pingdotgg/t3code/issues/40284). Upstream
[#51840](https://github.com/pingdotgg/t3code/pull/51840) skips manifest-disabled plugins in the
skill picker; the backport's reader already applies the same rule to global plugins.

Upstream moved the text-generation availability check into `provider/acp/AntigravityConfig.ts` so
the driver need not load the text-generation module. The backport's plugin-aware check
(`isAntigravityProfileClean`, taking `userHome`) replaces upstream's there.

When #39082 merges, take upstream's version and delete this section. If it closes unmerged, keep
the code and say so here.

## MCP sign-in for server URLs with a query

An MCP server URL such as `https://mcp.supabase.com/mcp?read_only=true` showed "No sign in".
The RFC 9728 well-known paths drop the query, so they describe `.../mcp`, and upstream's
discovery stopped at the first document that names another resource. In
[`McpClientOAuth.ts`](../../apps/server/src/mcp/McpClientOAuth.ts) such a document only skips to the
next source, so the 401 challenge's `resource_metadata` (which keeps the query) can still match.
The exact-match rule stays: a document is used only when its `resource` is the configured URL.
Drop this if upstream makes the same change.

## Agent orchestration instructions

[`orchestrationInstructions.ts`](../../packages/provider-core/src/server/orchestrationInstructions.ts)
adds two lines to upstream's injected agent instructions. Upstream tells agents that ordinary
coding needs no T3 tools and shows visuals only when asked. The fork also tells agents to use T3
tools when they are the product-native way to do the work or help the user decide, and to show a
chart, table, diagram, pseudocode, or mockup unasked when it says more than prose. Keep each
section below Codex's 4,000-byte entry limit. Drop these lines if upstream adopts equivalent
proactive guidance.

Claude Code defers T3's MCP tools behind ToolSearch, and Claude agents seldom loaded the html tools
on their own. `T3_CODE_HTML_TOOL_SEARCH_INSTRUCTIONS` gives Claude the exact `select:` query for
`html_preview` and `html_render`, the same way upstream does for device tools. It is Claude-only;
Codex does not defer tools. Drop it if upstream adds an equivalent load hint or stops deferring them.

## Daily desktop launcher

`vp run desktop:daily` is a production-style local launcher for this fork. It builds the desktop
bundle and starts it against the normal `~/.t3` home so ordinary settings, migrations, and state
match the nightly workflow. It is intentionally separate from `vp run dev`, which keeps a
worktree-local state directory for safe development.

Before using `desktop:daily`, stop the official T3 desktop/server so exactly one server owns the
normal state. Back up `~/.t3/userdata/state.sqlite` before a migration. For isolated testing, use
`vp run dev --home-dir /private/tmp/t3-workspace-skills-state` instead.
