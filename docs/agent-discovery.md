# Bring your own review agent

Use a provider-neutral CLI to turn an overlooked **module-resolution correctness
bug** into test evidence for a Codebase Doctor contribution. The scanner itself
still runs offline. The original `learn` demo remains available.

## 1. Connect an adapter and get candidates

    codebase-doctor agent discover ./my-project \
      --adapter ./my-review-adapter \
      --adapter-arg=--read-only > candidate.json

The adapter is a trusted executable you choose. It runs in the target checkout
with your local user permissions; this is **not** an OS sandbox. Use a trusted
adapter, an authorized checkout, and your agent's read-only settings. If the
adapter calls a hosted provider, review what data it sends before you run it.
Doctor makes no model requests itself. Avoid running this command in untrusted
CI or granting the adapter automatic GitHub write permission.

Doctor takes a read-only scan first and sends one JSON object to the adapter on
stdin. The object identifies protocol 'codebase-doctor/import-correctness-v1',
contains the proposed scope, some already-caught locations (at most 100),
the source graph status, and an example response. The adapter can open the
selected checkout to look for an overlooked import. It must print **only** a
single response JSON object to stdout. Its log output may go to stderr, within
the same output cap. Respond with an empty cases array when there is no candidate.

An example new candidate, not a predefined case ID:

    {
      "schemaVersion": 2,
      "cases": [{
        "broken": {
          "specifier": "./feature-metrics",
          "files": [],
          "aliases": []
        },
        "working": {
          "specifier": "./feature-metrics",
          "files": ["feature-metrics.ts"],
          "aliases": []
        }
      }]
    }

These are declarative descriptions, not executable code. Both sides import the
same synthetic specifier from an entry file; list invented relative paths for
placeholder TS files. Alias objects in the array have a literal 'key' and an
array of relative 'targets', for example '@demo/*' and ['./src/*.ts'].
A candidate must not include copied source, actual project names or paths,
credentials, commands, arbitrary prose, security reports, or patches. The
validator enforces shape and path limits; a human still checks that the names
are truly synthetic. The protocol is bounded to eight cases and 64 KiB.

## 2. Prove a missed import offline

    codebase-doctor agent verify candidate.json --compiler /path/to/tsc

Use an already-installed, trusted TypeScript compiler. Doctor builds tiny
temporary fixtures; it never executes their source. TypeScript must emit one
missing-module diagnostic on the broken import and accept the working control.
An unproven claim is reported as 'unconfirmed'. An independently proven case
that the current scanner doesn't flag is a 'confirmed-miss'. That can reflect
a coverage gap rather than a defect in an existing rule. A confirmed miss is
a review lead, not a reason for the agent to author a noisy heuristic.

## 3. Prepare a draft PR against Codebase Doctor

Have your agent work in a **separate checkout of Codebase Doctor**. Ask for the
smallest rule change and a regression test with the synthetic broken input and
its working control. Build an unpatched baseline checkout and the proposed
checkout. With the agent disconnected, run the verifier from the proposed one:

    node dist/cli.js agent verify candidate.json \
      --compiler /path/to/tsc \
      --baseline-cli /path/to/unpatched/dist/cli.js \
      --require-fixed

'fixed-offline' requires TypeScript's independent proof, a miss in the baseline,
a finding in the patched scanner, and no finding for the working control in
the patched scanner. Use built checkouts you trust; no package install or model
connection is performed by the verifier. Run the existing regression suite too.

For the draft description, replace '--require-fixed' with '--pr-body' and save
its output to a file. It produces a summary and candidate digest only when all
cases pass the gate. Review the candidate, branch and body yourself; then
have the agent open the approved draft on your fork's branch against
[subhajitlucky/codebase-doctor](https://github.com/subhajitlucky/codebase-doctor).
Don't commit anything to the repository that the agent initially reviewed. For example, after you approve the fork, branch,
and content, the agent can run:

    gh pr create --repo subhajitlucky/codebase-doctor --base main \
      --head YOUR_HANDLE:your-fix-branch --draft \
      --title "Catch the verified missing import" --body-file pr-body.md

The CLI does not post to GitHub, apply model patches, or merge PRs.

This first connector handles TypeScript import-resolution candidates, not every
bug or language. For security-sensitive reports, follow [SECURITY.md](../SECURITY.md)
rather than using this public contribution flow.
