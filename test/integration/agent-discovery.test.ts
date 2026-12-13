import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseAgentCases, verifyAgentCases } from "../../src/learning/agent-case.js";
import { runTrustedProcess } from "../../src/learning/trusted-process.js";

const fixture = {
  schemaVersion: 2,
  cases: [{
    broken: { specifier: "./fresh-gap", files: [], aliases: [] },
    working: { specifier: "./fresh-gap", files: ["fresh-gap.ts"], aliases: [] },
  }],
};

describe("agent contribution workflow", () => {
  it("discovers a new synthetic case through the CLI adapter and verifies it with the agent disconnected", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cbd-adapter-test-"));
    try {
      const adapter = join(dir, "adapter.mjs");
      await writeFile(adapter, [
        'let input = ""; for await (const chunk of process.stdin) input += chunk;',
        'const request = JSON.parse(input);',
        'if (request.protocol !== "codebase-doctor/import-correctness-v1" || request.checkout !== ".") process.exit(3);',
        'console.log(' + JSON.stringify(JSON.stringify(fixture)) + ');',
      ].join("\n"));
      const cli = resolve("src/cli.ts");
      const adj = await runTrustedProcess(process.execPath, [
        "--import", resolve("node_modules/tsx/dist/loader.mjs"), cli,
        "agent", "discover", dir, "--adapter", process.execPath, "--adapter-arg", adapter,
      ], { cwd: process.cwd(), timeoutMs: 15_000, maxBytes: 100_000 });
      const parsed = parseAgentCases(adj.stdout);
      expect(parsed).toEqual(fixture.cases);
      await rm(adapter);
      const verified = await verifyAgentCases(parsed, resolve("node_modules/.bin/tsc"));
      expect(verified).toEqual([{ case: 1, status: "confirmed-miss",
        current: { brokenReported: false, workingReported: false } }]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it("rejects unsafe paths, raw source and mismatched controls", () => {
    const { broken, working } = fixture.cases[0]!;
    for (const altered of [
      [{ broken: { ...broken, files: ["../../outside.ts"] }, working }],
      [{ broken: { ...broken, specifier: "./../outside" }, working }],
      [{ broken: { ...broken, source: "do not accept me" }, working }],
      [{ broken, working: { ...working, specifier: "./wrong-control" } }],
    ]) expect(() => parseAgentCases(JSON.stringify({ schemaVersion: 2, cases: altered }))).toThrow();
  });

  it("bounds process output and time", async () => {
    await expect(runTrustedProcess(process.execPath, ["-e", "process.stdout.write('a'.repeat(4096))"],
      { cwd: process.cwd(), timeoutMs: 3000, maxBytes: 128 })).rejects.toThrow("output limit");
    await expect(runTrustedProcess(process.execPath, ["-e", "setTimeout(() => {}, 10000)"],
      { cwd: process.cwd(), timeoutMs: 50, maxBytes: 128 })).rejects.toThrow("timed out");
  });
});
