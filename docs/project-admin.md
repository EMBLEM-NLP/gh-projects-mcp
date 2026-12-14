# Project administration

These tools target GitHub Projects v2. The [Projects schema](https://docs.github.com/en/graphql/reference/projects)
and [organization API](https://docs.github.com/en/graphql/reference/orgs) define the supported operations.
The fixture queries were validated against [Octokit GraphQL schema 16.0.0](https://www.npmjs.com/package/@octokit/graphql-schema/v/16.0.0).

All tools take the project owner login and project number. Use the owning organization for team, access and reusable field operations.
The HTTP caller and configured credential must have sufficient access. A confirmation parameter never grants access.

- `gh_project_link` and `gh_project_unlink` accept exactly one `repo` (owner/name) or `team` (org/slug).
  Unlink now requires `confirm:true`. Linking teams and granting access are separate operations.
- `gh_project_access` returns project visibility, viewer update capability and paginated linked teams. The schema lacks
  a direct collaborator role listing. Review direct grants in project settings before authorizing changes.
- `gh_project_collaborator_set` requires exactly one user login or teamSlug, the requested role (READER, WRITER, ADMIN or NONE)
  and `confirm:true`. It submits a single actor to updateProjectV2Collaborators. NONE removes that direct grant.
  Verify the resulting permissions separately. GitHub returns actor IDs without role evidence, so acknowledgement
  always reports `roleVerified:false`. If the actor is missing from the response, check settings before any retry.
- `gh_project_issue_fields` lists available source IDs and attached project field IDs. The latter are filtered by isIssueField.
- `gh_project_issue_field_set` requires `confirm:true`, an issueFieldId and action attach or detach.
  Detach additionally requires the corresponding projectFieldId. Only the project wrapper is removed. Local custom
  fields and mismatched IDs are refused. The tool re-reads the attachment after each write.

Live verification of direct grants, unrelated grants and detach behavior is still required for
[issue #58 — Project access and reusable fields](https://github.com/EMBLEM-NLP/gh-projects-mcp/issues/58).
