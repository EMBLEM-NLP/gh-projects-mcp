# Project administration

The tools use the public [GitHub Projects GraphQL API](https://docs.github.com/en/graphql/reference/projects) and [organization API](https://docs.github.com/en/graphql/reference/orgs). Both the CLI and direct API backends use the same GraphQL operations. Requests use the current GitHub identity.

## Project access and linking

- `gh_project_access` returns visibility, the current viewer's update capability, and the linked repositories and teams visible to that credential. Team linking applies to organization projects. A failed collection read returns an error. GitHub's documented API leaves direct collaborator roles and the organization's base role unavailable. Review them in [Manage access](https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-your-project/managing-access-to-your-projects).
- `gh_project_link` and `gh_project_unlink` take exactly one `repo` (owner/name) or `team` (org/slug). Unlink requires `confirm:true`. Both read the current links and check the target and other link IDs after a change. `verified:true` applies to the association. [Adding a project to a team](https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-your-project/adding-your-project-to-a-team) grants team read access and retains higher existing permissions. Check team access before approving a link or unlink.
- `gh_project_collaborator_set` takes exactly one user login or team slug, the requested role and `confirm:true`. `NONE` removes the direct grant. This action sends one actor with a request ID. GitHub's [mutation response](https://docs.github.com/en/graphql/reference/projects#mutation-updateprojectv2collaborators) acknowledges the request and may return the actor. The tool reports `roleVerified:false` because the response contains actor IDs without role evidence. Read project settings to verify the direct role, inherited access, and unrelated grants. Inspect the project before retrying an ambiguous mutation.

## Reusable organization issue fields

- `gh_project_issue_fields` lists source issue-field IDs and existing project wrapper IDs. The regular `gh_project_field_list` exposes the source through `issueField.id` where GitHub returns it.
- `gh_project_issue_field_set` takes `confirm:true`, an `issueFieldId` and `attach` or `detach`. Detach also requires the matching `projectFieldId`. A local custom field is ineligible.
- After a change the tool reads the source and project fields again, checks that the intended wrapper was added or removed, and compares the other project field IDs and source mappings. This checks metadata. [GitHub documents that removing a project wrapper preserves the organization field and issue values](https://docs.github.com/en/issues/planning-and-tracking-with-projects/understanding-fields/about-issue-fields#removing-an-issue-field-from-a-project).

The tests use the [Octokit GraphQL schema 16.0.0](https://www.npmjs.com/package/@octokit/graphql-schema/v/16.0.0) and simulated GitHub responses. Track live grant and field verification in [issue #58 — Add Project access, team-linking, and reusable organization Issue Fields](https://github.com/EMBLEM-NLP/gh-projects-mcp/issues/58).
