import { constants } from "node:fs";
import { mkdir, mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanCodebase } from "../core/scan.js";
import { MISSING_IMPORT_TARGET_RULE_ID, SOURCE_INTEGRITY_DOCTOR_ID } from "../source-integrity/types.js";
import { VERSION } from "../version.js";

export const IMPORT_GAP_CASE = "typescript-exact-alias-precedence";
const MAX_CANDIDATE_BYTES = 4096;

export function parseImportGapCandidate(value: unknown): void {
  if (
    typeof value !== "object" || value === null || Array.isArray(value) ||
    Object.keys(value).length !== 2 ||
    !Object.hasOwn(value, "schemaVersion") || !Object.hasOwn(value, "caseId") ||
    !("schemaVersion" in value) || value.schemaVersion !== 1 ||
    !("caseId" in value) || value.caseId !== IMPORT_GAP_CASE
  ) {
    throw new Error("Expected schemaVersion 1 and the supported import-gap caseId only. Do not include source, paths, or credentials.");
  }
}

export async function loadImportGapCandidate(path: string): Promise<void> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    if (!(await handle.stat()).isFile()) throw new Error("Candidate must be a regular file.");
    const bytes = Buffer.alloc(MAX_CANDIDATE_BYTES + 1);
    let used = 0;
    while (used < bytes.length) {
      const { bytesRead } = await handle.read(bytes, used, bytes.length - used, null);
      if (bytesRead === 0) break;
      used += bytesRead;
    }
    if (used > MAX_CANDIDATE_BYTES) throw new Error("Candidate exceeds 4096 bytes.");
    let value: unknown;
    try {
      value = JSON.parse(bytes.toString("utf8", 0, used));
    } catch {
      throw new Error("Candidate must be valid JSON.");
    }
    parseImportGapCandidate(value);
  } finally {
    await handle.close();
  }
}

type Fixture = "broken" | "corrected";

async function runFixture(root: string, fixture: Fixture): Promise<boolean> {
  await mkdir(join(root, "src/fallback"), { recursive: true });
  await writeFile(join(root, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      paths: {
        "@demo/*": ["./src/fallback/*.ts"],
        "@demo/widget": ["./src/exact.ts"],
      },
    },
  }));
  await writeFile(join(root, "src/index.ts"), 'import { widget } from "@demo/widget";\nexport { widget };\n');
  const implementation = fixture === "broken" ? "src/fallback/widget.ts" : "src/exact.ts";
  await writeFile(join(root, implementation), "export const widget = 1;\n");

  const result = await scanCodebase({
    root, runChecks: false, format: "json", timeoutMs: 5_000, failOn: "high",
  });
  if (!result.doctorRuns.some(({ doctorId, status }) =>
    doctorId === SOURCE_INTEGRITY_DOCTOR_ID && status === "completed")) {
    throw new Error("Fixture source-integrity scan did not complete.");
  }
  return result.findings.some(({ ruleId, location }) =>
    ruleId === MISSING_IMPORT_TARGET_RULE_ID && location?.path === "src/index.ts");
}

export async function checkImportGap() {
  const root = await mkdtemp(join(tmpdir(), "codebase-doctor-learn-"));
  try {
    const brokenReported = await runFixture(join(root, "broken"), "broken");
    const correctedReported = await runFixture(join(root, "corrected"), "corrected");
    return {
      schemaVersion: 1,
      caseId: IMPORT_GAP_CASE,
      scannerVersion: VERSION,
      ruleId: MISSING_IMPORT_TARGET_RULE_ID,
      status: correctedReported ? "false-positive" : brokenReported ? "covered" : "missed",
      brokenReported,
      correctedReported,
    } as const;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
