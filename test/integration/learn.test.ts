import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { IMPORT_GAP_CASE, parseImportGapCandidate } from "../../src/learning/import-gap.js";

const argv = ["--import", "tsx", resolve("src/cli.ts"), "learn"];

describe("bring-your-own-agent contribution pilot", () => {
  it("reports the broken exact alias and leaves its working control unflagged", async () => {
    const root = await mkdtemp(join(tmpdir(), "cbd-learn-test-"));
    try {
      const candidate = join(root, "candidate.json");
      await writeFile(candidate, JSON.stringify({ schemaVersion: 1, caseId: IMPORT_GAP_CASE }));
      const output = execFileSync(process.execPath, [...argv, candidate], {
        encoding: "utf8", timeout: 20_000,
      });
      expect(JSON.parse(output)).toMatchObject({
        status: "covered", brokenReported: true, correctedReported: false,
        ruleId: "source/import-target-missing",
      });
      expect(output).not.toContain(root);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 30_000);

  it("rejects untrusted content and unknown cases", () => {
    const valid = { schemaVersion: 1, caseId: IMPORT_GAP_CASE };
    expect(() => parseImportGapCandidate(valid)).not.toThrow();
    for (const input of [
      null, [], { ...valid, schemaVersion: 2 }, { ...valid, caseId: "unknown" },
      { ...valid, source: "private source" }, { ...valid, command: "unexpected" },
    ]) {
      expect(() => parseImportGapCandidate(input)).toThrow();
    }
  });

  it("rejects oversized input without printing it", async () => {
    const root = await mkdtemp(join(tmpdir(), "cbd-learn-test-"));
    try {
      const candidate = join(root, "candidate.json");
      await writeFile(candidate, "private-marker".repeat(400));
      const result = spawnSync(process.execPath, [...argv, candidate], {
        encoding: "utf8", timeout: 20_000,
      });
      expect(result.status).toBe(2);
      expect(result.stdout).toBe("");
      expect(result.stderr).not.toContain("private-marker");
      expect(result.stderr).not.toContain(root);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 30_000);
});
