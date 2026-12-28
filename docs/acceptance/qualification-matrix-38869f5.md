# GitHub Projects exact-action live qualification matrix

**Status:** historical coverage baseline [commit 38869f5](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/38869f597fad3e506e102d99b06cddfccdfc5f6d); current evidence-register source base [commit 9c02696](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/9c02696710ba5480d3c6f9609b531b3a05779126), [draft pull request #138 — Candidate: fail-closed exact-action write approval gate](https://github.com/EMBLEM-NLP/gh-projects-mcp/pull/138). As of December 26, 2026 (UTC). This is an evidence register, not a deployment or authorization record. No credentials, private links, node IDs, approval tokens, or journal keys are included.

## Coverage

| Classification | Count | Evidence / remaining gate |
|---|---:|---|
| Protected read routes | 21 | Synthetic 21/21. Corrected local standard-input/output reader separately verified three actual native metadata reads and both complete canary views. Actual deployed Dot 21/21 also verified at 38869f5; no blanket per-client or candidate-head claim. |
| Narrow live owner operation canaries | 9 | Exact status, native draft creation, membership addition, draft conversion, saved-view title-only rename, new unassigned repository label creation, exact additive issue label assignment and custom DATE field creation (Implemented and Completed are two executions of one tool type), and exact open off-Project disposable repository issue creation. Only the first two used Dot connector proposals. Membership, conversion, view rename, label creation, assignment, DATE field creation and disposable issue creation used owner-local private Safari only. |
| Additional exact-gate fixture operations | 3 | Draft title, anchored item move and ordinary view creation. No live acceptance. |
| Other write operations outside exact runtime gate | 27 | Three policy candidates, one conditional preview/apply operation, 11 destructive operations, 12 other locked writes. Fixture evidence varies; none is qualified live. |
| Private export | 1 | Owner-only export handler fixture; ordinary connector bulk export locked. Separate actual read-only delivery and scope acceptance required. |
| **TOTAL** | **61** | **30/61 covered at narrow operation-type scope** (21 protected reads + 9 live exact owner operations); **30 remaining writes + 1 private export**, independently qualify each operation and client. |

The exact-head synthetic Code Mode workflow actually ran a pinned local Worker and real MCP client. Its [job log](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51856362725/job/160320844985) reports 61 discoveries, 21 read receipts, seven inert proposal receipts, 33 blocked receipts, egress blocked and quota enforced. [Mobile approval](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51856362809), [hosted container smoke](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51856362676) and [general CI](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51856362659) passed on the same commit. No synthetic receipt is a live mutation.

The later draft [commit 20ff6a2](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/20ff6a2fd7c35067f79d61c82990986fd2af1675) independently passed all four workflows and six underlying jobs, including the [actual Worker receipt](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51877963616/job/160390324206) with the same synthetic 61/21/7/33 and egress/quota checks. This is not deployment or live label qualification. This historical label candidate was fixture-only; a later exact isolated owner label creation was verified as shown below. Default production remains locked.

The [roadmap tooling candidate 1aed5f49](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/1aed5f492f88de75448308f04f8191edd9e27f74) passed the actual [Code Mode Worker](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51883819490/job/160409210519), [container](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51883819039), [mobile](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51883819048) and [general CI](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51883819066). The Worker returned the same 61/21/7/33 synthetic aggregate, with egress blocked, quota enforced and `browserAxisUnavailable:true`. Of the 33 protected routes, 32 are ordinarily blocked and workflow auto-add reports typed browser capability unavailable. The seven proposals are inert, not approval decisions or mutations. The later exact-head actual Worker acceptance is recorded below. DATE blank Done field and timeline axe settings remain source/fixture-only; no live write count or deployment changes.

The [draft candidate 82eeebfb](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/82eeebfbc10ad19334521bbf2102cef7c60e92fd) passed all six exact-head runs: [push CI](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51889980826), [push mobile](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51889980728), [pull request CI](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51889985081), [pull request mobile](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51889985087), [hosted container smoke](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51889985094), and [actual Code Mode Worker](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51889985090/job/160428911611). The actual Worker log independently reports 61 discoveries, 21 read receipts, 7 inert proposals and 33 blocked receipts (32 ordinary, one explicit browser capability unavailable), egress blocked and quota enforced. This is synthetic CI, not a live client mutation. At this historical source revision the label-assignment candidate was fixture-only; the later exact owner-local assignment is recorded below. Owner-local DATE registry and status-deadline writer remain source/fixture-only, not new live qualification or deployment.

The [assignment-exclusive source candidate d952de48](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/d952de48ccaf25a928e03b135f43c8c5f9176eaf) passed the local full general suite (376), mobile suite (345 passed, one platform skip), and full lint before synchronization. All six exact-head hosted runs also passed: [push CI](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51893857666), [push mobile](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51893857668), [pull request CI](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51893862780), [pull request mobile](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51893862659), [hosted container smoke](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51893862640) and [actual synthetic Code Mode Worker](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51893862641/job/160441321952). The Worker receipt reports 61 discoveries, 21 reads, 7 inert proposals, and 33 blocked receipts (32 ordinary plus one explicit browser capability unavailable), with egress blocked and quota enforced. These source tests and synthetic checks are not live authorization. The live bounded label assignment receipt below was independently verified at 03:59:37 UTC through the owner-local isolated canary; this does not establish deployment of the draft branch or independent live connector acceptance.

The [exact-display draft candidate df88dc5](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/df88dc5e464dba020387e3ac95a5c29a30a07548) passed all six exact-head hosted runs: [pull request CI](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51962431940), [pull request mobile](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51962432059), [hosted container smoke](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51962431937), [actual synthetic Code Mode Worker](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51962431943/job/160658514406), [push CI](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51962426112), and [push mobile](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/51962426104). The actual Worker log confirms 61/21/7/33 synthetic receipts (32 ordinary blocked and one browser unavailable), blocked egress, enforced quota and unavailable browser axis. This public generic fixture test is not the exact private owner-native launcher, live client mutation or deployment.

The source-only [draft commit 9c02696](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/9c02696710ba5480d3c6f9609b531b3a05779126) passed all six hosted workflows: [push CI](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52009605733), [push mobile](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52009605752), [pull request CI](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52009612149), [pull request mobile](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52009612079), [Code Mode](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52009612144), and [container](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52009612200). This is source/synthetic acceptance, not the private issue-creation launcher or its authorization.

## Exact live owner receipts

| Operation | Surface | Verified outcome | Boundaries |
|---|---|---|---|
| `gh_project_item_edit` | Dot connector proposal + owner Safari | Explicit denial left status/control unchanged; owner-approved one exact status transition; durable verified journal, independent GitHub readback, deployed duplicate/replay refused (recorded in [draft PR #138](https://github.com/EMBLEM-NLP/gh-projects-mcp/pull/138)). | No other field or arbitrary target qualified. |
| `gh_project_item_create` | Dot connector proposal + owner Safari | Corrected distinct draft receipt canary executed exactly one draft with independently verified title/body; earlier ambiguous intent retained. Earlier conversation acceptance, not a new call here. | No arbitrary draft creation or batch conversion. |
| `gh_project_item_add` | **Owner-local private Safari**, not client connector | First review expired without durable claim; second explicit passkey approval succeeded. 00:26 UTC independent signed-in UI showed exactly one intended membership Todo, control absent; 00:26:25 UTC journal aggregate verified=1. Sanitized receipt SHA-256 `4cbf7fd667fab24266b57446001f3a3e510ce8bc7217e304ccb38401d1f86838`. | No explicit live denial/replay evidence; fixture-only denial/replay. No independent Dot/ChatGPT/Codex/Cloudflare live membership route proof. |
| `gh_project_draft_convert` | **Owner-local private Safari**, not client connector | Approximately 01:26 UTC exact disposable draft converted into the isolated repository issue with title/body exact, two repository-backed project items both Todo, control unchanged/off-project; journal aggregate verified=2 (prior membership plus one conversion). [Sanitized receipt](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/df88dc5e464dba020387e3ac95a5c29a30a07548/docs/acceptance/draft-conversion-live-owner-acceptance-2026-12-26.md), SHA-256 `2bc1375ad8646bb43d65a0fb28dd347a29bbfe348d2eb2865058a708cd7761c5`. | No explicit live denial or replay evidenced for conversion; offline signed fixtures cover denial/expiry/altered scope/uncertain acknowledgement/replay. Not general connector deployment. |
| `gh_project_view_edit` | **Owner-local private Safari**, not client connector | 01:56–01:57 UTC owner passkey and independent GitHub UI verified exact disposable saved-view title rename; peer view, table layout, blank filter, ordered visible columns, two existing Todo project items and six workflows unchanged. Journal increased from two to three verified intents. [Sanitized receipt](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/df88dc5e464dba020387e3ac95a5c29a30a07548/docs/acceptance/saved-view-title-rename-live-owner-acceptance-2026-12-26.md), SHA-256 `32762c5ca7845f309c791d915f2670b63abcefd076cb19ffff239b449d471258`. | Title-only, nondefault view, isolated private scope. Earlier precheck failed before proposal/token; no explicit live denial/replay proof; offline fixtures distinct. No broader view edit parity or connector deployment. |
| `gh_label_ensure` | **Owner-local private Safari**, not client connector | 03:25:22 UTC durable verified intent aggregate increased from three to four. Independent signed-in GitHub UI confirmed one exact new unassigned label, 10→11 active labels, zero open issues assigned, three issues, two Todo Project items and six workflows. [Sanitized receipt](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/df88dc5e464dba020387e3ac95a5c29a30a07548/docs/acceptance/unassigned-label-creation-live-owner-acceptance-2026-12-26.md), SHA-256 `dcf3b690c9975041dece50d468eba938f7128d7221286d1a2336f8f918d400b9`. | New unassigned label creation only; no explicit live denial/replay or assignment proof. Default production gate locked. |
| `gh_issue_edit` | **Owner-local private Safari**, not client connector | 03:58:37 UTC claim → 03:59:37 UTC verified, aggregate five. Independent UI confirmed target exactly one label and one added-label event, title/body/state/other observed metadata and Todo unchanged; both controls remained unlabeled, off-Project control unchanged; 11 active/0 archived labels, two Todo items, two saved views, six workflows unchanged. [Sanitized receipt](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/df88dc5e464dba020387e3ac95a5c29a30a07548/docs/acceptance/additive-label-assignment-live-owner-acceptance-2026-12-26.md), SHA-256 `98a1bca2d3b586a3cb82fd108b08d4d4165ad65515297e51e4c85a15c87524a2`. | Exact additive assignment facet only; no title/body/state/removal, general connector authorization or live denial/replay proof. Production issue editing locked. |
| `gh_project_field_create` | **Owner-local private Safari**, not client connector | 04:58:31.635 UTC claim → 05:00:04.821 UTC verified; aggregate six verified isolated intents. Independent native readback verified unset values; GitHub UI 05:02:18 UTC confirmed exactly one Implemented field, Date type, Completed absent, views, two Todo items and label/off-Project controls unchanged. [Sanitized receipt](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/df88dc5e464dba020387e3ac95a5c29a30a07548/docs/acceptance/implemented-date-field-creation-live-owner-acceptance-2026-12-26.md), SHA-256 `b17bf9fdb6fe9c166ec16fb0973cb0cb22b514bc0ac4b024612030b3bfe91afb`. Separate Completed live acceptance claimed 14:41:56.102 UTC and verified 14:43:15.249 UTC, seven verified isolated intents only, no quarantine; 14:44:20 UTC owner status executed/no pending. Independent UI confirmed both DATE fields, blank values, two Todo items and unchanged views/labels/workflows. Earlier expired reviews remained unclaimed. [Completed sanitized receipt](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/review/exact-write-approval-gate/docs/acceptance/completed-date-field-creation-live-owner-acceptance-2026-12-26.md), SHA-256 `4951e85808dc0b4a81a51378b132ecd5c9e5257f84e6a0b9894ba42fcf97c62f`. | Two separate exact absent custom DATE creation actions, one tool type. No other field types, date set/clear, live denial/replay or independent connector proof. Production locked. |
| `gh_issue_create` | **Owner-local private Safari**, not client connector | Fresh separate exact signed approval after verified recovery; one preparation, one approval and one verified issue-creation intent. Independent browser and native readback verified exactly one additional open unassigned off-Project fixture without labels, milestone or relationships; original issues, two Todo project items, two views, prior label, both blank DATE fields and six workflows unchanged. Eight verified intents aggregate, historical quarantine marker retained. [Sanitized evidence summary](disposable-issue-creation-live-owner-acceptance-2026-12-26.md). Measured preparation 74.216 seconds; estimated approval budget 143.931 seconds; limit 180 seconds. | One exact disposable repository issue only. No generalized issue create, membership, closure, DATE-value setting, direct connector proof, live denial/replay or production authorization. |

The earlier production scratch organization has installed issue-event subscriptions and unaudited external polling. The separate private qualification organization has no installed apps/organization webhooks, classic PATs blocked, OAuth restricted, sole owner, private test scope and dedicated fine-grained credential. Distinct event-specific isolation supported the exact membership, draft conversion, saved-view title-rename, unassigned label creation, additive label assignment and the two exact custom DATE field creation canaries and one exact disposable repository issue creation only. Each new scope or event type still requires fresh evidence and independent readback.

## Surface acceptance

| Surface | Proven | Remaining |
|---|---|---|
| Code Mode CI Worker | 61 synthetic receipts (21 reads, 7 inert proposals, 33 explicitly blocked). Real MCP client + pinned local Worker. | All actual client/live writes still unproven. |
| Dot | Actual deployed Dot 21/21 protected-read tool successes at 38869f5, 01:11–01:13 UTC. Two exact connector-proposal writes with separate owner Safari approval. | Every other actual operation, including direct client proof of membership, conversion, view rename, label creation, assignment, DATE field creation and disposable issue creation; candidate-head deployment/read acceptance and independent native Dot write authorization. |
| Owner-local private Safari | Nine narrow live operation types with independently approved owner decisions; membership, conversion, view rename, label creation, assignment, both DATE field creations and exact disposable issue creation each direct owner-local proposal+mutation; ten live actions across nine operation types. | Not an independent proof of every remote connector. Keep one-at-a-time and separate owner approval. |
| Corrected local stdio | 61/21/0/40 protective contract; runtime/inventory diagnostics and three scoped actual view metadata reads, two complete views. | This is standalone local evidence, not active tunnel deployment or 21 actual read calls. |
| Regular ChatGPT | Prior 61 discovery and 21 synthetic reads reported. | Independent live client reads/writes and authentication. |
| Local Codex | Prior 61-name discovery reported. | Actual independent client calls, read and exact live write qualification. |
| Managed Codex Cloud | No independent acceptance receipt here. | Discovery, all reads and exact live writes. |
| SDK / CLI / HTTP | Operation-specific transport and security fixtures vary. | Actual deployment/client identity and live exact receipts. |

A [sanitized deployed Dot receipt](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/df88dc5e464dba020387e3ac95a5c29a30a07548/docs/acceptance/dot-deployed-read-acceptance-2026-12-26.md) records only the actual 38869f5 read runtime. It is not evidence of a122189 deployment, another client surface, or any new mutation.

## Remaining qualification order

1. Draft title, anchored item move, ordinary view creation, separately scoped date-value set/clear and other exact metadata facets (production locked): preserve all unrelated contents, fields, ordering and workflows; verify exact readback; never conflate view creation with prune, grouping, or ordered creation. The live title-only view rename does not qualify broader editing.
2. Other metadata/create/link/field policy candidates, conditional subissue link and remaining operations: exact gate integration and isolated acceptance one operation at a time. Destructive, permission, lifecycle, workflow and browser-only changes stay locked.
3. Independently qualify each intended client surface. One successful owner-local canary cannot stand in for a client-proposal receipt.

Use one pending review, recover the existing review link from the private owner page rather than reissue it, and reuse enrolled passkey. Explicitly authorize a fresh proposal only if the prior review is terminal/expired and the exact durable intent is unclaimed. Do not automate approvals, bypass private passkey, reopen consumed reviews or reset any journal. A local-only lifecycle probe candidate passed four signed/bounded handoff tests and five previous dispatcher regression fixtures; not deployed.

## Isolated issue preparation-quarantine recovery

A [sanitized recovery acceptance](disposable-issue-recovery-owner-acceptance-2026-12-26.md) records two independently verified owner-local passkey decisions and one append-only local recovery record, preserving the historical quarantine and prior verified records. At that recovery stage no GitHub mutation or exact issue-creation intent was made and coverage stayed 29/61. A later separate fresh issue-creation review and owner decision were independently verified, advancing coverage to 30/61. The historical recovery was not itself issue-creation authority; see [sanitized issue-creation evidence](disposable-issue-creation-live-owner-acceptance-2026-12-26.md).

## Canonical 61-name matrix

Legend: **read** = protected read forwarding; **live** = narrow exact owner canary; **fixture** = exact gate or explicit offline plan, not live; **locked write** = outside exact gate; **export** = owner-only fixture, model connector locked. Each row's synthetic receipt comes from the actual Code Mode CI run; independent per-surface proof flags and precise limitations appear in the JSON companion.

| Tool | Category | Synthetic CI receipt | Owner live proof |
|---|---|---|---|
| `gh_auth_status` | protected-read | read | Not evidenced |
| `gh_deployment_drift` | protected-read | read | Not evidenced |
| `gh_issue_close` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_issue_create` | exact-live-owner-canary | blocked | Owner-local private Safari, one exact open off-Project disposable issue; not connector |
| `gh_issue_edit` | exact-live-owner-canary | blocked | Owner-local private Safari, exact additive label assignment only; default production locked |
| `gh_issue_inspect` | protected-read | read | Not evidenced |
| `gh_issue_list` | protected-read | read | Not evidenced |
| `gh_label_ensure` | exact-live-owner-canary | blocked | Owner-local private Safari, one exact new unassigned label; default production locked |
| `gh_pr_create` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_pr_list` | protected-read | read | Not evidenced |
| `gh_pr_merge` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_preflight` | protected-read | read | Not evidenced |
| `gh_project_access` | protected-read | read | Not evidenced |
| `gh_project_collaborator_set` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_copy` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_create` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_delete` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_draft_convert` | exact-live-owner-canary | blocked | Owner-local private Safari, not Dot/ChatGPT/Codex connector |
| `gh_project_draft_edit` | fixture-qualified-exact-plan | inert-proposal | Not evidenced |
| `gh_project_edit` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_export` | private-export-locked | blocked | Not evidenced |
| `gh_project_field_create` | exact-live-owner-canary | blocked | Owner-local private Safari, two exact absent custom DATE fields (Implemented and Completed), one operation type; default production locked |
| `gh_project_field_delete` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_field_list` | protected-read | read | Not evidenced |
| `gh_project_field_option_update` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_issue_field_set` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_issue_fields` | protected-read | read | Not evidenced |
| `gh_project_item_add` | exact-live-owner-canary | inert-proposal | Owner-local private Safari, not Dot/ChatGPT/Codex connector |
| `gh_project_item_archive` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_item_create` | exact-live-owner-canary | inert-proposal | Dot proposal + owner Safari |
| `gh_project_item_delete` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_item_edit` | exact-live-owner-canary | inert-proposal | Dot proposal + owner Safari |
| `gh_project_item_list` | protected-read | read | Not evidenced |
| `gh_project_item_move` | fixture-qualified-exact-plan | inert-proposal | Not evidenced |
| `gh_project_item_scope` | protected-read | read | Not evidenced |
| `gh_project_iteration_configure` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_link` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_list` | protected-read | read | Not evidenced |
| `gh_project_mark_template` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_snapshot` | protected-read | read | Not evidenced |
| `gh_project_unlink` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_view` | protected-read | read | Not evidenced |
| `gh_project_view_create` | fixture-qualified-exact-plan | inert-proposal | Not evidenced |
| `gh_project_view_create_ordered` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_view_delete` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_view_edit` | exact-live-owner-canary | inert-proposal | Owner-local private Safari, title-only, not Dot/ChatGPT/Codex connector |
| `gh_project_views_list` | protected-read | read | Not evidenced |
| `gh_project_workflow_autoadd_configure` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_workflow_delete` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_project_workflow_list` | protected-read | read | Not evidenced |
| `gh_project_workflow_view` | protected-read | read | Not evidenced |
| `gh_resource_links` | protected-read | read | Not evidenced |
| `gh_runtime_version` | protected-read | read | Not evidenced |
| `gh_status_update_create` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_status_update_delete` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_status_update_edit` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_status_update_list` | protected-read | read | Not evidenced |
| `gh_subissue_link` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_subissue_reprioritize` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_subissue_unlink` | write-outside-exact-gate | blocked | Not evidenced |
| `gh_tool_inventory` | protected-read | read | Not evidenced |

False proof flags in the companion manifest mean this evidence register does not establish that independent capability; they do not mean a future capability is impossible. Discovery and fixture acceptance are not live authorization.

**Dot authorization clarification:** The two Dot-proposed exact canaries (status edit and native draft issue creation) were executed only after separate owner Safari passkey approval. The Dot proposal-forwarding step does not prove authenticated individual Dot identity or independent native Dot write authorization. Membership, conversion, view rename, label creation, assignment, DATE field creation and disposable repository issue creation remain owner-local, not Dot connector writes.
