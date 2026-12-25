# Read-only uncertain-write reconciliation (SDK review candidate)

Reference: [Issue #128 — Make connector reads and uncertain writes safe to retry](https://github.com/EMBLEM-NLP/gh-projects-mcp/issues/128).

The single-select status/priority field update recovery below is independent of
the original write request. [Pull request #130 — Continue Project item field
values and bound SDK read retries](https://github.com/EMBLEM-NLP/gh-projects-mcp/pull/130)
already shipped bounded SDK HTTP reads on main:
three attempts, a five-second read budget, bounded `Retry-After`, and
in-flight matching reads coalesced only within one authenticated connection.
Neither setup requests, batches, unknown tools, conditional preview/apply calls
nor writes are automatically replayed.

## Explicit state readback after an uncertain write

Retain the original approved scope and desired option ID before attempting a
mutation. If its acknowledgement is lost, stop. Reconnect the same authenticated,
authorized SDK identity if the transport failed; never retry the write to get an
acknowledgement. An optional JS SDK export (not a new MCP operation) then reads exact
Project and item/field scope, and bounded complete field-value pages.

```js
import { connectProjects, reconcileProjectItemSingleSelect } from 'gh-projects-mcp';

// Resolve the requested Project, item, field and option IDs from authoritative
// metadata. Keep the identity from the exact approved request across a restart.
const identity = {
  owner: expectedOwner, number: expectedProjectNumber,
  projectId: expectedProjectId, itemId: expectedProjectItemId,
  fieldId: expectedFieldId, optionId: expectedSingleSelectOptionId,
};
const client = await connectProjects({url: approvedEndpoint, token: approvedCredential});
try {
  const receipt = await reconcileProjectItemSingleSelect(client, identity);
  // Persist receipt in the local operation audit; do not re-send the mutation.
} finally {
  await client.close();
}
```

The supplied owner and numeric Project ID, Project node ID, item node ID, and
field node ID must all match the read-only `gh_project_item_scope` result. The
readback must be for the same active item, field page counts and item update
timestamp; it refuses repeated cursors, missing/duplicate field identities,
changed scope or time, wrong value type, and missing target option. It reads at
most ten 100-value pages, using the server's bound field continuation rather
than item pagination. Dates, iterations, multi-selects and other write kinds
remain explicitly outside this helper.

Outcomes are:

- `desired-state-present`: the exact desired option ID is presently observed
  inside the expected item/field; the helper returns one receipt, not a claim
  that the prior write caused that state.
- `different`: a different exact option is observed. Stop and review.
- `unknown`: permission, identity, archival state, type, absence, completeness,
  continuation or another read issue precludes reconciliation. Stop and review.

Each outcome has `replayPermitted:false` and `writeAttributionVerified:false`.
This helper does not call an edit, create or delete operation, grant approval,
retry writes, persist credentials, or relax policy. Even a matching value cannot
establish the original call executed exactly once: concurrent edits or an
earlier equal value can have the same observational result. A fresh human or
trusted-host approval for a separately planned action is a distinct decision.

## Layer evidence and remaining gates

The local loopback fixture distinguishes synthetic client-to-gateway hits
from synthetic gateway-to-bridge hits; a first read 429 before bridge
invocation exercises the existing bounded SDK retry and session-header
isolation. In the fake rejected-write case the gateway receives exactly one
request and the bridge receives none. In the fake lost-ack case the bridge
applies one mutation, the transport loses the response, a new SDK instance
reads the preserved fake state, and no second mutation is ever sent.

This proves those loopback mechanics using the repository SDK, not the
external managed Dot/ChatGPT gateway or a real restart of a production service.
The HTTP status alone cannot attribute a real 429 to GitHub, the Mac bridge, or
the managed gateway. That requires independent, sanitized same-time transport
and bridge observability (or trusted gateway telemetry), including attempted
operation category, timestamp, accepted/rejected boundary, elapsed budget and
terminal outcome, without secrets or user payloads. Do not infer origin from an
untrusted upstream body or header. Existing connector, tunnel and permissions
remain unchanged by this review. Live read-only canary verification and
host-specific gateway failure/readback acceptance remain open in #128.
