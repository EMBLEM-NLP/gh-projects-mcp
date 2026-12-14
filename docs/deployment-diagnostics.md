# Read-only deployment diagnostics

Use these probes for [deployment verification #107](https://github.com/EMBLEM-NLP/gh-projects-mcp/issues/107). The baseline for this change is 61 registered tools. The [generated contract](../contracts/tools.json) is authoritative for a particular checkout.

## Identify the process

Call `gh_runtime_version` with `{}` after restarting the service. Compare the full commit, version and transport. A Git checkout captures HEAD and tracked changes at module load. A packaged installation can supply these release values.

| Variable | Source |
| --- | --- |
| GH_PROJECTS_BUILD_SHA | Lowercase 40-character Git commit from the build checkout |
| GH_PROJECTS_BUILT_AT | Actual build time in ISO 8601 with timezone |
| GH_PROJECTS_DEPLOYED_AT | Actual deployment time in ISO 8601 with timezone, set by the launcher |

The [container build](../Dockerfile) accepts the first two as build arguments. Pass the last one at deployment. On a Mac, export the same values from the build receipt and deployment process before starting v2. Do not reuse timestamps from an earlier release. Missing or invalid values return null. A conflicting checkout and build SHA disables revision comparison. Tracked changes exclude untracked files. The result is operational metadata, not a cryptographic attestation.

## Compare discovery

Call `gh_tool_inventory` with `{}` for the current server. Exposed means enabled for server tools/list. Restricted at this layer means disabled. An enabled tool may still require approval or be blocked by the bridge.

For each client, collect every tools/list page, remove connector prefixes and pass the full unique list as `observed` with `surface` set to `chatgpt`, `dot`, `bridge` or `other`. Optionally supply `restricted` from the verified client policy. The client section labels this evidence as caller-supplied. A tool can be listed and write-restricted at the same time. Never infer a policy restriction from absence alone.

For example, a synthetic two-tool client can be compared with this input.

```json
{"surface":"other","observed":["gh_preflight","gh_issue_close"],"restricted":["gh_issue_close"]}
```

If the client cannot call the probe, pass its inventory to the direct server for the same deployment. Confirm the revision separately. Compare schemas and approval controls with [the hosted checks](api-first.md) before declaring acceptance.

## Compare with upstream

Call `gh_deployment_drift` with `{}`. It requests [upstream main](https://github.com/EMBLEM-NLP/gh-projects-mcp/tree/main) with the active GitHub backend. The result is same_commit, modified (same revision with tracked edits), different (direction unknown), or unknown (no reliable revision or upstream response). It never pulls code, changes permissions or restarts services.
