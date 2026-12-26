---
name: gh-project-read-audit
description: Audit GitHub Projects v2 inventory, fields, membership, native issue relationships, workflows, views, status updates and client evidence without mutations.
metadata:
  version: 1.0.0
---

# GitHub Projects read audit
Read [the canonical router](../gh-project-manage/SKILL.md). This skill is read-only. Never substitute a cached tool list, guessed identifier, different backend or connector for actual client evidence.

1. Identify the current backend and client with `gh_auth_status`, `gh_preflight`, `gh_runtime_version`, `gh_tool_inventory` and `gh_deployment_drift`. Only use a live probe on an authorized scope. Compare complete actual schemas with [the contract](../../contracts/tools.json); distinguish advertised, synthetic, independently live-verified, unavailable and locked.
2. Resolve owner, Project number and node ID through `gh_project_list`, `gh_project_view`, `gh_project_access`. Access output does not prove all direct or effective roles. Use `gh_project_snapshot` for bounded metadata and status counts, not whole-Project totals unless complete.
3. Inventory `gh_project_field_list`, `gh_project_issue_fields` (organization reusable fields and attachment wrappers). For `gh_project_item_list` set explicit archive scope and page size; keep filters fixed, follow every cursor, reject duplicates, reconcile totals. Complete item field-value continuations separately, check unavailable/partial fields. Unknown is not empty.
4. Inspect `gh_project_views_list` and nested completeness, paged `gh_project_workflow_list` and `gh_project_workflow_view`, `gh_status_update_list`. Workflow metadata alone does not prove triggers/actions or external isolation. `gh_project_export` is a broad, separately gated comparison projection, not a full backup.
5. Correlate `gh_issue_list`, `gh_issue_inspect`, `gh_pr_list` by exact repo and issue/PR number, canonical URL, content ID and Project item ID. Preserve distinction between draft issue, issue, PR, closed, merged, archived and Status: Done. Complete parent/sub-issue/blocker reads; unavailable edges are not zero.
6. Produce scope, client/runtime, time, count/completeness, unresolved gap and exact evidence links with `gh_resource_links` when applicable. Recommend reconciliation without mutation.

A read-only event may cue fresh reads, never approval or writes. Authenticate source, deduplicate, verify current native state and keep scope bounded. See [shared hook contract](../../contracts/skill-workflows.json).
