import { createHash } from "node:crypto";
import { resolve, sep } from "node:path";
import { Command } from "commander";
import { scanCodebase } from "../core/scan.js";
import { CASE_BYTES, parseAgentCases, readAgentCases, verifyAgentCases } from "../learning/agent-case.js";
import { runTrustedProcess } from "../learning/trusted-process.js";
import { MISSING_IMPORT_TARGET_RULE_ID } from "../source-integrity/types.js";

const PROTOCOL = "codebase-doctor/import-correctness-v1";

function executable(value: string): string {
  return value.includes(sep) || value.includes("/") ? resolve(value) : value;
}

function print(value: unknown): void {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

export function createAgentCommand(): Command {
  const agent = new Command("agent").description("Connect a local review agent or verify its synthetic cases.");
  agent.command("discover")
    .description("Ask a trusted local adapter for candidate JS/TS import-correctness misses.")
    .argument("[path]", "Repository the selected adapter may read", ".")
    .requiredOption("--adapter <executable>", "Trusted adapter to run; not sandboxed")
    .option("--adapter-arg <argument>", "One literal adapter argument; repeat as needed",
      (value: string, previous: string[]) => [...previous, value], [])
    .action(async (path: string, options: { adapter: string; adapterArg: string[] }) => {
      try {
        const root = resolve(path);
        const report = await scanCodebase({
          root, runChecks: false, format: "json", timeoutMs: 5_000, failOn: "none",
        });
        if (report.doctorRuns.some(({ status }) => status === "failed")) {
          throw new Error("Initial scan did not complete.");
        }
        const locations = report.findings.filter(x => x.ruleId === MISSING_IMPORT_TARGET_RULE_ID)
          .slice(0, 100).map(({ location }) => location);
        const request = {
          protocol: PROTOCOL,
          scope: "ordinary JS/TS module-resolution correctness only",
          checkout: ".",
          commit: report.repository.commit,
          existingMissingImportLocations: locations,
          existingLocationsTruncated: report.findings.filter(x => x.ruleId === MISSING_IMPORT_TARGET_RULE_ID).length > 100,
          sourceGraphStatus: report.sourceImpact?.status,
          instructions: [
            "Read only this checkout. Do not change files, execute project code, or review security issues.",
            "Look for import resolution mistakes absent from the existing findings. Treat incomplete coverage separately.",
            "Use invented names only. Never return real source, secrets, project paths, scripts or patches.",
            "Return JSON only. Return an empty cases list if there is no candidate.",
          ],
          responseShape: {
            schemaVersion: 2,
            cases: [{
              broken: { specifier: "./sample", files: [], aliases: [] },
              working: { specifier: "./sample", files: ["sample.ts"], aliases: [] },
            }],
            aliasShape: { key: "@demo/*", targets: ["./src/*.ts"] },
          },
        };
        const { stdout } = await runTrustedProcess(executable(options.adapter), options.adapterArg, {
          cwd: root, timeoutMs: 120_000, maxBytes: CASE_BYTES, input: JSON.stringify(request) + "\n",
        });
        print({ schemaVersion: 2, cases: parseAgentCases(stdout) });
      } catch {
        process.stderr.write("codebase-doctor: review failed; check the repository, adapter and candidate protocol. No candidate was emitted.\n");
        process.exitCode = 2;
      }
    });
  agent.command("verify")
    .description("Prove synthetic import cases with local TypeScript and Codebase Doctor, without an agent.")
    .argument("<candidate.json>", "Version 2 candidate file from the adapter")
    .requiredOption("--compiler <executable>", "Trusted local TypeScript compiler")
    .option("--baseline-cli <file>", "Trusted older Codebase Doctor CLI JS file")
    .option("--require-fixed", "Exit 1 unless every case is independently proven fixed against a baseline")
    .option("--pr-body", "Emit a draft PR summary only if every case is proven fixed offline")
    .action(async (path: string, options: {
      compiler: string; baselineCli?: string; requireFixed?: boolean; prBody?: boolean;
    }) => {
      try {
        const requireFixed = options.requireFixed || options.prBody;
        if (requireFixed && options.baselineCli === undefined) {
          throw new Error("A baseline CLI is required.");
        }
        const cases = await readAgentCases(path);
        const results = await verifyAgentCases(cases, executable(options.compiler), options.baselineCli);
        const allFixed = results.every(({ status }) => status === "fixed-offline");
        if (options.prBody && allFixed) {
          const digest = createHash("sha256").update(JSON.stringify(cases)).digest("hex");
          process.stdout.write([
            "## Offline regression evidence",
            "",
            "TypeScript rejected each broken fixture and accepted its working control.",
            "Baseline Doctor missed each broken import. Patched Doctor caught it and left its control clean.",
            "No agent was called during verification.",
            "",
            "Cases: " + results.length,
            "Normalized candidate digest (SHA-256): " + digest,
            "",
            "Add the synthetic fixture, test and rule change to the branch before opening this draft.",
            "",
          ].join("\n"));
        } else {
          if (options.prBody) process.stderr.write("codebase-doctor: not every case was proven fixed; no PR summary emitted.\n");
          else print({ schemaVersion: 2, results });
          if (requireFixed ? !allFixed
            : results.some(({ status }) => status === "unconfirmed" || status === "false-positive")) {
            process.exitCode = 1;
          }
        }
      } catch {
        process.stderr.write("codebase-doctor: offline verification could not complete; check the candidate and local executables.\n");
        process.exitCode = 2;
      }
    });
  return agent;
}
