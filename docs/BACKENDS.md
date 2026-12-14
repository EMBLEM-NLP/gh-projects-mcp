# GitHub backend modes

`gh-projects-mcp` is migrating from a mandatory local `gh` CLI dependency to a backend-neutral architecture.

## Selection

Set `GH_PROJECTS_BACKEND` to one of:

- `auto` (default): use the direct API backend when `GH_PROJECTS_TOKEN` or `GITHUB_TOKEN` is present; otherwise use the local `gh` CLI backend.
- `gh-cli`: always use the existing authenticated `gh` CLI path.
- `api`: use GitHub REST/GraphQL directly and require `GH_PROJECTS_TOKEN` or `GITHUB_TOKEN`.

Optional endpoint overrides:

- `GH_PROJECTS_API_URL`
- `GH_PROJECTS_GRAPHQL_URL`

Backend selection is one input to the broader runtime capability model — call `gh_preflight` to see
how it, plus the OS platform and any configured token, map to REST/GraphQL/Projects/issue-PR/
browser-ui readiness. See [docs/CAPABILITIES.md](CAPABILITIES.md) (#64).

The direct API backend sends credentials only in the Authorization header and never includes them in command-line arguments.

## Current migration slice

The API backend currently provides direct support for:

### Shared GraphQL / auth

- GraphQL calls made through the shared `gql()` helper.
- `gh auth status` compatibility.
- owner type lookup (`gh api users/<owner> --jq .type`).

### Projects

- `gh project list`.
- `gh project view`.
- `gh project delete`, including a post-mutation absence check.

### Issues and labels

- `gh issue create`, including body-file loading, repeated labels, and milestone-title resolution.
- `gh issue list`, including pagination, PR filtering, and GraphQL node IDs required by sub-issue tools.
- `gh label list`.
- `gh label create`.

### Pull requests

- `gh pr create`.
- `gh pr list` with the same normalized fields used by the MCP (`number`, `title`, `url`, `state`, head/base refs, mergeability, draft flag).
- `gh pr merge` using GitHub's merge API. Same-repository branch cleanup is attempted after a successful merge; cleanup failure is reported separately so callers do not retry an already-completed merge.

Other high-level `gh` commands fail closed with `capability_unavailable` while they are migrated. This is deliberate: the server must never silently fall back to a different authenticated identity.

The `gh-cli` backend remains the complete compatibility path during the migration.

### Project fields, items, and views

`lib/project-api-compat.mjs` covers `gh project field-list/-create/-delete`, `item-list/-add/-create/-edit/-archive/-delete`, and (as of the GraphQL view migration) view create/edit/delete — all via direct GraphQL through the same `GitHubApiBackend`, not the `gh` CLI. This section of `docs/CHANGELOG`-adjacent history was previously undocumented here even though the code has covered it for several releases; noting it now rather than leaving the gap.

**One operation, `item-add`, additionally has a real REST path** (`GitHubApiBackend.itemAddRest`, `POST /{orgs|users}/{owner}/projectsV2/{project_number}/items`), used automatically instead of GraphQL when the backend supports it. Verified directly against GitHub's own OpenAPI description (`github/rest-api-description`, `descriptions/api.github.com/api.github.com.json`) rather than assumed — an earlier, unverified claim that GitHub shipped broad Projects v2 REST coverage turned out to both understate it (a much larger surface exists than a changelog-only search suggested) and overstate it (several operations below have real gaps). The full verified `projectsV2` REST surface, and why most of it is *not* migrated yet:

| Path | Methods | Status here |
|---|---|---|
| `.../projectsV2` | GET | Not migrated — REST project objects have no `readme` or web `url` field, which `gh_project_view`/`_edit` currently return; migrating would silently drop them. |
| `.../projectsV2/{n}` | GET | Same gap as above. |
| `.../projectsV2/{n}/drafts` | POST | Not migrated. Would parallel `item-create`; not yet done. |
| `.../projectsV2/{n}/fields` | GET, POST | Not migrated. `POST` field creation supports `text`/`number`/`date`/`single_select`/`iteration` but has **no `multi_select`** — a full migration needs a GraphQL fallback for that one case. |
| `.../projectsV2/{n}/fields/{field_id}` | GET | No REST DELETE was present for a single field in the reviewed schema; this implementation keeps `field-delete` on GraphQL. Recheck the current schema before extending REST coverage. |
| `.../projectsV2/{n}/items` | GET, **POST (migrated)** | `GET` returns only each item's `title` field by default; other field values need an explicit `fields=<id>,<id>,...` query param the caller must already know — GraphQL's `item-list` returns all values in one call today, so migrating `GET` is a behavior change, not a drop-in swap. |
| `.../projectsV2/{n}/items/{item_id}` | GET, PATCH, DELETE | `PATCH`'s `value` is `string \| number \| null` — no array type, so MULTI_SELECT item field values (which need an array of option IDs) must stay on GraphQL, matching what `lib/field-mutations.mjs`'s `updateMultiSelectItemField` already special-cases. |
| `.../projectsV2/{n}/views` | POST | Not migrated. The GraphQL view-migration PR landed independently and already covers create/edit/delete; REST create has no equivalent for edit/delete/groupBy, so switching just creation for a partial win wasn't worth it. |
| `.../projectsV2/{n}/views/{v}/items` | GET | Read-only, unused. |

None of the above changes anything about `gh_project_workflow_autoadd_configure` — confirmed no `/workflows` or `/insights` path exists anywhere under `projectsV2` in the current spec; those remain genuinely UI-only.

Every REST `projectsV2` object's `id` is a plain integer, not the GraphQL global node ID string every other tool call in this codebase passes around (`PVT_...`, `PVTI_...`, etc.) — the same object also carries `node_id` holding that string. Any REST-backed method here must surface `node_id` as its external `id`, never the numeric one, or downstream ID-consuming tools break silently. `itemAddRest` does this remapping; any future REST addition must too.

## Why the API backend is synchronous for now

Most existing tool handlers use synchronous `gh()` / `gql()` helpers. To preserve those public tool contracts while the backend boundary is introduced, direct API requests run through a short-lived Node request runner. This removes the external `gh` binary requirement for migrated operations without forcing a flag-day rewrite of every handler.

A later refactor may make the internal backend interface fully async once all handlers are dependency-injected.

## Security / identity rules

- Prefer GitHub App installation tokens for hosted deployments.
- `GH_PROJECTS_TOKEN` takes precedence over `GITHUB_TOKEN`.
- `GH_PROJECTS_BACKEND=api` never falls back to local `gh` authentication.
- Unsupported API-backend operations return `capability_unavailable`; they do not invoke a different backend.
- A PR merge and branch cleanup are two distinct outcomes. Once GitHub reports the PR merged, failure to delete the branch is surfaced as cleanup status rather than a merge failure.

## Backend identity over the remote HTTP transport (#60)

The stdio transport is one process per client, so a single backend selected once from env at startup
(everything above this section) is the right model: one identity for the life of the process, chosen
by whoever launched it. `server-http.mjs` is different — one process can serve many concurrent remote
callers — so it needed its own answer to "whose GitHub identity does a given request use?" The issue
that tracked this (#60) named two options and asked for the choice to be documented rather than
assumed:

- **(a) single server-side token from env.** Simplest; matches "remote deployments must not require
  interactive `gh auth`" literally; fine for a single-tenant/internal deployment where every caller is
  already trusted to act as the same GitHub identity.
- **(b) per-request `Authorization: Bearer <token>`, a fresh backend built from it per request.**
  Needed for genuine multi-tenant remote use, and the only choice that makes "request
  identity/authorization boundaries explicit for owner/org/repo/project operations" (the issue's own
  requirement) actually true rather than aspirational.

**This implementation chooses (b) as the default**, and treats (a) as an explicit, opt-in escape
hatch (`GH_PROJECTS_HTTP_REQUIRE_AUTH=false`) rather than the default — for three reasons specific to
what this codebase already supports cleanly:

1. GitHub REST/GraphQL credentials are already just a bearer token
   (`GitHubApiBackend`'s `Authorization: Bearer ${this.token}` header) — accepting the *caller's*
   token instead of a server-configured one is a direct, natural fit, not a new auth model bolted on.
2. The one thing that made per-request identity previously impractical was architectural, not
   conceptual: every tool handler calls the module-level `gh()`/`gql()` exported by `lib/gql.mjs`,
   which read one module-level `backend` variable selected once at process start. Rather than thread a
   `backend` parameter through all ~45 handlers (a much larger, riskier change touching every tool),
   `lib/request-context.mjs` adds one `AsyncLocalStorage`-scoped override that `lib/gql.mjs`'s
   `gh()`/`gql()`/`backendCapabilities()` check first. `server-http.mjs` wraps each request's handling
   in `withRequestBackend(backend, …)` with a `GitHubApiBackend` built from that request's token. No
   tool handler changed. See `test/request-scoped-backend.test.mjs` for the isolation proof and
   `test/http-transport.test.mjs`'s "concurrent requests with different bearer tokens" test for the
   same guarantee exercised through a real HTTP server.
3. It matches how the `gh-cli` backend was already excluded from any hosted/remote runtime in
   `docs/CAPABILITIES.md`'s matrix (no local `gh` identity exists in a container) — extending that same
   boundary to "no single shared GitHub identity either" is the smaller, more consistent step.

### What this does NOT provide (v1 limits — documented, not silently assumed)

- **No token scoping/allowlisting by this server.** Whatever the bearer token can do on GitHub, the
  request can do — access control is entirely GitHub's own (the token's scopes/installation
  permissions), not layered by `gh-projects-mcp`. An operator who needs per-caller restriction beyond
  what the token itself grants (e.g. "this caller may only touch project #4") needs to mint
  differently-scoped tokens/GitHub App installations per caller and hand out the right one — this
  server does not police that.
- **No session/connection identity beyond the token.** The transport is stateless
  (`sessionIdGenerator: undefined` — a fresh `McpServer` + transport pair per HTTP request; see
  `lib/http-transport.mjs`), so there is no concept of a logged-in "user" independent of the header
  on each individual request. Every request stands alone.
- **No token persistence, caching, or reuse across requests.** A `GitHubApiBackend` is constructed
  fresh per request and discarded after; there is no token cache, so there is also no reduced-latency
  benefit from token reuse (each request that hits GitHub pays its own request-runner subprocess cost
  the same as stdio already does — see "Why the API backend is synchronous for now" above).
- **No `gh-cli` backend over HTTP.** Only `github-api` is reachable through this transport, by
  construction (the whole point is not depending on a local, already-authenticated `gh` process).
- **The `GH_PROJECTS_HTTP_REQUIRE_AUTH=false` escape hatch is single-tenant only.** With it set, every
  request shares one process-wide backend built from `GH_PROJECTS_TOKEN`/`GITHUB_TOKEN` in the
  process's own env (identical to stdio's env-selected backend) — appropriate only when an operator
  has already restricted who can reach this process at all (e.g. a private network, or their own
  authenticating reverse proxy in front of it) and every caller is meant to act as the same identity.
  It is never the default and this server does not warn callers that auth is off.
