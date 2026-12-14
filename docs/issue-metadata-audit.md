# Offline issue metadata audit

Save the decoded JSON text returned by gh_issue_inspect (one object or an array)
and gh_project_snapshot or gh_project_item_list (one page or an array of items).
Run from the repository root with Node.js.

```sh
node scripts/audit-issue-metadata.mjs issues.json project.json
```

The script reads local files and prints a JSON array to stdout. It makes no network
calls or writes. Exit code 1 indicates invalid input or a read error. A successful
audit can contain discrepancies. Match by issue node ID or exact issue URL.
A zero match means the supplied items did not identify this issue. A filtered or
partial page cannot establish board absence. Duplicate matches remain ambiguous.

- Present values come from the supplied records. Explicit empty arrays and null
  issue values are absent. Unavailable fields and ambiguous snapshot status are
  unknown. Assignees, milestone and parent are optional. No ownership is inferred.
- Project status, Priority, Area and Work type follow the Project #1 conventions.
  Use the item list for custom values. A snapshot exposes only the selected status.
  A flattened Priority is reported as the displayed board value. Its origin cannot
  be proven from the name alone. Organization Priority stays unknown unless an
  independent organizationPriority value accompanies the issue. See #58.
- Done is compared with REST state and stateReason. Other closure reasons, including
  not_planned, merit review rather than an automatic change. A stale project state
  can also explain a discrepancy. Review before changing records.

## Verified edits

Use `gh_issue_inspect` before writing. It returns up to 100 items per relationship
connection. Check each pageInfo.hasNextPage and treat a truncated list as incomplete.
Use `gh_issue_edit` with owner, repo and number plus only the intended changes.

- `assignees` adds logins. `removeAssignees` removes specific logins. The tool checks
  requested additions before removing anyone.
- `milestoneNumber` takes a positive repository milestone number. `issueType` takes
  an organization issue type name. Explicit JSON null clears either field.
- Multiple operations run sequentially. A failure can leave earlier edits in place.
  Re-inspect the issue before retrying. Closure still requires confirm=true.

No project field, custom organization field or assignment is inferred from labels.
