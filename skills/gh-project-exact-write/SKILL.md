---
name: gh-project-exact-write
description: Prepare and independently verify exact owner-approved GitHub Projects writes using the protected proposal, passkey review, durable intent journal and native-only readback.
metadata:
  version: 1.0.0
---

# Exact-action write approval
Follow [the canonical router](../gh-project-manage/SKILL.md) and [the native contract](../../contracts/tools.json). The declared schema and a client approval flag are not a grant. Use the current authenticated runtime's actual policy; neither a host Allow card nor `confirm:true`, `apply:true`, CLI approval flag or generic Code Mode execution proves the owner decision. Do not use raw CLI/API, connector, browser or different identity to bypass a denial.

1. Read `gh_auth_status`, `gh_preflight`, `gh_runtime_version`, `gh_tool_inventory`, `gh_project_item_scope` and operation-specific native reads. Verify the actual principal, audience, authorized target, immutable IDs, old and new values, workflow effects, unchanged controls and freshness. Refuse if data partial, scope ambiguous, operation locked, intent previously claimed or backend isolation unproven.
2. Submit a proposal only for the operation qualified on that exact scope and runtime. The connector may return a review link without modifying GitHub. Owner must inspect the exact operation, target, change and expiry on the independently authenticated private review endpoint; on iPhone use standalone Safari. Face ID alone is not a verified decision. Deny/expired/altered/replayed review means no mutation.
3. After approval the owner host verifies cryptographic assertion, fresh preconditions and stable intent; durably claim before exactly one backend invocation. A signed fixture is not an actual passkey or GitHub mutation. Never show private credentials, enrollment codes or host metadata outside the approved audience.
4. Require native acknowledgement and independently read actual desired state, exact IDs and unaffected controls. Distinguish awaiting review, denied, locked, executed/verified, uncertain and failed. A missing, ambiguous or inconsistent acknowledgement preserves the claim; bounded read-only reconciliation is permitted, never automatic write retry, journal reset or fresh proposal of the same claimed action. An independent post-state match does not alone attribute a mutation.
5. Narrow status editing and corrected native draft creation have live canary evidence; other operations need separate live qualifications. A different target, value, operation, client or deployment requires its own verified scope. Destructive/access-changing and unsupported browser operations stay locked. No rollout, merge, permission change or false completion from passing fixtures.

The shared event contract is read-only: decision/receipt events describe a state; an external delivery never grants write authority. Only the trusted owner service may mutate after the exact decision. [Candidate draft pull request](https://github.com/EMBLEM-NLP/gh-projects-mcp/pull/138).
