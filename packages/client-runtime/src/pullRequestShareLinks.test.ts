import { describe, expect, it } from "vite-plus/test";

import {
  formatPullRequestShare,
  pullRequestT3ReviewLink,
  pullRequestT3ThreadLink,
  pullRequestT3WorktreeLink,
} from "./pullRequestShareLinks.ts";

describe("pull request share links", () => {
  it("opens the pull request by URL in the reader's own T3 Code", () => {
    const pullRequestUrl = "https://github.com/acme/app/pull/42";
    const encoded = "https%3A%2F%2Fgithub.com%2Facme%2Fapp%2Fpull%2F42";
    expect(pullRequestT3WorktreeLink(pullRequestUrl)).toBe(
      `https://app.t3.codes/new?pr=${encoded}`,
    );
    expect(pullRequestT3ThreadLink(pullRequestUrl)).toBe(`t3code://new?pr=${encoded}`);
    expect(pullRequestT3ReviewLink(pullRequestUrl)).toBe(`t3code://pull-requests?pr=${encoded}`);
  });

  it("formats a title over named links, escaping both formats", () => {
    const share = formatPullRequestShare({
      title: "Fix <b>cache</b> & [retry] *flake*",
      number: 42,
      links: [
        { label: "GitHub", url: "https://github.com/acme/app/pull/42" },
        { label: "Linear", url: "https://linear.app/acme/issue/ENG-1?a=1&b=2" },
      ],
    });
    expect(share.markdown).toBe(
      [
        "**Fix \\<b\\>cache\\</b\\> & \\[retry\\] \\*flake\\*** (#42)",
        "[GitHub](https://github.com/acme/app/pull/42) · [Linear](https://linear.app/acme/issue/ENG-1?a=1&b=2)",
      ].join("\n"),
    );
    expect(share.html).toBe(
      '<meta charset="utf-8"><b>Fix &lt;b&gt;cache&lt;/b&gt; &amp; [retry] *flake*</b> (#42)<br>' +
        '<a href="https://github.com/acme/app/pull/42">GitHub</a> · ' +
        '<a href="https://linear.app/acme/issue/ENG-1?a=1&amp;b=2">Linear</a>',
    );
  });
});
