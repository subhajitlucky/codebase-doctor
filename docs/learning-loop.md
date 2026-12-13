# Bring your own agent: contribute a scanner regression

The public scanner does not train a model or change its own rules at runtime.
Any compatible agent can call Doctor through the existing [read-only MCP setup](agents.md).
Agents without MCP can read the local JSON produced by
`codebase-doctor audit . --json`. Doctor does not upload this report, call a
model, or need an API key. A separate hosted agent may process anything you
share with it, so review its permissions and only share code you may disclose.

## Pilot: exact TypeScript path aliases beat wildcard aliases

An agent compares its review against Doctor's findings **and coverage** at the
same revision and scope. Use the pilot if the candidate is an exact TypeScript
alias hidden by an otherwise matching wildcard alias. A claim is not proof.
The two fixtures are authored in the tool; there is no way for the candidate
file to supply source code, commands, repository paths, or URLs.

Save this as `candidate.json`:

```json
{"schemaVersion":1,"caseId":"typescript-exact-alias-precedence"}
```

From a checkout of the feature branch:

```bash
npm ci
node dist/cli.js learn candidate.json
```

The command checks a synthetic broken case (only the wildcard target exists)
and a corrected control (only the exact target exists). The exact mapping must
win in both. It emits one JSON object:

- `covered`: the stable missing-import rule caught the broken fixture and did
  not flag the control (exit 0).
- `missed`: the rule did not report the known broken fixture (exit 1).
- `false-positive`: the working control was flagged (exit 1); inspect both
  booleans for the details.
- Invalid input or an operational failure exits 2, with no result to interpret.

This is deliberately not a general-purpose agent runner or fixture executor.
It creates and removes its own temporary files and does not run fixture code,
execute agent-provided scripts, change the user's repo, upload anything,
publish a PR, or merge. `covered` is a statement about two fixtures, not about
the overall health of anyone's repo.

## Propose a new case

1. Compare the same revision, scope, and coverage. An existing finding, a
   skipped check, and a newly reproduced blind spot are different things.
2. Reduce the behavior to a synthetic broken case, a working control, and when
   useful an adjacent case that the proposed fix must preserve.
3. Run that fixture against the old scanner before changing its rule. Make
   sure the working case stays clean. If no reliable deterministic check is
   possible, propose clearer coverage reporting instead of a finding.
4. Use the public **Scanner coverage gap** issue form, or prepare a branch and
   manually open a PR with the fixtures and the smallest rule change. Search
   first by rule and failure shape to avoid duplicates. The maintainer reviews
   and merges; there is no automatic publishing, attribution or merge.
   Follow [SECURITY.md](../SECURITY.md) for sensitive reports.

## Pilot regression scoreboard

| Scanner source | Broken fixture reported? | Working control reported? |
| --- | --- | --- |
| Main `2773545`, same harness, unchanged resolver | No | Yes |
| Pilot branch, exact-alias precedence fixed | Yes | No |

This is a two-fixture comparison, not a claim about performance or all
TypeScript resolution. The CLI's JSON fields support recording further
before/after results. The public gap issue form is a starting inbox; review
and deduplication are manual.

## Related: test suggestions

`codebase-doctor suggest-tests . --base origin/main` shows conventional JS/TS
test files reached by a changed source file, the static path connecting them,
and directly changed tests that still exist. Changes to resolution configuration
are listed explicitly and make the suggestions incomplete. The command never
runs tests. Use it as a shortlist,
not as justification to skip broader checks: dynamic imports, configuration
and test registration can hide dependencies from the graph.
