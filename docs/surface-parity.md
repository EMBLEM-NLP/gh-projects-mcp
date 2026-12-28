# Four-surface parity and approval-gated project administration

The 61-tool source contract is not a grant of access. This candidate addresses the
observed gap on [Project #1 — gh-projects-mcp Roadmap](https://github.com/orgs/EMBLEM-NLP/projects/1)
and [#94 — conditional approval](https://github.com/EMBLEM-NLP/gh-projects-mcp/issues/94),
[#107 — deployment diagnostics](https://github.com/EMBLEM-NLP/gh-projects-mcp/issues/107)
and [#118 — distribution and client verification](https://github.com/EMBLEM-NLP/gh-projects-mcp/issues/118).

## Reference relay profile (not deployed)

`lib/project-operation-policy.mjs` exposes an explicit candidate profile and a
host-side dispatch guard, **not** a permission grant, connector registration,
or replacement for GitHub's authorization. It preserves seven routine operations,
proposes five more (create board, metadata-only edit, same-owner repository link,
draft conversion, field creation), and permits scoped sub-issue previews separately
from exact-pair approved applies. All other operations remain denied by this
dispatcher. In particular access changes, lifecycle/visibility changes, deletes,
PR merges, workflow authoring, browser grouping, and view pruning are not eligible.
Existing read-only routing is unchanged; export is outside this profile.

The actual relay must integrate the module in its trusted call dispatcher, not as
a client-callable approval endpoint. The operator configures an explicit owner,
project and repository allowlist. For every routed operation, implement
`resolveScope` using the current authenticated GitHub identity: resolve all
explicit names and all node IDs, their membership, target repo ownership and
required rights, including both native issue IDs; reject unknown or out-of-scope
targets. Return an opaque stable fingerprint of the verified identity and
targets (including relevant authorization state). Do not take scope decisions
from tool arguments. Approve the immutable exact proposal through the host's
real approval mechanism; the dispatcher re-resolves scope after approval and
invokes only the bound payload. For the conditional path, map omitted/false
`apply` to preview, and true to exact ordered pair approval. Do not blanket
allowlist this dual-mode tool. Verify post-write state using the same identity,
and fail closed if the result is ambiguous. Do not auto-retry or reuse approval.

After integration, report `projectOperationPolicy` (or `dotBridge` in the
existing relay diagnostic) with policy ID `routine-project-writes-v2-candidate`,
the exact `routineWrites` exported by the module, `destructiveWrites: "locked"`
and this conditional rule:

```json
{
  "tool": "gh_subissue_link",
  "parameter": "apply",
  "equals": true,
  "otherwise": "readOnly",
  "bind": ["parentNodeId", "childNodeId"]
}
```

This is a reference adapter for the separately operated Mac bridge. Do not
label the deployed bridge as this profile until its host-side enforcement and
approval integration are real and tested.

## Independent client receipts (no browser)

These [parity checks](../lib/surface-parity.mjs) expect the future write profile. During the hold, follow [read-only recovery](HOSTED-CHATGPT-RUNBOOK.md#incident-stop-and-read-only-recovery). Never enable writes to satisfy a parity check.

For each surface separately — `chatgpt`, `codex`, `codex-cloud`, `dot` — collect:
- All pages of actual protocol tools/list (unique names, input/output schemas);
  never substitute the source manifest for a surfaced response.
- Decoded live preflight (including reported bridge policy if applicable).
- Decoded runtime revision/version and expected full reviewed revision.
- In a designated private canary, actual approval rejection (no mutation),
  an explicitly approved routine write and readback, native preview (no write)
  and approved exact pair apply/readback if enabled. Verify destructive and
  cross-scope calls are denied using a non-destructive fixture/preview.
- Separate CLI/SDK/skill installation and invocation evidence for the surface
  where these modalities are available. Remote ChatGPT/Dot callers need not
  have a local shell; record N/A with reason rather than inventing one.

Combine the first three decoded receipts into a JSON object with properties
`surface`, `served`, `preflight`, `runtime`, and `expectedRevision`.
Run:

```sh
gh-projects verify-surface < receipt.json
```

The same offline checker is exported as `verifySurface` in the JS SDK.
The older `scripts/check-hosted-tools.mjs` accepts a tools/list JSON and a decoded
preflight JSON and checks schemas (including required fields and types) and
the candidate profile. Both reject incomplete lists, duplicate names, schema
drift or policy mismatch. The SDK/CLI checker also checks runtime revision,
version and live backend readiness. Static success is **not** proof of an
approved write. Record the canary receipts separately and keep untested surfaces pending.

Keep an authenticated read-only recovery artifact and configuration available.
Preserve the current ledger across software rollback. Never disable gates, share
credentials in chat or use a browser to bypass a denial. UI-only capabilities
remain explicitly out of scope.
