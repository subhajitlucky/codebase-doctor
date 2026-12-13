import { posix } from "node:path";
import type { ChangedPath } from "../scope/types.js";
import type { SourceImpact } from "./types.js";

// Only conventional JS/TS test files with a visible import path are suggested.
function isTestPath(path: string): boolean {
  if (!/\.(?:[cm]?[jt]s|[jt]sx)$/.test(path)) return false;
  const filename = posix.basename(path);
  return /\.(?:test|spec)\./.test(filename) || path.split("/").includes("__tests__");
}

// An inherited paths configuration may have any JSON filename.
function canChangeResolution(path: string): boolean {
  return /\.jsonc?$/i.test(path) ||
    /(?:^|\/)(?:yarn\.lock|pnpm-lock\.yaml|pnpm-workspace\.yaml|bun\.lockb?)$/i.test(path) ||
    /(?:^|\/)[^/]+\.config\.[cm]?[jt]s$/i.test(path);
}

export function suggestTests(impact: SourceImpact, changes: readonly ChangedPath[]) {
  if (impact.mode !== "changed") throw new Error("Test suggestions require changed source impact.");
  const present = new Set(changes.filter(({ status }) => status !== "deleted").map(({ path }) => path));
  const removed = new Set<string>();
  const configurationChangedPaths = new Set<string>();
  for (const { path, previousPath, status } of changes) {
    if (status === "deleted") removed.add(path);
    if (canChangeResolution(path)) configurationChangedPaths.add(path);
    if (status === "renamed" && previousPath !== undefined) {
      removed.add(previousPath);
      if (canChangeResolution(previousPath)) configurationChangedPaths.add(previousPath);
    }
  }
  for (const path of present) removed.delete(path);
  const suggestions = new Map<string, readonly string[]>();
  for (const { path, dependencyPath } of impact.impacts) {
    if (!isTestPath(path) || removed.has(path)) continue;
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
    if (isTestPath(path) && !removed.has(path)) suggestions.set(path, [path]);
  }
  return {
    graphStatus: impact.status,
    complete: impact.status === "completed" && impact.omittedImpactCount === 0 &&
      impact.dynamicBoundaryCount === 0 && configurationChangedPaths.size === 0,
    omittedImpactCount: impact.omittedImpactCount,
    dynamicBoundaryCount: impact.dynamicBoundaryCount,
    configurationChangedPaths: [...configurationChangedPaths].sort(),
    limitations: configurationChangedPaths.size === 0 ? impact.limitations : [
      ...impact.limitations,
      "Configuration changes can alter import targets outside the reported paths; run broader checks.",
    ],
    suggestions: [...suggestions].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
      .map(([path, dependencyPath]) => ({ path, dependencyPath })),
  };
}
