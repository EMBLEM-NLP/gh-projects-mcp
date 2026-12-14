# Project workflows and updates

These tools use GitHub GraphQL on both backends. All four operations were validated
offline against [Octokit’s GitHub schema 16.0.0](https://www.npmjs.com/package/@octokit/graphql-schema/v/16.0.0).
Older hosts or credentials without access may return an error. Surface the error
and leave workflow state unchanged. A failed read never indicates an empty list.

- `gh_project_workflow_list` takes `projectId` and optionally `pageSize` (1–100,
  default 100) and `cursor`. Keep the project fixed and pass the returned
  `nextCursor` until `hasNextPage` is false. Each page includes nodes and totalCount.
- `gh_project_workflow_view` takes `projectId` and `workflowNumber`. The API returns
  identity, name, enabled state, project and timestamps. It does not expose the full
  trigger or action configuration in this schema.
- `gh_project_workflow_delete` additionally requires a matching `workflowId` and
  explicit `confirm:true`. Obtain permission for the exact workflow first.
  The implementation verifies identity before mutation, checks the returned IDs
  and re-reads by number. If verification fails, inspect the current workflow list
  before any retry. No live deletion was performed in the offline validation.
- `gh_status_update_list` returns the full array by default using cursor pagination.
  Supplying `pageSize` or `cursor` selects the same page format as workflow listing.
  Use this mode to limit response size for large projects.
