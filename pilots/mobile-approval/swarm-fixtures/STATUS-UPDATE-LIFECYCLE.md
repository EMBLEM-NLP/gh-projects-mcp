# Synthetic status-update lifecycle qualification
**Source only: not registered, not deployed, and not an authorization to post an update.**

Two separate fixed synthetic cases: create one disposable project status update
(ON_TRACK, non-sensitive fixed body, no start/target date), then later edit only
the body of that exact fixture after the create receipt is verified. The pinned
GraphQL schema for ProjectV2StatusUpdate has body, not title. Separate identity,
body and project-level controls are maintained; no date or item Status changes,
no deletion, no second mutation, no retry after uncertainty.

The fixture requires complete bounded and repeated inventory with unchanged
controls (including two exact synthetic ordered items, both reviewed DATE
definitions blank, complete nested field values and nonempty required
collateral), creator and project identity, peer order, all other update attributes,
independent node readback and exact mutation acknowledgement. It consumes a
signed test-only Ed25519 approval (verified inside challenge admission
against the configured fixture public key, not merely in the caller) with
a distinct durable SQLite claim; the
the branded deadline permit owns the successful durable claim (observing a
claimed state cannot mint another), one-use dispatch is synchronously
consumed before handing off to the mock,
and the clock is permanently invalidated on rollback or invalid samples. It requires
an operation-specific synthetic audit, explicit production exclusion and
preserved quarantine, and a separately verified create-receipt interface before
an edit. That interface verifies only test data, not actual receipt bytes.
The matching review is minted on its exact clock, with an unchanged 180-second
deadline. The mock transport refuses generic mutation and non-fixture IDs.
It separates trusted preparation callbacks from a synchronous test-only
primitive; all clock checks occur before the final durable-state check and
local one-use consumption, with no intervening callbacks. All synthetic
workflows must be disabled. This does not certify atomic dispatch against a
hostile concurrent journal writer or implement a live deadline-aware adapter.

The existing registered status-update tools and actual owner approval allowlist
remain unchanged and locked. Before any real operation, implement and
independently verify the full native list/individual node reader (existing
status-update list does not return creator, project or createdAt), actual
owner-signed new-session admission and receipt verification, bounded
pagination and complete native collateral inventory. Review operation-specific
notifications, workflow triggers and external automations. Determine from
native evidence whether posting an update also changes Project-level metadata;
the fixture conservatively rejects all such collateral. Bind the exact
private Project and creator, audit the requested fixed content, measure timing
under the existing 180-second window and require a distinct current owner
approval for creation and edit. An edit cannot reuse the create approval.
No live tools or secret material are used in these tests.

The SQLite-dependent suite lives at `pilots/mobile-approval/synthetic-status-update-lifecycle.test.mjs` so the isolated mobile Node 24 workflow discovers it. The root Node 20 test runner does not load it.
