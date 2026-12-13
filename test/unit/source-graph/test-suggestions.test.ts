import { describe, expect, it } from "vitest";
import type { SourceImpact } from "../../../src/source-graph/types.js";
import { suggestTests } from "../../../src/source-graph/test-suggestions.js";

const impact: SourceImpact = {
  mode: "changed", status: "completed", graphNodeCount: 5, graphEdgeCount: 4,
  externalBoundaryCount: 0, dynamicBoundaryCount: 0,
  changedSourcePaths: ["src/lib.ts", "test/direct.test.ts"],
  impactedFileCount: 2, impactedProjectIds: [], omittedImpactCount: 0, limitations: [],
  impacts: [
    { path: "test/lib.spec.ts", dependencyPath: ["src/lib.ts", "src/use.ts", "test/lib.spec.ts"] },
    { path: "src/use.ts", dependencyPath: ["src/lib.ts", "src/use.ts"] },
  ],
};

describe("test suggestions from source impact", () => {
  it("suggests reachable JS/TS test paths and directly edited tests without suggesting app files", () => {
    expect(suggestTests(impact, [])).toMatchObject({
      complete: true,
      suggestions: [
        { path: "test/direct.test.ts", dependencyPath: ["test/direct.test.ts"] },
        { path: "test/lib.spec.ts", dependencyPath: ["src/lib.ts", "src/use.ts", "test/lib.spec.ts"] },
      ],
    });
  });

  it("reports omitted paths and dynamic dependencies without claiming completeness", () => {
    expect(suggestTests({ ...impact, omittedImpactCount: 1, dynamicBoundaryCount: 1 }, []))
      .toMatchObject({ complete: false, omittedImpactCount: 1, dynamicBoundaryCount: 1 });
    expect(() => suggestTests({ ...impact, mode: "full" }, [])).toThrow();
  });
  it("never suggests removed tests and preserves a rename destination", () => {
    const withRename = { ...impact, changedSourcePaths: [
      ...impact.changedSourcePaths, "test/renamed.test.ts", "test/old.test.ts",
    ] };
    expect(suggestTests(withRename, [
      { status: "deleted", path: "test/direct.test.ts" },
      { status: "renamed", path: "test/renamed.test.ts", previousPath: "test/old.test.ts" },
    ]).suggestions.map(({ path }) => path)).toEqual(["test/lib.spec.ts", "test/renamed.test.ts"]);
  });

  it("marks mixed source and configuration diffs incomplete", () => {
    expect(suggestTests(impact, [
      { status: "modified", path: "src/lib.ts" },
      { status: "renamed", path: "old-config.txt", previousPath: "settings/paths.json" },
      { status: "modified", path: "tsconfig.json" },
    ])).toMatchObject({
      complete: false,
      configurationChangedPaths: ["settings/paths.json", "tsconfig.json"],
      limitations: [expect.stringContaining("Configuration changes")],
    });
  });
});
