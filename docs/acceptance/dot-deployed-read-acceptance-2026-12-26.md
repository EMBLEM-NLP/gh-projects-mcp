# Deployed Dot protected-read acceptance receipt

**Observed:** 2026-12-26 01:11–01:13 UTC

**Surface:** actual deployed Dot GitHub Projects connector, stdio transport, runtime v1.9.0

**Runtime source revision:** [38869f597fad3e506e102d99b06cddfccdfc5f6d](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/38869f597fad3e506e102d99b06cddfccdfc5f6d)

**Candidate source not deployed by this receipt:** [a12218930c8f134b46da7b38f2700b4bf976b873](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/a12218930c8f134b46da7b38f2700b4bf976b873)

The actual Dot connector execution recorded 21/21 protected read tool names returning success. Runtime/version and deployment drift diagnostics identified the deployed revision and no tracked changes. Preflight reported live REST/GraphQL and Projects reads ready, while the Dot bridge remains in read-only incident hold with an empty routine-write allowlist and destructive writes locked. No writes or access broadening occurred. The success count includes diagnostic and offline-design operations; it does not imply every operation queried a native GitHub API.

| Operation | Sanitized observation |
|---|---|
| `gh_auth_status` | Success; masked authentication diagnostic. |
| `gh_deployment_drift` | Success; deployed revision identified with no tracked drift. |
| `gh_issue_inspect` | Success; scratch issue dependency status. |
| `gh_issue_list` | Success; six scratch issue entries. |
| `gh_pr_list` | Success; empty pull request list. |
| `gh_preflight` | Success; live REST/GraphQL and Projects read ready; Dot read-only incident hold, routine write allowlist empty, destructive writes locked. |
| `gh_project_access` | Success; scoped access read. |
| `gh_project_field_list` | Success; field-list read. |
| `gh_project_issue_fields` | Success; issue field read. |
| `gh_project_item_list` | Success; project-item list read. |
| `gh_project_item_scope` | Success; exact project-item scope read. |
| `gh_project_list` | Success; project list read. |
| `gh_project_snapshot` | Success; four Todo project items, 13 fields, two views. |
| `gh_project_view` | Success; view read. |
| `gh_project_views_list` | Success; view-list read. |
| `gh_project_workflow_list` | Success; seven workflows. |
| `gh_project_workflow_view` | Success; enabled auto-add subissues workflow metadata. |
| `gh_resource_links` | Success; offline design resource links; no external retrieval claim. |
| `gh_runtime_version` | Success; version 1.9.0, stdio, exact deployed revision 38869f5. |
| `gh_status_update_list` | Success; empty status update list. |
| `gh_tool_inventory` | Success; 61 registered and exposed tool names. |


This is a sanitized scope-limited evidence receipt from the actual deployed Dot connector run, not a claim of current candidate deployment or independent regular ChatGPT, Local Codex, Managed Codex Cloud, Cloudflare Code Mode live, or any write authorization. Private identifiers, auth details, and raw responses are intentionally omitted.
