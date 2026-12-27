# Tool contract v2 migration

This draft changes the input contract version only. Server version 1.9.0, 61 names,
descriptions, capabilities, confirmation and destructive flags stay fixed. No release
or live approval follows from these checks.

| Asset | SHA-256 of LF bytes |
| --- | --- |
| Frozen `contracts/tools.v1.json` from `57aee4dc` | `421259e206897a378e302e2ffb410b0d51bef8cb95ae6e66d437fbc72f0fffab` |
| `contracts/tools.json` and `pilot/cloudflare-code-mode-61/src/tools.json` | `fc80addf095b7bbaeb64d7e8eecdd01dd53e0f87520ecd57ace8fdebc5c77ca3` |

The test specification derives v2 from the pinned v1 bytes independently of the SDK.
Full equality with that projection rejects unrelated changes, including shifts in
required arrays, defaults, nullable branches, finite limits or annotations in the contract.
The normal contract verifier separately compares SDK discovery with this asset.
The three empty objects now explicitly reject extras. Twenty-two integer inputs gain
a maximum of 9007199254740991. Existing tighter bounds remain. Five local reference
sites expand to six occurrences because the roadmap mapping is reused. All other
constraints stay fixed. The native ISO date check on both status creation dates
keeps the original draft-07 date format without adding a library-specific pattern.

Run `node --test test/contract-v2.test.mjs`, `npm run contract:verify` and
`npm run package:verify` with the reviewed dependencies. Use the shipped policy
and transport fixtures for denials and the separate worker tests for synthetic
behavior. The 21 protected reads and 40 exclusions remain unchanged. Missing or
different contract bytes lock all operations. The earlier deployment and runtime
acceptance do not cover this candidate.

## All-tool comparison

23 tools change and 38 remain identical. Each path starts at the tool's input object.

| Tool | Input change |
| --- | --- |
| `gh_auth_status` | `closed empty object` |
| `gh_deployment_drift` | `closed empty object` |
| `gh_issue_close` | `$.number safe maximum` |
| `gh_issue_create` | Unchanged |
| `gh_issue_edit` | `$.milestoneNumber.anyOf[0] safe maximum`<br>`$.number safe maximum` |
| `gh_issue_inspect` | `$.number safe maximum` |
| `gh_issue_list` | Unchanged |
| `gh_label_ensure` | Unchanged |
| `gh_pr_create` | Unchanged |
| `gh_pr_list` | Unchanged |
| `gh_pr_merge` | Unchanged |
| `gh_preflight` | Unchanged |
| `gh_project_access` | `$.number safe maximum` |
| `gh_project_collaborator_set` | `$.number safe maximum`<br>`$.teamSlug inline #/properties/owner`<br>`$.user inline #/properties/owner` |
| `gh_project_copy` | Unchanged |
| `gh_project_create` | Unchanged |
| `gh_project_delete` | Unchanged |
| `gh_project_draft_convert` | Unchanged |
| `gh_project_draft_edit` | Unchanged |
| `gh_project_edit` | Unchanged |
| `gh_project_export` | Unchanged |
| `gh_project_field_create` | `$.iterationConfiguration.duration safe maximum`<br>`$.iterationConfiguration.iterations[].duration safe maximum` |
| `gh_project_field_delete` | Unchanged |
| `gh_project_field_list` | Unchanged |
| `gh_project_field_option_update` | Unchanged |
| `gh_project_issue_field_set` | `$.number safe maximum` |
| `gh_project_issue_fields` | `$.number safe maximum` |
| `gh_project_item_add` | Unchanged |
| `gh_project_item_archive` | Unchanged |
| `gh_project_item_create` | Unchanged |
| `gh_project_item_delete` | Unchanged |
| `gh_project_item_edit` | `$.number safe maximum` |
| `gh_project_item_list` | `$.limit safe maximum` |
| `gh_project_item_move` | Unchanged |
| `gh_project_item_scope` | `$.number safe maximum` |
| `gh_project_iteration_configure` | `$.duration safe maximum`<br>`$.iterations[].duration safe maximum` |
| `gh_project_link` | `$.number safe maximum` |
| `gh_project_list` | `$.limit safe maximum` |
| `gh_project_mark_template` | Unchanged |
| `gh_project_snapshot` | Unchanged |
| `gh_project_unlink` | `$.number safe maximum` |
| `gh_project_view` | Unchanged |
| `gh_project_view_create` | Unchanged |
| `gh_project_view_create_ordered` | `$.number safe maximum` |
| `gh_project_view_delete` | Unchanged |
| `gh_project_view_edit` | `$.roadmapDateFields.expected.targetFieldId inline #/properties/roadmapDateFields/properties/expected/properties/startFieldId`<br>`$.roadmapDateFields.requested inline #/properties/roadmapDateFields/properties/expected`<br>`$.roadmapDateFields.requested.targetFieldId inline #/properties/roadmapDateFields/properties/expected/properties/startFieldId` |
| `gh_project_views_list` | Unchanged |
| `gh_project_workflow_autoadd_configure` | `$.number safe maximum` |
| `gh_project_workflow_delete` | `$.workflowId inline #/properties/projectId` |
| `gh_project_workflow_list` | Unchanged |
| `gh_project_workflow_view` | Unchanged |
| `gh_resource_links` | `$.resources[].number safe maximum`<br>`$.resources[].projectNumber safe maximum` |
| `gh_runtime_version` | `closed empty object` |
| `gh_status_update_create` | Unchanged |
| `gh_status_update_delete` | Unchanged |
| `gh_status_update_edit` | Unchanged |
| `gh_status_update_list` | Unchanged |
| `gh_subissue_link` | Unchanged |
| `gh_subissue_reprioritize` | Unchanged |
| `gh_subissue_unlink` | Unchanged |
| `gh_tool_inventory` | Unchanged |
