# Synthetic project metadata and repository-link fixture

Source base: draft pull request #138, commit 7849bbf3b8d2b847ce15925ee018687d19ae8377. This standalone fixture does not register a runtime tool, HTTP route, owner approval service, or native connector. It accepts only explicit SYNTHETIC fixture owners, fixture node IDs and opaque in-process scope/transport bindings. All production write gates remain unchanged; no new live acceptance is claimed.

## Bounded actions

- `gh_project_edit`: change one existing private synthetic Project's short description only, parameterized `updateProjectV2` mutation. No title, README, visibility, open/closed, template or permission operation.
- `gh_project_link`: add one exact absent private same-owner synthetic repository association, parameterized `linkProjectV2ToRepository`. No team, unlink, cross-owner or public repository. Reject enabled auto-add workflows.

The trusted fixture pins the exact baseline digest, operation, target IDs, event/receiver/polling evidence and bounded audit expiration. Two independently returned complete snapshots must agree. Collections include repositories, teams, ordered Project items and each complete field-value inventory, field and view catalogues, workflows, status updates, collaborators and complete independent controls. All unrelated inventory must survive byte-equivalent canonical comparison; only the exact expected description or added repository and Project update timestamp may change. Complete list bounds are intentionally low; larger real Projects require separately reviewed pagination.

The original opaque approval deadline is required before inspection and at exact fake dispatch. The test host uses the plan-bound permanently latched anchored clock for the signed review and deadline; an invalid sample or rollback invalidates the scope even after catch-up, and a forward jump reanchors monotonic elapsed time so a stalled wall clock cannot extend the approval or audit budget. Check durable claim before and after the independent precondition read and again at the branded native transport. The host-owned synthetic dispatch callback has no ordinary CLI or network fallback. The candidate consumes its one native attempt before dispatch; malformed/wrong/lost acknowledgements, changed collateral, and insufficient or uncertain readback never qualify an operation.

## Test evidence

The focused source-only suite passed 50/50 tests under Node 24. It uses the repository's actual opaque deadline implementation, Ed25519-signed in-memory synthetic decisions and an in-memory durable-claim-behavior fixture (not physical passkeys, WebAuthn verification, SQLite persistence, or a production approval host). It checks denial, expiry before/after claim and at dispatch, forged/altered decisions, permanent wall/monotonic rollback and invalid-sample latching, forward-jump/wall-stall approval and audit expiry, exact clock binding, precondition and journal drift, malformed/wrong/lost acknowledgements, single-call uncertainty/replay refusal, exact collateral and concurrent claims; cross-owner/public/team/extra-argument scopes, partial inventories, duplicate or already-linked repository, enabled auto-add, and uncertain permission evidence are refused.

Before any actual acceptance: independently verify event/polling/workflow/permission effects; integrate a reviewed, complete native inventory reader and actual deadline-validating transport, separately approved owner-only passkey route, durable journal and exact-action approval contract. No live deployment follows from these tests. Existing code-mode qualification numbers remain unchanged.

## Deferred operations

- `gh_project_copy`: existing native API mapping fixture resolves target owner and copies draft configuration (`test/project-api-compat.test.mjs`); not exact guarded runtime proof. Requires separately approved creation scope and a fresh isolated target, copy-content and duplicate-title verification, source preservation, access/automation audit and independent readback. No copy was executed or prepared for live use.
- `gh_project_mark_template`: existing registered CLI command in `lib/server-factory.mjs`; no targeted signed template acceptance located. Organization-only semantics, exact template state and preservation of access, content, workflows and cross-Project controls must be established. Leave template and undo locked.
