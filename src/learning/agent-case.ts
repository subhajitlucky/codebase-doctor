import { constants } from "node:fs";
import { mkdir, mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { scanCodebase } from "../core/scan.js";
import { MISSING_IMPORT_TARGET_RULE_ID, SOURCE_INTEGRITY_DOCTOR_ID } from "../source-integrity/types.js";
import { runTrustedProcess } from "./trusted-process.js";

export const CASE_LIMIT = 8;
export const CASE_BYTES = 64 * 1024;
const ENTRY = "entry.ts";
const MODULE = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.ts$/;
const ALIAS = /^@[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.*-]+)+$/;
const RELATIVE = /^(?:\.{1,2}\/)+(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)?$/;

type Fixture = {
  readonly specifier: string;
  readonly files: readonly string[];
  readonly aliases: readonly { key: string; targets: readonly string[] }[];
};
export type AgentCase = { readonly broken: Fixture; readonly working: Fixture };

function record(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    !keys.every((key) => Object.hasOwn(value, key))) throw new Error("Invalid case shape.");
  return value as Record<string, unknown>;
}

function list<T>(value: unknown, cap: number, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > cap) throw new Error("Case list exceeds its bounds.");
  return value.map(parse);
}

function checked(value: unknown, regex: RegExp): string {
  if (typeof value !== "string" || value.length > 96 || value.includes(String.fromCharCode(10)) || value.includes(String.fromCharCode(13)) || !regex.test(value)) {
    throw new Error("Invalid synthetic name or import.");
  }
  return value;
}

function parseFixture(value: unknown): Fixture {
  const { specifier, files, aliases } = record(value, ["specifier", "files", "aliases"]);
  const paths = list(files, 24, (x) => checked(x, MODULE));
  if (paths.includes(ENTRY) || new Set(paths).size !== paths.length) {
    throw new Error("Duplicate or reserved fixture path.");
  }
  const mappings = list(aliases, 16, (x) => {
    const alias = record(x, ["key", "targets"]);
    const key = checked(alias.key, ALIAS);
    if ((key.match(/\*/g)?.length ?? 0) > 1) throw new Error("Only one alias wildcard is allowed.");
    const targets = list(alias.targets, 4, (t) => checked(t, /^(?:\.\/)?(?:[A-Za-z0-9_*-]+\/)*[A-Za-z0-9_*-]+\.ts$/));
    if (targets.length === 0 || targets.some((t) => (t.match(/\*/g)?.length ?? 0) > 1)) {
      throw new Error("Alias target list is empty or has too many wildcards.");
    }
    return { key, targets };
  });
  if (new Set(mappings.map(({ key }) => key)).size !== mappings.length) {
    throw new Error("Duplicate alias mapping.");
  }
  const imported = checked(specifier, typeof specifier === "string" && RELATIVE.test(specifier) ? RELATIVE : ALIAS);
  if (imported.includes("*") || imported.split("/").some(segment => segment === "..")) throw new Error("Unsupported entry import.");
  return { specifier: imported, files: paths, aliases: mappings };
}

export function parseAgentCases(text: string): AgentCase[] {
  if (Buffer.byteLength(text) > CASE_BYTES) throw new Error("Candidate exceeds 64 KiB.");
  const value: unknown = JSON.parse(text);
  const { schemaVersion, cases } = record(value, ["schemaVersion", "cases"]);
  if (schemaVersion !== 2) throw new Error("Expected candidate schemaVersion 2.");
  const parsed = list(cases, CASE_LIMIT, (x) => {
    const c = record(x, ["broken", "working"]);
    const broken = parseFixture(c.broken);
    const working = parseFixture(c.working);
    if (broken.specifier !== working.specifier) throw new Error("The control must use the same import.");
    return { broken, working };
  });
  return [...new Map(parsed.map(c => [JSON.stringify(c), c])).values()];
}

