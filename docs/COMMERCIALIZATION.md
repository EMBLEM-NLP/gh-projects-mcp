# Commercial pilot: hosted GitHub Projects infrastructure

**Status: proposed prices and offline reference implementation, not a live commercial service.**
New EMBLEM-owned material is all rights reserved; prior licensed revisions retain the terms applicable to them. See [LICENSE](../LICENSE).
Do not relicense already distributed code, restrict existing GitHub rights, or
interpret a purchased plan as approval to mutate a GitHub resource.

## Revenue model

Sell optional managed hosting, predictable throughput, reliability, operational
support and enterprise deployment. The GitHub token must still belong to the
request's authenticated caller; billing identity and GitHub identity are distinct.
The benchmark is [Context.dev pricing](https://www.context.dev/pricing), a
volume-based infrastructure offering; the numbers below are independent EMBLEM
pilot assumptions to validate with customer interviews and cost measurements.

| Proposed hosted plan | USD/month | Monthly credits | Per 1,000 excess credits | Proposed concurrent requests |
|---|---:|---:|---:|---:|
| Community evaluation | 0 | 1,000 | Hard limit | 2 |
| Developer | 19 | 10,000 | 3 | 10 |
| Professional | 89 | 100,000 | 2 | 50 |
| Growth | 249 | 500,000 | 1.50 | 100 |
| Scale | 499 | 1,000,000 | 1 | 250 |
| Enterprise | Custom | Contracted | Contracted | Contracted |

Annual subscription prepayment is ten monthly fees; monthly credit allowance
resets, and excess blocks are billed separately only if explicitly enabled.
Partial excess blocks round up. Until metering and contractual billing are
implemented, all credits and concurrency values are illustrative, not enforced.
Self-hosted execution has no EMBLEM usage charges. GitHub's own limits and terms
still apply. No paid feature alters the required confirmation semantics.

Example monthly cohort of 100 Professional workspaces at 100,000 credits each:
$8,900 gross MRR; $1,780 assumed 20% marketplace fee; $2,000 hypothetical
infrastructure cost at $0.20 per thousand credits; $5,120 contribution before
payment fees, taxes, third-party charges, support, labor, refunds and churn.
This is a scenario, not forecast revenue or actual cost evidence.

## Run locally

```sh
npm ci
npm run commercial:preview
# Open http://127.0.0.1:8080 (loopback-only planning UI).
node scripts/projects.mjs pricing
printf '%s' '{"planId":"professional","credits":100000}' | node scripts/projects.mjs quote
printf '%s' '{"credits":20000,"allowOverage":true}' | node scripts/projects.mjs recommend
printf '%s' '{"planId":"professional","customers":100,"creditsPerCustomer":100000,"channelBasisPoints":2000,"costPerThousandCents":20}' | node scripts/projects.mjs revenue
```

The pricing module is [`commercial/pricing.mjs`](../commercial/pricing.mjs).
The preview is a hybrid of clean product pricing and a distinct command-feedback
panel. It uses the same quote engine and has no checkout or GitHub connection.
The calculator checks only volume and costs, not throughput or feature fit.

## Tool modalities

| Surface | Current evidence / status |
|---|---|
| MCP stdio and Streamable HTTP | Existing common server factory; 61 registered tools |
| Codex and Claude plugin | Existing manifests and parity gate |
| JavaScript SDK | Public package root, stdio and HTTP clients, exact live-schema gate |
| CLI | Installed `gh-projects` command, catalog/describe/call plus pricing commands |
| Agent Skill | Existing skill and agent assets |
| Cloudflare Code Mode | Existing isolated fixture pilot; production scope unverified |
| REST API / OpenAPI | Planned adapter; do not bypass MCP policy or reuse unsafely scoped tokens |
| Python/Rust SDKs and native Rust CLI | Planned generated/typed interfaces, same semantics and parity tests |
| Hosted customer portal | Preview only; identity and billing backend still needed |
| GitHub App / Marketplace / MCPize | Planned packaging and onboarding; approval and terms unverified |
| ChatGPT, Dot and other clients | Remote protocol support; independently verify connector-specific exposure and policy |

```js
import { connectProjects } from 'gh-projects-mcp';
const client = await connectProjects();
try {
  console.log(await client.list());
  console.log(await client.call('gh_resource_links', {
    resources: [{ kind: 'repo', owner: 'EMBLEM-NLP', repo: 'gh-projects-mcp' }]
  }));
} finally { await client.close(); }
```

Use `node scripts/projects.mjs tools` for the committed (offline) catalog;
`describe TOOL` shows schema and access policy. `call TOOL` reads the argument
object from stdin (not command-line secrets). Set `GH_PROJECTS_MCP_URL` and
`GH_PROJECTS_MCP_TOKEN` in the environment to connect to an existing remote
server. Remote URLs require HTTPS, except loopback HTTP. The bearer is the
existing transport's GitHub credential, **not a payment token**. No public
hosting is provisioned. Restricted/older remote contracts intentionally fail
closed; use their own approved client until a compatible scoped contract is
specified. The SDK validates all live names, input/output schemas, descriptions
and approval metadata; it does not establish actual GitHub authorization.

The SDK requires a caller-supplied exact-call approval callback for every
non-read operation; CLI requires `--approve-write` for that exact invocation.
That option is an explicit operator assertion, not an interactive consent
service. It never inserts `confirm:true` or `apply:true`. Native sub-issue apply
requires the matching schema and approval of the ordered pair, while preview
remains read-only. Unknown tools or changed contracts are denied by default.
The shared server and GitHub remain authoritative; the new client is not a
security boundary for other clients. Browser-only functionality remains
unavailable on unsupported runtimes.

## Commercial release gates

1. **P0 identity** — OAuth/OIDC with a verified payer-to-workspace mapping,
   GitHub App delegated identity, least-privilege scopes, token rotation and
   revocation; no process-wide shared GitHub identity in multi-tenant hosting.
2. **P0 entitlement** — authenticated subscription/tenant state, plan changes,
   invitation and seat policy, fail-closed checks server-side, never gate the
   previously licensed self-hosted revisions through a vendor subscription.
3. **P0 metering** — durable atomic usage reservations and completion receipts,
   idempotency under retries/concurrency, credit schedule benchmarked on real
   costs, limit enforcement, refunds/failed-call policy, budgets and opt-in overage.
4. **P0 commerce** — select merchant/payment provider, sandbox checkout and
   signature-verified webhooks, out-of-order replay safety, reconciliation,
   invoices, refunds, cancellation, tax and payout eligibility. No live charges
   until owner approval and successful end-to-end sandbox acceptance.
5. **P0 hosted security** — TLS, credential isolation, rate limits, request size
   limits, sanitized logs, retention, incident and recovery testing. Review
   per-request authorization; no credentials in audit records. Test cross-tenant
   access with adversarial fixtures before production.
6. **P1 external interfaces** — REST/OpenAPI, Python and Rust clients, CLI
   packaging and parity against the canonical 61-tool contract. Preserve all
   write controls; never fake support for browser-only workflow tooling.
7. **P1 commercial UI** — original EMBLEM marketing, sign-in, setup, workspace
   dashboard, usage, billing and audit history; use the preview as a prototype
   only; do not copy vendor UI or assets. Validate keyboard/mobile and real
   purchase-to-install workflows.
8. **P1 distribution** — signed releases, SBOM, official registry, package
   publishing, MCPize/GitHub Marketplace/AI client listings, marketplace
   entitlement reconciliation and independently verified client tool inventory.
9. **P2 enterprise** — private deployments, SSO, evidence-based trust center,
   contracts/SLA, support and SOC 2 readiness; formal attestation only after an
   independent examiner and actual controls have operated.

Benchmark GitHub REST/GraphQL limits, tool latency, infrastructure cost,
paid conversion, retention and support load before fixing public prices.
The pricing catalog is a versioned proposal, not a billing ledger or a license.

### Durable metering reference (optional hosted module)

[`commercial/usage-ledger.mjs`](../commercial/usage-ledger.mjs) is a single-host
SQLite reservation/settlement implementation requiring Node 24+. It is not
imported by either MCP entry point, so the existing Node 18+ floor for local
and remote MCP remains unchanged. The dedicated ledger CI job uses Node 24.
Run `npm run commercial:ledger:test` on Node 24 to test the module.

An authenticated **internal service** must resolve the workspace and billing
month, independently authorize the exact operation, compute its canonical
SHA-256 operation digest without storing its arguments, select an estimate and
reserve credits before execution. The ledger does not authenticate arbitrary
workspace IDs; never expose its methods directly to untrusted callers.

- Configure an immutable plan snapshot and bounded credit budget for each UTC
  billing month. Above-allowance budgets require an explicit paid overage opt-in.
- Reserve transactionally; committed plus reserved usage cannot exceed budget.
  In-flight limits are workspace-wide, including reservations from prior months.
- A replay returns the existing receipt and **never** admits another execution.
  A reused key with a different month, digest or reservation amount is rejected.
- Commit measured credits up to the reservation, or release only when no billable
  operation is established. Conflicting terminal settlements fail closed.
- Unknown outcomes stay reserved across process restart. Reconcile explicitly
  before release; never auto-retry an ambiguous write or claim its success.

The database must reside in a dedicated, permission-restricted local directory;
include SQLite WAL/SHM files in the operational security and backup design. Do
not use a shared network filesystem or assume distributed replicas are safe.
This is a reference internal ledger, not production billing: no OAuth, checkout,
webhooks, pricing-to-operation schedule, invoice generation, public endpoints,
retention policy, expiry/override workflow, distributed quota service or actual
customer billing is enabled. Production integration remains gated on identity,
provider reconciliation, measured per-operation costs, monitoring and recovery.
