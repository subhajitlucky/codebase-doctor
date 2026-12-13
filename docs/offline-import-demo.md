# 60-second demo: a bug the old scanner missed

The test case is small: `@demo/widget` has an exact TypeScript path mapping and a
wildcard fallback. Only the fallback file exists. TypeScript rejects the import:
an exact mapping takes precedence even when its target is missing. The old
scanner accepted the fallback. The working control adds the exact target.

## Run it from a fresh checkout

Use a supported Node version and install the locked dependencies in both
checkouts. The baseline is the public commit immediately before the scanner fix
used in this demo.

```sh
git clone --branch feat/connect-review-agent https://github.com/subhajitlucky/codebase-doctor.git
cd codebase-doctor
git worktree add --detach ../cbd-demo-baseline 27735455caa444667103b16a9c8ef0907a01b23c
npm ci && npm run build
(cd ../cbd-demo-baseline && npm ci && npm run build)
node examples/offline-import-demo.mjs ../cbd-demo-baseline/dist/cli.js
```

Dependencies are downloaded during setup. The demo itself uses local tools,
synthetic files, and a deterministic stand-in adapter. It does not use an API
key, call a live model, or publish anything. An actual user-selected adapter
can use the same CLI protocol.

**What to look for:** `fixed-offline`. A local TypeScript compiler
rejects the broken fixture and accepts the control. The baseline scanner misses
the broken import, the current scanner flags it, and neither scanner flags the
working control. The demo exits nonzero if the fix cannot be independently
verified.

The [adapter guide](agent-discovery.md) shows how to bring your own agent and
turn the evidence into a reviewed draft contribution.
