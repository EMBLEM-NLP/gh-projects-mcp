# Export a GitHub project for comparison

Use `gh_project_export` to enumerate field definitions, views, status updates
and project items with independent GraphQL cursors. This operation requires
read access and never writes to GitHub.

```json
{"owner":"example","number":7,"archive":"all","format":"json","pageSize":50,"statusField":"Status"}
```

- `archive` defaults to `active`. Select `archived` to isolate archived rows or
  `all` to request both states. The default page size is 50 and the maximum is 100.
- JSON includes the viewer-visible count, ordered nodes and completion per
  connection. CSV uses section, zero-based position and quoted JSON columns.
  The same board produces the same order regardless of page size. No local
  timestamp or cursor is included.
- Field records expose the GraphQL type, data type and `isIssueField` flag.
  A reusable organization field is distinct from a local field even when their
  names match. Built-in types such as TITLE, ASSIGNEES and PARENT_ISSUE are
  identified by their data type. Avoid inferring provenance from display names.
- The projection includes item and content IDs, selected status, issue parent and
  sub-issue counts, view layout and filters, and status update dates and text.
  It omits other per-item field values, comments, user lists and view configuration.
  It is intended for change detection, not full restore.
- Check `scope.unavailableContent` and `scope.statusAvailable`. Missing content
  can reflect permissions. A null status may be absent or unavailable.
  The operation rejects inconsistent counts, duplicates, cursor stalls, observed
  project timestamp changes or GraphQL errors. Multiple requests are not an
  atomic transaction. Re-run after concurrent edits or rate limits.
- Use `gh_project_snapshot` for bounded reads with an item cursor and explicit
  field and view truncation flags when the full export exceeds client limits.

See [GitHub GraphQL Projects reference](https://docs.github.com/en/graphql/reference/projects)
and [project read fidelity and export](https://github.com/EMBLEM-NLP/gh-projects-mcp/issues/59).
