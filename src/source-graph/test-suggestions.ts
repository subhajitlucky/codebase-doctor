import { posix } from "node:path";
import type { SourceImpact } from "./types.js";

// Only conventional JS/TS test files with a visible import path are suggested.
function isTestPath(path: string): boolean {
  if (!/\.(?:[cm]?[jt]s|[jt]sx)$/.test(path)) return false;
  const filename = posix.basename(path);
  return /\.(?:test|spec)\./.test(filename) || path.split("/").includes("__tests__");
}

export function suggestTests(impact: SourceImpact) {
  if (impact.mode !== "changed") throw new Error("Test suggestions require changed source impact.");
  const suggestions = new Map<string, readonly string[]>();
  for (const { path, dependencyPath } of impact.impacts) {
    if (!isTestPath(path)) continue;
    const current = suggestions.get(path);
    if (
      current === undefined || dependencyPath.length < current.length ||
      (dependencyPath.length === current.length && dependencyPath.join("\0") < current.join("\0"))
    ) {
      suggestions.set(path, dependencyPath);
    }
  }
  // Directly edited tests are worth rerunning even without a dependency edge.
  for (const path of impact.changedSourcePaths) {
    if (isTestPath(path)) suggestions.set(path, [path]);
  }
  return {
    graphStatus: impact.status,
    complete: impact.status === "completed" && impact.omittedImpactCount === 0 &&
      impact.dynamicBoundaryCount === 0,
    omittedImpactCount: impact.omittedImpactCount,
    dynamicBoundaryCount: impact.dynamicBoundaryCount,
    limitations: impact.limitations,
    suggestions: [...suggestions].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
      .map(([path, dependencyPath]) => ({ path, dependencyPath })),
  };
}
