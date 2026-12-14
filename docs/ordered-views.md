# Sorting and grouping project views

Use `gh_project_view_create_ordered` for **new** sorted or grouped views on
GitHub.com. Retrieve the GraphQL node IDs with `gh_project_field_list` and replace
the example IDs with fields on the target project.

```json
{
  "owner": "example-org",
  "number": 1,
  "name": "By priority and area",
  "layout": "table",
  "sortBy": [{"fieldId":"FIELD_PRIORITY","direction":"asc"}],
  "groupByFieldId": "FIELD_AREA"
}
```

The tool resolves owner type, project number, unique view name and numeric IDs
before submitting one [REST create request](https://docs.github.com/en/rest/projects/views).
It supports ordered sort criteria, one horizontal group and one board column
field (`verticalGroupByFieldId`). Organization projects require Projects write
permission. GitHub documents separate user project credential restrictions.
Projects with more than 100 fields or views fail the completeness check before
submission. A simultaneous creation by another writer can still race this check.

The tool reads the new view back through [GraphQL](https://docs.github.com/en/graphql/reference/projects)
and checks identity and requested settings. After an uncertain result, inspect
the project before retrying. No automatic replacement, deletion or browser
fallback is performed. Existing view reads now include `sortByFields`,
`sortComplete` and `showHierarchy`. Null means unknown.

The public [view configuration input](https://docs.github.com/en/graphql/reference/projects#projectv2viewconfigurationinput)
only accepts visible field IDs. Existing sort edits and explicit hierarchy
settings return a diagnostic before other edits run. To change either setting
in GitHub, open the specific view, use Sort by or Show hierarchy and save the
view. Verify the sort with `gh_project_views_list`. Verify hierarchy in that
view after reopening it. Parent issue links are independent of this display
setting. Existing `groupBy` by name still uses the optional browser path.
