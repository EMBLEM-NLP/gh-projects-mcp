# Roadmap Done date hook (source-only, incident hold)

Target: [Project #1 — gh-projects-mcp Roadmap](https://github.com/orgs/EMBLEM-NLP/projects/1), [view #4 — Delivery Roadmap](https://github.com/orgs/EMBLEM-NLP/projects/1/views/4), specifically the custom `Implemented` and `Completed` date fields. The owner-provided configuration must pin the exact Project node ID, exact field IDs and Done option ID, exact project title, and project timezone. No live identifiers, credential, webhook registration, or listener belongs in committed source.

## Semantics

A change to the exact Status field from a different value to Done is a **trigger, not evidence**. The hook authenticates the raw delivery with HMAC SHA-256, verifies the exact event identity and fresh independent project state, then checks separately verified evidence bound to the Project item and its content ID. It does not treat a GitHub issue close, a PR close, a status move, a code commit, or successful CI as proof of deployment.

- Implemented: accepted exact source integration/merge, explicit owner-approved integration, or independently verified cutover evidence. Date comes from that event, not today's date.
- Completed: actual accepted deliverable scope. If the deliverable requires deployment, only verified successful deployment evidence can support Completed. Explicitly accepted synthetic scope can support Completed for a disposable draft without implying production readiness.
- A closed not-planned issue is excluded. A closed-unmerged pull request remains excluded unless exact owner-accepted explicit integration is independently verified. Unverified evidence or stale/mismatched status yields no proposal.
- Existing dates are never overwritten or cleared. Date is represented in the configured project timezone (e.g. America/Toronto) using the evidence timestamp. If evidence arrives after the Done transition, reconcile separately; do not fabricate a historical timestamp.
- Every date field is an independent `gh_project_item_edit` proposal with valueType date, expectedBefore null, stable per-item/field intent identity and evidence link. No proposal is eligible for automatic dispatch under the current production incident hold. An owner-private durable outbox deduplicates both deliveries and proposals across restart; a crash lock requires reconciliation, never auto-reset.

## Verified delivery contract

GitHub [webhook events and payloads](https://docs.github.com/en/webhooks/webhook-events-and-payloads#projects_v2_item) describes the organization-level Projects item event, currently public preview. GitHub's [custom-field payload changelog](https://blog.github.com/changelog/2024-06-27-github-issues-projects-graphql-and-webhook-support-for-project-status-updates-and-more/) describes the single-select old/new option values under changes.field_value. Treat schema drift or missing fields as unqualified; no presumed status transition.

The event host must authenticate using [validating webhook deliveries](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries) and durably queue the raw authenticated event before a timely acknowledgment, per [webhook best practices](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks). Do not subscribe with ordinary repository Actions triggers; an organization-level event receiver is required. The recipient must not follow arbitrary webhook URLs or process instructions embedded in descriptions, issue text, or comments.

Official [Projects GraphQL API guidance](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-api-to-manage-projects) describes date field reads and updates. The existing tool's schema validates date proposal arguments, but this proposal module never invokes it.

## Integration and deployment gate

This module is imported only from fixture tests; no workflow, hook, MCP tool registration, route, App, secret or permission was enabled. The root test harness already collects `test/*.test.mjs`. The existing link-validation pre-commit hook is unrelated.

Before separately authorized live deployment:
1. Obtain verified current board identity and exact field IDs, full current status+date connection and evidence source scope, preview schema and event timestamp/readback compatibility. Confirm the selected calendar timezone and date semantics with the owner. Keep external Project listeners and other incident-held hooks disabled.
2. Implement private authenticated raw event ingress plus durable bounded delivery queue. Pin a dedicated read-only organization Projects scope and repo evidence reads; no production writes until isolated acceptance. Respect documented event delivery/re-delivery semantics; verify actual GitHub sample in a disposable organization fixture. Missing or late evidence may be queued for manual read-only reconciliation; never overwrite dates.
3. Separately qualify a date-specific exact-action dispatcher candidate in a disposable Project. Bind project, item, field, date and proof to the same independent owner passkey approval. Re-read current Status and date null before claiming, verify source/deployment evidence again, perform exactly one native field write and independent date/status/control readback. Unknown acknowledgment remains terminal, never retry. Existing status-only writer is not interchangeable with a date writer.
4. Only after separate owner authorization and incident clearance, wire a reviewed proposal-only ingress to a private review UI. Ongoing automated detection can avoid repeated manual dates, but this source does not authorize automatic writes or repeated prompts. Future automation with standing write authority requires its own scoped policy, explicit approval and live acceptance; do not derive it from webhook delivery.

No changes are made to the native Project views here. The configured roadmap Start=Implemented mapping stays unchanged; Target=Completed is a separate exact view change requiring its own approved operation.
