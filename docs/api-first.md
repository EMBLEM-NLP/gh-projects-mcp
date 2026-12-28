# Programmatic project administration

Use the deployed MCP contract first. Check the active identity, backend, real tool schemas and bridge policy. For missing capabilities, use the shared client, authenticated CLI, or documented REST/GraphQL operations under the same authorization. A denial never authorizes another identity or a less restrictive route.

Before a field edit, read the project, field and item IDs from the same board. Call `gh_project_item_scope` with owner, number, projectId, itemId and fieldId. The edit handler repeats scope verification. An operator can set `GH_PROJECTS_ITEM_OWNERS` to comma-separated GitHub logins as an additional restriction on this route. An empty configured list denies all. Use the same verified owner in the bridge's own allowlist check. A client-supplied login alone is insufficient. The bridge can reject a call before the server sees it.

Treat a session initialization error as a broken connection. If a send was possible or its outcome is unknown, preserve the claim and reconcile by authorized readback only. A new session cannot rearm a consumed operation. Distinguish a policy rejection from a session error, an inaccessible node and a confirmed owner mismatch.

Use the [ordered view API](ordered-views.md) for new sorted or grouped views. Existing grouping and auto-add authoring have isolated browser handlers. When the API lacks the requested operation, record a structured fallback before any UI work. The built-in handlers emit JSON to stderr with operation, reason, gap, timestamp and tracking URL. An external client must record its own fallback, including unsupported capability, tracking URL or proposed remediation, and readback result. Exclude credentials, board contents and sensitive identifiers.

## Deployment acceptance

During an incident, follow [read-only recovery](HOSTED-CHATGPT-RUNBOOK.md#incident-stop-and-read-only-recovery). Do not use the future write-profile checks below to restore a held service. Never replay uncertain actions or use private export for a recovery probe.

1. Run tests, lint, contract generation and parity checks on the integrated revision. Never deploy a stale stacked branch over newer main changes.
2. Compare the served MCP tools/list response with the pinned contract using `node scripts/check-hosted-tools.mjs tools.json preflight.json`. Use decoded JSON from the actual client. Supply the decoded gh_preflight response with its bridge policy. Missing or extra tools, missing schema keys and blocked preview access require review.
3. Check that omitted or false apply previews only, and true requires approval bound to the exact pair. Never add a whole dual-mode tool to a blanket write allowlist. Verify ownership, repository scope and server-side guards before enabling any writes.
4. Use separately authorized, bounded project and item-scope reads before considering a designated canary. Keep an authenticated read-only recovery build and the latest protected state checkpoint. A successful list call grants no rollout or mutation permission.

## Combined candidate

This checkout combines [guarded native links](https://github.com/EMBLEM-NLP/gh-projects-mcp/pull/85),
[conditional approval](https://github.com/EMBLEM-NLP/gh-projects-mcp/pull/104),
[resource hyperlinks](https://github.com/EMBLEM-NLP/gh-projects-mcp/pull/103)
and [project administration](https://github.com/EMBLEM-NLP/gh-projects-mcp/pull/105).
The server advertises 61 tools including [deployment diagnostics](deployment-diagnostics.md). Check for `apply` before requesting any
sub-issue preview. A legacy server may execute the mutation immediately.
The 46-tool bridge observed on 2026-12-14 does not expose the new membership
probe. Its policy, approval dispatch and service restart remain host-side work.
