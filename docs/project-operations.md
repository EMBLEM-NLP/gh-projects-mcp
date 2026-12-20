# Project reads, workflows and updates

## Workflows and status updates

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

## Item and view reads

For a complete inventory, start with a page of `gh_project_item_list`. The
[GitHub Projects item connection](https://docs.github.com/en/graphql/reference/projects#object-projectv2)
supports filters and archive selection. [GitHub cursor pagination](https://docs.github.com/en/graphql/guides/using-pagination-in-the-graphql-api)
allows up to 100 items per request.

```json
{"owner":"Example","number":1,"archive":"all","pageSize":50}
```

- Supply any of `pageSize`, `cursor` or `archive` to get a JSON object in the first
  MCP text block. Both backends read the same GraphQL fields. The default page
  size is 100. Choose `active` (default), `archived` or `all`. Omit `limit` in this mode.
- The response includes `items`, `totalCount`, `returnedCount`, `complete`,
  `hasNextPage`, `nextCursor`, `archive`, `projectId` and `projectUpdatedAt`.
  Follow `nextCursor` as `cursor` while `hasNextPage` is true. Keep the owner,
  number, query and archive selection fixed. The last page of a multi-page
  result has `hasNextPage:false` and `complete:false`. Only a response containing
  every matching row from the start has `complete:true`.
- Across calls, check the project ID, update timestamp and total stay fixed.
  Restart if they change, a cursor or item ID repeats, or the final unique ID
  count differs from `totalCount`. Separate requests do not share an atomic snapshot.
- Each row has a separate `fieldValuesPage` for up to 100 values. Its cursor
  belongs to the item's field values and cannot continue the item list.
  Use the row's item node ID and `fieldValuesPage.continuation` in a separate
  call to `gh_project_item_list` to continue its field values:

  ```json
  {"owner":"Example","number":1,"itemId":"PROJECT_ITEM_NODE_ID","fieldValuesContinuation":"TOKEN_FROM_FIELD_VALUES_PAGE"}
  ```

  Omit the continuation for a fresh first field page. Set
  `fieldValuesPageSize` from 1 to 100 independently of the item list page size.
  This mode accepts active or archived items but requires actual Project
  membership. It refuses invalid, stale, and cross-item continuations, and
  cannot be combined with item list controls. It returns only the field values,
  their page metadata, and the Project/item identities and update timestamps.
  Keep the same item ID, follow each `continuation`, and compare
  `seenCount` with `totalCount` on exhaustion. A suffix does not have
  `complete:true`. Unavailable or inconsistent data is an error rather
  than an empty page. Completeness describes connection rows only; some field
  types return only a type name. Inaccessible issue or pull request content
  can be null. These reads are not an atomic snapshot.
- The legacy call with only owner, number and optional `limit` and `query` keeps
  the original array in the first text block. Its default maximum is 200 active
  items. `structuredContent` includes the rows and counts. An incomplete list adds
  a second text warning. A missing count stays null. The native CLI can return
  flattened fields and no cursor. Restart in page mode for consistent row shapes.

`gh_project_views_list` follows view pages and verifies the total and unique IDs.
A missing project, broken page or permission error fails the read. An empty array
means the query returned a verified zero. `gh_project_view` keeps the primary
project response if it cannot confirm view membership. It returns known preview
rows or null, `viewsComplete:false` and a diagnostic. Retry the dedicated view
list before acting on apparent absence.

`viewsComplete` only covers membership. Check `visibleFieldsComplete`, `sortComplete`,
`groupByFieldsComplete` and `verticalGroupByFieldsComplete` separately. Visible
fields and sort criteria are capped at 100 per view, grouping fields at 10 per
axis. Unavailable settings cannot establish an empty configuration.
