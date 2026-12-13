import { Command } from "commander";
import { scanCodebase } from "../core/scan.js";
import { suggestTests } from "../source-graph/test-suggestions.js";

export function createSuggestTestsCommand(): Command {
  return new Command("suggest-tests")
    .description("Suggest JS/TS test files from changed static imports; never runs tests.")
    .argument("[path]", "Repository path", ".")
    .option("--base <ref>", "Compare against the merge base with this ref")
    .action(async (path: string, options: { base?: string }) => {
      try {
        const { sourceImpact, auditScope } = await scanCodebase({
          root: path, changed: true, runChecks: false, format: "json",
          timeoutMs: 5_000, failOn: "none",
          ...(options.base === undefined ? {} : { baseRef: options.base }),
        });
        if (sourceImpact === undefined) throw new Error("Missing source impact.");
        process.stdout.write(JSON.stringify({
          schemaVersion: 1,
          ...suggestTests(sourceImpact, auditScope.changes),
          caveat: "Static JS/TS suggestions only; other tests may be affected. No tests were run.",
        }, null, 2) + "\n");
      } catch {
        process.stderr.write("codebase-doctor: could not suggest tests; check the repository and base ref.\n");
        process.exitCode = 2;
      }
    });
}
