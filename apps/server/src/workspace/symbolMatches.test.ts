// oxlint-disable effecttsgo/node-builtin-import -- a synchronous fixture runs the real git binary on a temp file
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { describe, expect, it } from "vite-plus/test";

import {
  classifySymbolLine,
  classifySymbolMatches,
  definitionGrepPatterns,
  parseGitGrepMatches,
} from "./symbolMatches.ts";

describe("classifySymbolLine", () => {
  it.each([
    ["export function findSymbol(input: Input) {", "findSymbol"],
    ["export const findSymbol = Effect.fn(", "findSymbol"],
    ["export class WorkspaceEntries extends Context.Service<", "WorkspaceEntries"],
    ["type ProjectSymbolMatch = typeof X.Type;", "ProjectSymbolMatch"],
    ["  private async load(path: string): Promise<void> {", "load"],
    ["    readonly findSymbol: (", "findSymbol"],
    ["def parse_records(stdout):", "parse_records"],
    ["pub fn parse_records(stdout: &str) -> Vec<Record> {", "parse_records"],
    ["func (s *Server) Handle(w http.ResponseWriter) {", "Handle"],
    ["MAX_RETRIES = 3", "MAX_RETRIES"],
    ["const $store = createStore();", "$store"],
  ])("treats %j as a definition of %s", (line, symbol) => {
    expect(classifySymbolLine(symbol, line)).toBe("definition");
  });

  it.each([
    ["  const result = yield* findSymbol(input);", "findSymbol"],
    ["  load(path);", "load"],
    ["if (MAX_RETRIES == attempts) {", "MAX_RETRIES"],
    ["const other = $store.value;", "$store"],
    ["foo.class findSymbol", "findSymbol"],
  ])("treats %j as a reference to %s", (line, symbol) => {
    expect(classifySymbolLine(symbol, line)).toBe("reference");
  });

  it.each([
    ['import { findSymbol } from "./symbolMatches.ts";', "findSymbol"],
    ["from workspace.symbols import parse_records", "parse_records"],
    ["use crate::records::parse_records;", "parse_records"],
    ['export { findSymbol } from "./symbolMatches.ts";', "findSymbol"],
  ])("treats %j as an import of %s", (line, symbol) => {
    expect(classifySymbolLine(symbol, line)).toBe("import");
  });

  it.each([
    ['    ["export function findSymbol(input) {", "findSymbol"],', "findSymbol"],
    ['  operation: "WorkspaceEntries.findSymbol",', "findSymbol"],
  ])("treats %j as a mention of %s inside text", (line, symbol) => {
    expect(classifySymbolLine(symbol, line)).toBe("mention");
  });
});

describe("classifySymbolMatches", () => {
  it("lists definitions, then references, then imports, keeping search order within each", () => {
    const ordered = classifySymbolMatches("load", [
      { path: "a.ts", lineNumber: 1, lineContent: 'import { load } from "./b";' },
      { path: "a.ts", lineNumber: 4, lineContent: "load();" },
      { path: "b.ts", lineNumber: 2, lineContent: "export function load() {" },
      { path: "c.ts", lineNumber: 9, lineContent: "await load();" },
    ]);
    expect(ordered.map((match) => `${match.kind}:${match.path}:${match.lineNumber}`)).toEqual([
      "definition:b.ts:2",
      "reference:a.ts:4",
      "reference:c.ts:9",
      "import:a.ts:1",
    ]);
  });
});

describe("parseGitGrepMatches", () => {
  const revision = "a".repeat(40);

  it("strips the revision prefix and reads NUL-framed records", () => {
    const stdout = `${revision}:src/a.ts\u00003\u0000export const x = 1;\r\n${revision}:b c.ts\u000010\u0000x();\n`;
    expect(parseGitGrepMatches(stdout, revision, false)).toEqual([
      { path: "src/a.ts", lineNumber: 3, lineContent: "export const x = 1;" },
      { path: "b c.ts", lineNumber: 10, lineContent: "x();" },
    ]);
  });

  it("drops the partial last record of truncated output", () => {
    const stdout = `${revision}:a.ts\u00001\u0000x\n${revision}:b.ts\u00002\u0000x and mo`;
    expect(parseGitGrepMatches(stdout, revision, true)).toEqual([
      { path: "a.ts", lineNumber: 1, lineContent: "x" },
    ]);
  });
});

describe("definitionGrepPatterns", () => {
  const gitHasPcre = (() => {
    try {
      NodeChildProcess.execFileSync(
        "git",
        ["grep", "--no-index", "-q", "-P", "-e", "x", "--", "."],
        {
          cwd: NodeOS.tmpdir(),
          stdio: "ignore",
        },
      );
      return true;
    } catch (error) {
      // Exit 1 is "no match"; a git without PCRE exits 128.
      return (error as { status?: number }).status === 1;
    }
  })();

  it.skipIf(!gitHasPcre)("finds declarations with git's PCRE and skips uses", () => {
    const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "symbol-patterns-"));
    const lines = [
      "export function sample(entry) {",
      "const sample = Effect.fn(",
      "  private async sample(entry: Entry): Promise<void> {",
      "func (r *Runner) sample(entry Entry) {",
      "  readonly sample: (entry: Entry) => void;",
      "  sample(entry, model);",
      "const resample = 1;",
      'log("const sample here");',
    ];
    try {
      NodeFS.writeFileSync(NodePath.join(folder, "a.ts"), `${lines.join("\n")}\n`);
      const stdout = NodeChildProcess.execFileSync(
        "git",
        [
          "grep",
          "--no-index",
          "-h",
          "-P",
          ...definitionGrepPatterns("sample").flatMap((pattern) => ["-e", pattern]),
          "--",
          "a.ts",
        ],
        { cwd: folder, encoding: "utf8" },
      );
      // git's pattern is a coarse first pass: the classifier then drops the string-only line.
      expect(stdout.trimEnd().split("\n")).toEqual([...lines.slice(0, 5), lines[7]]);
      expect(classifySymbolLine("sample", lines[7] ?? "")).toBe("mention");
    } finally {
      NodeFS.rmSync(folder, { recursive: true, force: true });
    }
  });
});
