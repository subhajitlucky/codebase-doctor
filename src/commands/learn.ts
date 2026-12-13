import { Command } from "commander";
import { checkImportGap, loadImportGapCandidate } from "../learning/import-gap.js";

export function createLearnCommand(): Command {
  return new Command("learn")
    .description("Check a synthetic import-gap contribution from your own agent (offline).")
    .argument("<candidate.json>", "Versioned candidate containing a supported case ID")
    .action(async (candidate: string) => {
      try {
        await loadImportGapCandidate(candidate);
        const result = await checkImportGap();
        process.stdout.write(JSON.stringify(result, null, 2) + "\n");
        process.exitCode = result.status === "covered" ? 0 : 1;
      } catch {
        process.stderr.write("codebase-doctor: could not check candidate; provide a small JSON file with schemaVersion 1 and caseId typescript-exact-alias-precedence only.\n");
        process.exitCode = 2;
      }
    });
}
