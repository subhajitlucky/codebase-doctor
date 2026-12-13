// One ordinary TypeScript import regression, with a deterministic adapter.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const aliases = [
  { key: "@demo/*", targets: ["./src/fallback/*.ts"] },
  { key: "@demo/widget", targets: ["./src/exact.ts"] },
];
const candidate = {
  schemaVersion: 2,
  cases: [{
    broken: { specifier: "@demo/widget", files: ["src/fallback/widget.ts"], aliases },
    working: { specifier: "@demo/widget", files: ["src/fallback/widget.ts", "src/exact.ts"], aliases },
  }],
};

async function emitCandidate() {
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  const request = JSON.parse(input);
  if (request.protocol !== "codebase-doctor/import-correctness-v1") {
    throw new Error("Unexpected adapter protocol");
  }
  process.stdout.write(JSON.stringify(candidate));
}

function run(cli, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    encoding: "utf8", timeout: 30000, windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(result.stderr.trim() || result.stdout.trim() || "CLI failed");
  }
  return result.stdout;
}

function demo(baseline) {
  const temp = mkdtempSync(join(tmpdir(), "cbd-offline-demo-"));
  try {
    const project = join(temp, "project");
    mkdirSync(join(project, "src/fallback"), { recursive: true });
    writeFileSync(join(project, "tsconfig.json"), JSON.stringify({
      compilerOptions: { paths: Object.fromEntries(aliases.map(({ key, targets }) => [key, targets])) },
    }));
    writeFileSync(join(project, "src/index.ts"), 'import "@demo/widget";\n');
    writeFileSync(join(project, "src/fallback/widget.ts"), "export {};\n");
    const cli = join(root, "dist/cli.js");
    const adapter = fileURLToPath(import.meta.url);
    const candidateFile = join(temp, "candidate.json");
    writeFileSync(candidateFile, run(cli, "agent", "discover", project, "--adapter", process.execPath, "--adapter-arg", adapter, "--adapter-arg=--emit-candidate"));
    const report = JSON.parse(run(cli, "agent", "verify", candidateFile,
      "--compiler", join(root, "node_modules/typescript/bin/tsc"),
      "--baseline-cli", resolve(baseline), "--require-fixed"));
    console.log("Broken: exact @demo/widget alias points to a missing file; wildcard fallback exists.");
    console.log("Control: the exact target exists.");
    console.log(JSON.stringify(report.results, null, 2));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[2] === "--emit-candidate") {
  await emitCandidate();
} else if (process.argv.length === 3) {
  demo(process.argv[2]);
} else {
  console.error("Usage: node examples/offline-import-demo.mjs /path/to/baseline/dist/cli.js");
  process.exitCode = 2;
}
