---
name: gh-project-portfolio-reporting
description: Audit cross-repository release readiness, CI failure intake, recurring causes, issue/PR coverage, native Project draft proposals and scoped exports.
metadata:
  version: 1.0.0
---

# Portfolio reporting and CI failure intake
Use [router](../gh-project-manage/SKILL.md), [read audit](../gh-project-read-audit/SKILL.md) and [issue lifecycle](../gh-project-issue-lifecycle/SKILL.md). Read/report only unless separate specific native write authorization is verified.

- Resolve the intended Project with `gh_project_list`, `gh_project_view`, `gh_project_access`; authoritative repo identities and prior aliases/renames. Distinguish audit cohort from actual membership. Use complete paginated `gh_project_item_list` and `gh_project_snapshot` with explicit archive scope; fields via `gh_project_field_list`, `gh_project_issue_fields`; views via `gh_project_views_list`; workflows/status updates via `gh_project_workflow_list`, `gh_project_workflow_view`, `gh_status_update_list`. `gh_project_export` requires separate authorization, audience, exact repo and Project scope, caps, pagination and complete readable data. It is not a complete backup. Report unknown if unavailable.
- `gh_issue_list`, `gh_pr_list` are bounded; exact-limit results are not proof of completeness. Use authorized repository/Actions read connector for exhaustive current workflow/run/jobs/logs: no Actions logs or Gmail tool exists in the 61-tool contract. Only inspect authorized GitHub sender/recipient alias or verified event source. Deduplicate push/PR copies by canonical repo, run ID/attempt, branch/head SHA. Historical failure != current failure. Verify default-branch latest relevant run and exact-head open PR checks, distinct conclusions, failure step/root cause and recovery.
- Correlate repeated failures within each canonical repo to existing matching issues, draft issues or PRs. Verify hierarchy/dependencies via `gh_issue_inspect`; do not infer missing links from partial reads; preserve status and labels, don't create duplicates. Use authorized Vault Brain/manual references and link exact source.
- Report timestamp, source revision/client, scope, unique repos/aliases, project item counts by type/archive/status, open issues/PRs represented/missing, draft issues, affected default branch workflows and exact-head checks, recurring root cause, current recovery status, exact evidence run and issue links, prioritized next action. Distinguish observed, historical, verified, recovered, proposed and unknown.
- Prepare exact native draft title/body and Project target only if requested; do not call Markdown file a Project draft issue. Native `gh_project_item_create`, `gh_project_item_add`, `gh_project_draft_convert` require current operation-specific qualification and separate owner review. Match schema: conversion uses itemId, repoOwner, repo; no production writes or auto-triage from an event.

Hooks cue read-only refresh, not writes: authenticate, validate repo/run/attempt/SHA, deduplicate and confirm current state; existing issue receives a proposed update, not another auto-created issue. New hook subscriptions/access/schedules need separate authorization. [Actions workflow runs](https://docs.github.com/en/rest/actions/workflow-runs).
