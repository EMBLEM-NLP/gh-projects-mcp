# Agent instructions

## Mandatory resource hyperlinks

Use `gh_resource_links` when available to format verified resources and validate report Markdown.

In reports, audits, recommendations, progress updates, handoffs and final answers,
agents and subagents must use descriptive Markdown links for every reference to
repositories, issues, sub-issues, pull requests, projects, project views, branches,
commits, GitHub Actions runs, source files, documentation, external specifications
and dependencies. Put each link where the reader needs it, including in tables.

- Use the most specific canonical URL from verified metadata. Include the number
  and title for issues and pull requests. Name the view and link directly to it.
- For cross-repository links, include the target owner/repository in the label.
  Check the target repository, resource kind and number against the URL. Confirm
  project ownership and view numbers independently of the repository.
- Never guess a URL or identifier. If lookup fails, write **Unresolved reference**
  with the resource description and missing evidence. Keep the gap visible.
- Preserve machine-readable data, code and GitHub closing keywords. Link the
  resource in accompanying prose. Never include credentials in links.

Example templates (replace all placeholders with verified values):

```markdown
Review [owner/repo#N — Issue title](https://github.com/owner/repo/issues/N).
Open [View name](https://github.com/orgs/owner/projects/P/views/V).
```

Before publishing a generated Markdown report, run
`npm run links:check -- report.md --repo owner/name` from the tooling checkout,
using the actual file and repository. Correct diagnostics and review links manually
for intent and accessibility. In chat without a shell, apply the same review by hand.

## API-first execution

Prefer MCP, the shared SDK, authenticated CLI and documented GitHub API operations
in that order. Keep authorization and approval requirements across all surfaces.
Never switch identities or use the UI to bypass a denial. Resolve project, item
and field identities before writing. If a response is ambiguous, read back state
before deciding whether a retry is appropriate.

For native sub-issue links, check the actual deployed input schema first.
Preview only if the server supports the guarded apply parameter. Legacy servers
may mutate immediately. Require approval for the exact parent and child before
applying. If an authorized browser fallback is necessary, record the operation,
capability gap, reason, tracking URL or proposed fix, and verification outcome.
See [API-first administration](docs/api-first.md).
