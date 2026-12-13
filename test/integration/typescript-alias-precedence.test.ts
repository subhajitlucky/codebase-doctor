import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { scanCodebase } from "../../src/core/scan.js";

const config = (paths: Record<string, string[]>) => JSON.stringify({ compilerOptions: { paths } });

async function missingImports(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), "cbd-alias-test-"));
  try {
    for (const [path, contents] of Object.entries(files)) {
      const target = join(root, path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, contents);
    }
    const result = await scanCodebase({
      root, format: "json", runChecks: false, timeoutMs: 5_000, failOn: "high",
    });
    return result.findings.filter(({ ruleId }) => ruleId === "source/import-target-missing")
      .map(({ location }) => location?.path);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("TypeScript alias precedence", () => {
  it("does not let a broad wildcard hide a broken more-specific mapping", async () => {
    const files = {
      "tsconfig.json": config({
        "@demo/*": ["./src/fallback/*.ts"],
        "@demo/ui/*": ["./src/specific/*.ts"],
      }),
      "src/main.ts": 'import { n } from "@demo/ui/widget"; void n;',
      "src/fallback/ui/widget.ts": "export const n = 1;",
    };
    expect(await missingImports(files)).toEqual(["src/main.ts"]);
    expect(await missingImports({ ...files, "src/specific/widget.ts": "export const n = 2;" }))
      .toEqual([]);
  });

  it("keeps the first declared matching wildcard when prefixes tie", async () => {
    expect(await missingImports({
      "tsconfig.json": config({
        "@demo/*.entry": ["./src/declared-first/*.ts"],
        "@demo/*": ["./src/declared-second/*.ts"],
      }),
      "src/main.ts": 'import { n } from "@demo/widget.entry"; void n;',
      "src/declared-first/widget.ts": "export const n = 1;",
    })).toEqual([]);
  });

  it("uses the nearest config even when the nested directory sorts after root tsconfig.json", async () => {
    expect(await missingImports({
      "tsconfig.json": config({ "@demo/widget": ["./src/missing.ts"] }),
      "web/tsconfig.json": config({ "@demo/widget": ["./widget.ts"] }),
      "web/main.ts": 'import { n } from "@demo/widget"; void n;',
      "web/widget.ts": "export const n = 1;",
    })).toEqual([]);
  });
});
