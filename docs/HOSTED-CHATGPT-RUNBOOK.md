# Hosted ChatGPT / portfolio-ops execution runbook

## Scope
This repository's existing HTTP MCP transport is the bridge between a remotely hosted MCP client and GitHub Projects v2. This PR packages it for container deployment; it does **not** provision hosting, install a ChatGPT connector, or create a Projects board.

## Security boundary
- The server must sit behind a TLS-terminating reverse proxy or trusted platform ingress. Do not publish port 3000 directly.
- Keep `GH_PROJECTS_HTTP_REQUIRE_AUTH=true`; callers must supply their own `Authorization: Bearer <GitHub token>`.
- Never put a GitHub PAT into Git, build arguments, a Dockerfile, chat messages or logs. Configure credentials through a trusted client/secret manager.
- A bearer token is a GitHub credential, **not** a separate service-access secret. It grants exactly the token's GitHub permissions. Limit network access and token scopes.
- `/healthz` is unauthenticated and reports process health only, not GitHub permissions.
- Hosted Linux does not support Edge/CDP UI-only operations; keep `GH_PROJECTS_DISABLE_BROWSER_UI=1`.

## Incident stop and read-only recovery

The incident hold takes precedence over deployment examples. This procedure grants
no permission to stop, start or deploy a service. The authorized operator must
record the affected instance, change window and recovery decision separately.

1. **Contain the affected instance.** Stop new requests and approvals at its
   controlled ingress. Drain and account for in-flight work. Check the exact
   supervisor, child processes, listener, proxy route and tunnel mapping independently.
   Preserve unrelated services. A timeout, a health response or a missing process
   alone cannot establish that a request was never sent. If cleanup is uncertain,
   keep the affected route closed and escalate.
2. **Preserve state before recovery.** Retain a coordinated, consistent checkpoint
   of the current intent journal, credential counters, consumed decisions, receipts,
   revocations and quarantines. Preserve database sidecars and custody. Check
   continuity against a trusted checkpoint outside the restore set. The
   [pilot intent journal](../pilots/mobile-approval/canary-journal.mjs) and
   [credential store](../pilots/mobile-approval/credential-store.mjs) can initialize
   absent storage. Never use startup to determine whether the original stores exist.
   Missing, rolled-back or divergent state blocks restart. Do not replace the
   current ledger with an older application backup. Preserve claims and counter
   advances. Invalidate pending sessions. Keep possible sends consumed and
   reconcile them by independent readback only. No retries or automatic undo.
3. **Authenticate a specific recovery build.** Require a separately authorized
   read-only artifact, exact configuration, approved platform, source and
   policy hashes, verified issuer, scope, validity and revocation status. Verify
   the installed bytes against the [release evidence requirements](acceptance/unsigned-release-evidence.md#after-remediation).
   A branch name, tag, green job, inventory ZIP or version string cannot identify
   a safe rollback target. If no such artifact and checkpoint are available,
   keep the affected service isolated.
4. **Verify in isolation.** Before admitting traffic, compare the installed
   policy, pinned contract, authentication and network restrictions against the
   approved recovery profile. For this [shipped read policy](../lib/shipped-read-policy.mjs),
   verify all 61 distinct schemas across every discovery page, the exact 21-name
   read allowlist, 40 denied names and writes disabled. Missing or altered
   contract must deny all 61 and block reopening. Verify denial of private
   export, conditional variants and writes using only an isolated fake backend
   with zero prohibited sends. Reuse evidence only for the identical artifact
   and configuration. Do not test mutations, previews or export against live data.
5. **Record a separate decision before restoring access.** Keep ingress closed
   until authenticated recovery approval, shutdown evidence, checkpoint continuity
   and isolation checks are complete. For each permitted client, use only its
   separately authorized protected diagnostics. Require no routine-write grants
   and no conditional or destructive authority. The shipped [preflight](../lib/tools-preflight.mjs)
   reports `projectsWrite` as `unavailable`. A narrower approved relay stays
   narrower. A conflicting, missing or unexpected response means stop and
   investigate. Health and discovery alone cannot prove these controls.

Record the incident reference, recovery build and policy digests, independent
decision reference, state checkpoint, outstanding outcomes, observations per
client, operator and UTC times in the private incident log. Keep secrets and
private board data out of public evidence. Reopening read access never restores
write approval. The [historical reconciliation example](acceptance/disposable-issue-recovery-owner-acceptance-2026-12-26.md)
does not authorize a new session.

## Local validation
```bash
npm ci
npm test
npm run lint
npm run contract:check
docker build -t gh-projects-mcp:local .
docker run --rm -p 127.0.0.1:3000:3000 gh-projects-mcp:local
curl -fsS http://127.0.0.1:3000/healthz
```
Expected health response: `{"status":"ok","transport":"http"}`.

## Hosted connection

A new deployment or reconnection requires separate authorization. Keep the
endpoint private with TLS, authenticated access and a reviewed client. Preserve
the existing access boundary and verify that no other route grants writes.

During the hold, use the [incident stop and read-only recovery procedure](#incident-stop-and-read-only-recovery).
A request for write readiness, board creation, linking, issue addition or a
status update is outside recovery scope. Any future portfolio migration needs
its own release decision, exact targets and separate owner approvals.

## Validation status
This runbook and container packaging require CI/build verification. No live hosted endpoint or Projects mutation has been verified by this document.
