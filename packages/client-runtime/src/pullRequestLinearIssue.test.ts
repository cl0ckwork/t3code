import { describe, expect, it } from "vite-plus/test";

import { linearIssueKeyFromPullRequest, linearLinkbackIssueUrl } from "./pullRequestLinearIssue.ts";

const linkback = (href: string, rest = "") =>
  `<!-- linear-linkback -->\n<details>\n<summary><a href="${href}">ENG-262 Ban defects</a></summary>\n<p>${rest}</p>\n</details>`;

describe("linearLinkbackIssueUrl", () => {
  it("takes the issue from Linear's linkback comment, not other comments", () => {
    expect(
      linearLinkbackIssueUrl([
        { body: "See https://linear.app/pogo/issue/POG-2481/earlier-work" },
        {
          body: linkback(
            "https://linear.app/pogo/issue/ENG-262/ban-definepogodefect",
            "Follow-up to [PR](https://linear.app/pogo/issue/POG-2510/other)",
          ),
        },
      ]),
    ).toBe("https://linear.app/pogo/issue/ENG-262/ban-definepogodefect");
  });

  it.each([
    { label: "no linkback comment", body: "https://linear.app/pogo/issue/ENG-1" },
    { label: "a linkback with no issue link", body: "<!-- linear-linkback --> nothing here" },
    {
      label: "a link to another host",
      body: "<!-- linear-linkback --> https://linear.app.evil.test/pogo/issue/ENG-1",
    },
    {
      label: "a Linear link that is not an issue",
      body: linkback("https://linear.app/pogo/team/ENG"),
    },
  ])("finds nothing with $label", ({ body }) => {
    expect(linearLinkbackIssueUrl([{ body }])).toBeNull();
  });
});

describe("linearIssueKeyFromPullRequest", () => {
  const teams = ["ENG", "DAT", "POG"];

  it.each([
    {
      label: "a branch key in lower case",
      pullRequest: { headBranch: "luke2/feature/x/pog-3073-native", title: "t", body: "" },
      expected: { scope: "POG", key: "POG-3073" },
    },
    {
      label: "the branch before the title",
      pullRequest: { headBranch: "a/ENG-262-ban", title: "fix (POG-1)", body: "" },
      expected: { scope: "ENG", key: "ENG-262" },
    },
    {
      label: "the title when the branch has none",
      pullRequest: { headBranch: "a/fix-it", title: "feat: run (POG-2723)", body: "" },
      expected: { scope: "POG", key: "POG-2723" },
    },
    {
      label: "the body last",
      pullRequest: { headBranch: "a/fix-it", title: "feat", body: "Closes DAT-9" },
      expected: { scope: "DAT", key: "DAT-9" },
    },
  ])("finds $label", ({ pullRequest, expected }) => {
    expect(linearIssueKeyFromPullRequest(pullRequest, teams)).toEqual(expected);
  });

  it.each([
    { label: "a team the project is not bound to", headBranch: "luke2/research/pr-2717-columns" },
    { label: "an encoding name", headBranch: "fix/utf-8-names" },
    { label: "a zero-padded number", headBranch: "fix/ENG-0123" },
    { label: "a key inside a longer word", headBranch: "fix/xENG-12" },
  ])("ignores $label", ({ headBranch }) => {
    expect(linearIssueKeyFromPullRequest({ headBranch, title: "t", body: "" }, teams)).toBeNull();
  });

  it("finds nothing without a bound team", () => {
    expect(
      linearIssueKeyFromPullRequest({ headBranch: "a/ENG-1", title: "", body: "" }, []),
    ).toBeNull();
  });
});
