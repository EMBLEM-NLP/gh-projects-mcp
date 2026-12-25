# gh-projects-mcp

**Version 1.9.0**

MCP server for managing [GitHub Projects v2](https://docs.github.com/en/issues/planning-and-tracking-with-projects) —
fields, items, views, sub-issues, and status updates — from any repo, chat, or editor that speaks MCP
(Claude Code, Claude Desktop, VS Code Copilot, etc.).

Project tools take `owner`/`repo`/project `number` as explicit parameters. Nothing is hardcoded to one
project, so the same server works across all your GitHub Projects boards without copying scripts
into every repo.

[Deployment diagnostics](docs/deployment-diagnostics.md) report the running revision, tool inventory and drift against upstream main.

## Why this exists

GitHub Projects has a broad GraphQL/REST API, but client/runtime ergonomics still vary. This server
provides one stable MCP contract over local `gh` CLI auth or direct GitHub API auth and preserves
confirmation gates and ID-resolution rules across Claude, Codex, and remote MCP clients (hosted
Codex, ChatGPT custom apps, etc. — see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).

Project view create/update/delete are now GraphQL-backed. The only view setting that still requires
the existing logged-in Edge/CDP fallback is optional `groupBy`, because GitHub's current GraphQL
view mutation input exposes name/layout/filter/ordered visible fields but not group-by fields.

## Tools

The source [tool contract](contracts/tools.json) declares **61 tools**. Deployed clients may expose a different revision or narrower permissions. Verify the running revision and tool inventory before using a capability.

| Tool | What it does |
|---|---|
| `gh_auth_status` | Check `gh` CLI auth + `project` scope |
| `gh_preflight` | Structured runtime capability report (transport/backend/REST/GraphQL/Projects/issue-PR/browser-ui readiness) — see [docs/CAPABILITIES.md](docs/CAPABILITIES.md) |
| `gh_project_list` | List a user/org's projects |
| `gh_project_snapshot` | Read board metadata, bounded fields and views, and an item page with page-local status counts in one GraphQL operation. |
| `gh_project_view` | Read project details and check `viewsComplete` before relying on the view list |
| `gh_project_create` | Create a new project board |
| `gh_project_edit` | Edit title/description/README/visibility, or close/reopen |
| `gh_project_delete` | Delete a project (confirm-gated) |
| `gh_project_copy` | Copy a project to a new one |
| `gh_project_unlink` | Confirm, unlink one repository or team, and verify the link is gone |
| `gh_project_mark_template` | Mark/unmark an org project as a template |
| `gh_project_link` | Link a repository or team and verify the association. Team links can grant read access. |
| `gh_project_access` | Inspect project visibility, current viewer update rights and links |
| `gh_project_field_list` | List fields with option IDs and source issue-field IDs where available |
| `gh_project_field_create` | Create TEXT/NUMBER/DATE/SINGLE_SELECT/MULTI_SELECT/ITERATION fields |
| `gh_project_field_option_update` | Safely update SINGLE_SELECT/MULTI_SELECT options with ID preservation |
| `gh_project_iteration_configure` | Configure an ITERATION (sprint) field's iterations |
| `gh_project_field_delete` | Delete a custom field (confirm-gated) |
| `gh_project_item_list` | Read active, archived or all items and continue one item’s [field-value pages](docs/project-operations.md#item-and-view-reads) |
| `gh_project_item_add` | Add an issue/PR to a board |
| `gh_project_item_create` | Create a draft-issue item directly on a board |
| `gh_project_draft_edit` | Edit a draft item's title/body |
| `gh_project_draft_convert` | Convert a draft item into a real repo issue |
| `gh_project_item_edit` | Set/clear a field value on an item |
| `gh_project_item_archive` | Archive/unarchive an item |
| `gh_project_item_delete` | Remove an item from the board (confirm-gated) |
| `gh_project_item_move` | Reorder an item's board position |
| `gh_project_views_list` | Enumerate views across pages with IDs, filters, layout and configuration bounds |
| `gh_project_view_create` | Declaratively create/reconcile views (GraphQL; optional groupBy UI fallback) |
| `gh_project_view_edit` | Edit one view (GraphQL; optional groupBy UI fallback) |
| `gh_project_view_delete` | Delete a view via GraphQL (confirm-gated) |
| `gh_project_workflow_autoadd_configure` | Configure UI-only Auto-add workflow; omitted filter explicitly clears the saved filter and repo+filter are re-verified |
| `gh_issue_create` | Create an issue |
| `gh_issue_list` | List issues (includes GraphQL node `id`) |
| `gh_issue_inspect` | Read metadata, closure reason, hierarchy and both native blocker directions; check explicit partial/unavailable status |
| `gh_issue_edit` | Edit title, body, labels, assignees, milestone, issue type or state. Closing requires confirmation. |
| `gh_issue_close` | Close an issue with completed/not-planned reason (confirm-gated) |
| `gh_pr_create` | Open a pull request |
| `gh_pr_list` | List pull requests (number, state, head/base, mergeability) |
| `gh_pr_merge` | Merge a pull request (confirm-gated) |
| `gh_label_ensure` | Idempotent label creation |
| `gh_subissue_link` | Link a sub-issue to a parent/epic |
| `gh_subissue_unlink` | Remove a sub-issue link |
| `gh_subissue_reprioritize` | Reorder a sub-issue within its parent |
| `gh_status_update_list` | List a project's status updates |
| `gh_status_update_edit` | Edit a status update |
| `gh_status_update_delete` | Delete a status update (confirm-gated) |
| `gh_status_update_create` | Post a project status update |
| `gh_deployment_drift` | Compare the running revision with EMBLEM-NLP/gh-projects-mcp main via a read-only GitHub request. Different does not imply behind. |
| `gh_project_collaborator_set` | Request a direct role for one organization project actor. Confirm the exact actor and role. NONE removes the direct grant. Read access settings to verify. |
| `gh_project_export` | Read all pages of project field definitions, views, status updates and items with status, parent and progress. JSON or CSV. Fails on pagination gaps. Excludes private content unavailable to the viewer. |
| `gh_project_issue_field_set` | Attach or detach one reusable issue field and verify its project wrapper. Detach requires the source and wrapper IDs. |
| `gh_project_issue_fields` | List organization issue fields and project attachments with distinct IDs. |
| `gh_project_item_scope` | Read-only. Verify the board owner and both item and field memberships before editing. |
| `gh_project_view_create_ordered` | Create one new sorted or grouped Project view via REST and verify via GraphQL. Requires field node IDs from this project. Cannot change an existing view or toggle hierarchy. |
| `gh_project_workflow_delete` | Delete the exact project workflow after checking its project, number and node ID. Requires confirm:true. |
| `gh_project_workflow_list` | Read one page of GitHub Projects workflows (up to 100). Follow nextCursor while hasNextPage. |
| `gh_project_workflow_view` | Read a GitHub Projects workflow by its project ID and workflow number. |
| `gh_resource_links` | Offline. Supply verified resources for canonical Markdown links, or markdown and optional repository (owner/name) to check references. Does not check destination availability. |
| `gh_runtime_version` | Report startup revision, server version, transport and optional build and deployment timestamps. Null means unavailable. |
| `gh_tool_inventory` | List registered, exposed and disabled server tools. Optionally supply a client surface and complete observed names plus known policy restrictions. Missing names do not imply policy denial. |

## Requirements

- Node.js 18+
- GitHub authentication through either direct API mode (`GH_PROJECTS_TOKEN` / `GITHUB_TOKEN`) or the local [`gh` CLI](https://cli.github.com/) backend with project scope
- Microsoft Edge signed into github.com only when using an explicitly browser-backed capability such as view `groupBy`, `gh_project_workflow_autoadd_configure`, or UI-only Insights tooling — this is a Windows-desktop-only requirement; every other tool works the same in a container/hosted runtime with no browser at all. See [docs/CAPABILITIES.md](docs/CAPABILITIES.md) for the full runtime capability model, the `gh_preflight` tool, and the expected capability matrix per client.

## Install

```bash
npm install
```

## Run

```bash
node server.mjs
```

Or register it as an MCP server, e.g. in Claude Code:

```bash
claude mcp add --scope user gh-projects -- node /path/to/gh-projects-mcp/server.mjs
```

### Remote HTTP transport

For hosted Codex, ChatGPT custom apps, and other remote MCP clients that cannot launch a local
subprocess, run the same server over the MCP SDK's Streamable HTTP transport instead:

```bash
node server-http.mjs
# gh-projects-mcp HTTP transport listening on http://127.0.0.1:3000/mcp (health check: http://127.0.0.1:3000/healthz)
```

It reuses the exact same tool registrations as `server.mjs` and requires a per-request
`Authorization: Bearer <token>` by default. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the
deployment model (container, reverse proxy, supported clients) and
[docs/BACKENDS.md](docs/BACKENDS.md) for the per-request identity design.

## Bundled Skill + subagent

This repo also ships the judgment layer that sits on top of the MCP tools:

- `skills/gh-project-manage/SKILL.md` — canonical Claude/Codex front-door skill; the `.claude/skills/...` path is a compatibility shim.
- `.claude/agents/gh-project-manager.md` — execution subagent for delegated work (health audits,
  bulk triage, sub-issue restructuring), with a generic 7-point health-audit template and citation
  contract.

**As a Claude Code plugin** (`.claude-plugin/plugin.json`): install this repo as a plugin and you
get the MCP server + skill wired up together automatically.

**Manually, for global availability across all your projects**: copy the skill/agent files into
your user-scope Claude Code config so they apply everywhere, not just when working inside this repo:

```bash
cp -r .claude/skills/gh-project-manage ~/.claude/skills/
cp .claude/agents/gh-project-manager.md ~/.claude/agents/
```

## Not yet covered

Two broad GitHub Projects areas still need additional tooling: **Insights chart authoring** remains UI-driven, and project **workflow authoring beyond the covered Auto-add workflow** (for example auto-archive and other workflow types) remains UI-only apart from `deleteProjectV2Workflow`. `gh_project_workflow_autoadd_configure` covers Auto-add through the browser and verifies both repository and filter after save. View CRUD itself is API-backed; optional view `groupBy` still uses the isolated browser fallback. Iteration/sprint config and date-setting are API-backed and covered.

Both remaining browser-only tools fail closed with a `capability_unavailable` error — and never import Playwright — on any runtime where the Edge/CDP fallback cannot possibly work (see [docs/CAPABILITIES.md](docs/CAPABILITIES.md)). The remote HTTP transport (`server-http.mjs`, #60) is implemented and documented in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md); this repository does not itself provision or operate a publicly reachable deployment.

Native dependency **writes** are not exposed. Sub-issue links are a separate
relationship. Direct collaborator-role readback remains unverified.

### Cloudflare Code Mode pilot

[Issue #81: Cloudflare Code Mode: verify one-tunnel Projects parity](https://github.com/EMBLEM-NLP/gh-projects-mcp/issues/81)
tracks a private Mac-hosted synthetic pilot. It is not a Cloudflare-hosted
deployment, live GitHub access, or a replacement for the direct connector.

| Current tier | Count | Verified on the new adapter |
| --- | ---: | --- |
| Read-only | 21 | Every local fixture payload matched. Through the private test tunnel, Dot passed 21/21 and regular ChatGPT passed 6/21 at the December 21 checkpoint. Local Codex and managed Codex Cloud acceptance remain open. |
| Approval-gated writes | 7 | Routes refused unapproved calls. Each passed a separate local fake-write rehearsal with simulated host authorization, independent readback, and replay rejection. This is not native client write approval. |
| Currently locked | 33 | Each resolves to a typed denial, not a successful execution. Backend support, authorization, and independent receipts are tracked per operation. |

The local Worker exposed one outer Code Mode tool and resolved all 61 inner
operations without live mutations. A discovery or denial result does not
establish execution parity. The target is one Mac-hosted Code Mode connector
and one private tunnel after same-build client, authorization, and rollback
verification. The direct connector remains in place during testing.

## License

Copyright (c) 2026 EMBLEM-NLP. All rights reserved for newly covered EMBLEM-owned material. See [LICENSE](LICENSE). Earlier license grants and third-party terms are unaffected.

### Project snapshot

Use `gh_project_snapshot` for a quick read-only board summary. Pass the owner
and project number; optionally pass a GitHub Projects item filter and an item
page size of 1–50 (default 20). Keep the same owner, board, filter, and status
field when using the returned cursor. Field and view metadata are limited to
25 and 15 entries respectively and indicate truncation; use the existing
dedicated tools when more detail is needed. Status counts cover only returned
items, not the full board unless `completeForQuery` is true. Items with no
readable single-select value are counted separately. The snapshot does not
return issue bodies or make GitHub mutations.

## Project administration and API coverage

- [Ownership checks, API routing and hosted acceptance](docs/api-first.md)
- [Project access, teams and reusable organization fields](docs/project-admin.md)
- [Paginated JSON and CSV export](docs/project-export.md)
- [Workflows and status updates](docs/project-operations.md)
- [Sorted and grouped views](docs/ordered-views.md)

Use `gh_project_list` with state open, closed or all and an optional limit. Explicit
controls filter the available pages before limiting and report truncation. The
hosted read-only list route is limited to the records its upstream returns.
`gh_project_field_list` follows cursors and includes isIssueField. Status update
creation accepts startDate and targetDate in YYYY-MM-DD form. Project unlink
now requires explicit confirmation.
### Link existing issues as native sub-issues

Native issue relationships are independent of Projects boards and Markdown checklists. Use `gh_issue_list` to get both issue node IDs, then call `gh_subissue_link` with `parentNodeId` and `childNodeId`. The default call is a read-only preview. After approval for the displayed pair, repeat with `apply: true`. The tool accepts only two issues in the same repository. It reports already-linked and conflicting parents without writing, and never sends a replace-parent mutation. A confirmed write reports the new relationship; if GitHub does not confirm it, preview again before retrying.

The shared tool is exposed by stdio and HTTP. A scoped relay may still deny it: deploy against the matching tool contract, configure repository scope, and preserve approval around apply. Verify each client independently with the same pair in a dedicated test repository before enabling production use. For a cloud-only check, use that environment's own GitHub credential and backend rather than a desktop tunnel.

### Conditional approval contract

The [tool manifest](contracts/tools.json) keeps schema version 1 and adds
`conditionalApproval` on `gh_subissue_link`. Its conservative
`confirmationRequired: true` tells legacy consumers to gate the entire tool.
Clients that cannot interpret the condition should require approval for every
call or deny the tool. Do not inject `confirm` into this tool's arguments.

Validate inputs against the matching deployed schema first. Read the boolean
named by `parameter`, using `default` only when absent. Reject malformed values.
When it matches `equals`, obtain explicit approval for this operation and the
ordered IDs in `bind`. Changing either ID requires new approval. Otherwise
`otherwise: "readOnly"` describes the preview. Thus missing or false `apply`
previews, and true requests a write. An existing parent is never replaced.
Other destructive tools still require literal `confirm: true`.

The condition is generated from the reviewed tool policy and validated against
the schema on both backends and client packages. It lives in the manifest,
outside the standard MCP tool listing. Hosts must still enforce authorization,
repository scope and approval independently. A false confirmation flag alone
does not establish read-only behavior. Never apply preview semantics to an older
server without the matching optional boolean input and verified implementation.
## Resource links and generated reports

The [agent policy](AGENTS.md) applies to human-facing responses. Use the shared
offline formatter for verified resource identities. Existing tool payloads stay unchanged.

```sh
echo '{"kind":"issue","owner":"EMBLEM-NLP","repo":"gh-projects-mcp","number":95,"title":"Resource Hyperlinking & Referential Integrity"}' | node scripts/resource-links.mjs format -
npm run links:check -- reports/resource-hyperlinking.md --repo EMBLEM-NLP/gh-projects-mcp
```

- **CLI** — The installed command is `gh-resource-links`. Format one JSON object or an array. Check Markdown files or stdin (`-`). Exit codes are 0 for success, 1 for link findings and 2 for invalid input or execution errors.
- **JavaScript** — Import `resolveResource` from [resource-links.mjs](lib/resource-links.mjs) for URL, label and Markdown. Import `checkResourceLinks` from [check-resource-links.mjs](lib/check-resource-links.mjs) for diagnostics.
- **MCP** — Call `gh_resource_links` with `resources` (1–100 records), or `markdown` and optional `repository` in owner/name form. Invalid references set isError. The tool performs no network calls.
- **Fields** — Supply kind, owner and repo for a repository. Add number for issue, pr or run. Branch and commit require ref. Files require ref and path. Project and view use owner, ownerType (org or user) and number. Views also require projectNumber. External links require an HTTPS url. Include a verified title for descriptive output.

### Enforcement

Save generated reports under `reports/` or `docs/reports/`. CI checks tracked Markdown
in both trees. To enable the staged check in a clone with no existing hook setup,
run `git config --local core.hooksPath .githooks`. If hooks already exist, call
`sh .githooks/pre-commit` from the existing pre-commit hook instead. For another
repository, set its owner/name in the hook and CI commands.

The check parses CommonMark, skips code, flags bare numbered references and URLs,
and checks linked identities against destinations. Use absolute HTTPS links in
reports. Review ordinary names, titles, permissions and destination availability
separately. This hook cannot intercept arbitrary chat messages. Each client must
load the policy or explicitly call the checker. See the [workstream report](reports/resource-hyperlinking.md).

## Commercial pilot and programmatic client

See the [commercialization plan](docs/COMMERCIALIZATION.md) for proposed hosted
pricing, revenue scenarios, distribution and production acceptance gates. The
Previously licensed revisions remain subject to their original terms and are not gated by an EMBLEM subscription.
Use `npm run commercial:preview` for the offline pricing preview and
`node scripts/projects.mjs --help` for the SDK-backed CLI. These do not create
subscriptions, bill customers or change authorization. The new client checks
the full live contract before execution and requires exact-call approval for
non-read actions, independently of the existing server's confirmation gates.


The SDK’s Streamable HTTP client uses bounded retries and coalescing for
allowlisted reads on the same authenticated connection. It does not replay
writes, ambiguous write acknowledgements, or session setup, and does not
change a hosted connector’s gateway or tunnel behavior.