export async function readAgentCases(path: string): Promise<AgentCase[]> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    if (!(await file.stat()).isFile()) throw new Error("Candidate must be a regular file.");
    const buffer = Buffer.alloc(CASE_BYTES + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, null);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset > CASE_BYTES) throw new Error("Candidate exceeds 64 KiB.");
    return parseAgentCases(buffer.toString("utf8", 0, offset));
  } finally {
    await file.close();
  }
}

async function writeFixture(root: string, fixture: Fixture): Promise<void> {
  await mkdir(root, { recursive: true });
  for (const path of fixture.files) {
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, "export {};\n");
  }
  await writeFile(join(root, ENTRY),
    "import * as moduleUnderTest from " + JSON.stringify(fixture.specifier) + ";\nvoid moduleUnderTest;\n");
  await writeFile(join(root, "tsconfig.json"), JSON.stringify({
    compilerOptions: {
      module: "preserve", moduleResolution: "bundler", noEmit: true, allowImportingTsExtensions: true, types: [],
      paths: Object.fromEntries(fixture.aliases.map(({ key, targets }) => [key, targets])),
    },
    files: [ENTRY],
  }));
}

async function reportsMissing(root: string, baselineCli?: string): Promise<boolean> {
  const run = baselineCli === undefined
    ? await scanCodebase({ root, runChecks: false, format: "json", timeoutMs: 5_000, failOn: "none" })
    : JSON.parse((await runTrustedProcess(process.execPath,
      [resolve(baselineCli), "scan", root, "--format", "json", "--fail-on", "none"],
      { cwd: root, timeoutMs: 30_000, maxBytes: 2_000_000 })).stdout);
  if (!Array.isArray(run.doctorRuns) || !run.doctorRuns.some(
    (entry: { doctorId: string; status: string }) =>
      entry.doctorId === SOURCE_INTEGRITY_DOCTOR_ID && entry.status === "completed"
  ) || !Array.isArray(run.findings)) throw new Error("Source-integrity scan did not complete.");
  return run.findings.some((entry: { ruleId: string; location?: { path: string } }) =>
    entry.ruleId === MISSING_IMPORT_TARGET_RULE_ID && entry.location?.path === ENTRY);
}

export async function verifyAgentCases(cases: readonly AgentCase[], compiler: string, baselineCli?: string) {
  if (cases.length === 0) throw new Error("No candidate cases to verify.");
  const temp = await mkdtemp(join(tmpdir(), "codebase-doctor-agent-case-"));
  try {
    const results = [];
    for (const [index, candidate] of cases.entries()) {
      const broken = join(temp, String(index), "broken");
      const working = join(temp, String(index), "working");
      await writeFixture(broken, candidate.broken);
      await writeFixture(working, candidate.working);
      const proof = async (cwd: string) => runTrustedProcess(compiler, ["-p", "tsconfig.json", "--pretty", "false"],
        { cwd, timeoutMs: 15_000, maxBytes: CASE_BYTES, acceptNonzero: true });
      const b = await proof(broken);
      const w = await proof(working);
      const diagnostics = (b.stdout + "\n" + b.stderr).split(/\r?\n/).filter(s => /\bTS\d+:/.test(s));
      const proven = b.code !== 0 && w.code === 0 && diagnostics.length === 1 &&
        /(?:^|\/)entry\.ts\(1,\d+\): error TS2307:/.test(diagnostics[0] ?? "");
      if (!proven) {
        results.push({ case: index + 1, status: "unconfirmed" });
        continue;
      }
      const current = {
        brokenReported: await reportsMissing(broken),
        workingReported: await reportsMissing(working),
      };
      const baseline = baselineCli === undefined ? undefined : {
        brokenReported: await reportsMissing(broken, baselineCli),
        workingReported: await reportsMissing(working, baselineCli),
      };
      const status = current.workingReported ? "false-positive"
        : !current.brokenReported ? "confirmed-miss"
        : baseline === undefined || baseline.brokenReported ? "covered"
        : "fixed-offline";
      results.push({ case: index + 1, status, current, ...(baseline === undefined ? {} : { baseline }) });
    }
    return results;
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
