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
    expect(suggestTests(impact)).toMatchObject({
      complete: true,
      suggestions: [
        { path: "test/direct.test.ts", dependencyPath: ["test/direct.test.ts"] },
        { path: "test/lib.spec.ts", dependencyPath: ["src/lib.ts", "src/use.ts", "test/lib.spec.ts"] },
      ],
    });
  });

  it("reports omitted paths and dynamic dependencies without claiming completeness", () => {
    expect(suggestTests({ ...impact, omittedImpactCount: 1, dynamicBoundaryCount: 1 }))
      .toMatchObject({ complete: false, omittedImpactCount: 1, dynamicBoundaryCount: 1 });
    expect(() => suggestTests({ ...impact, mode: "full" })).toThrow();
  });
});
