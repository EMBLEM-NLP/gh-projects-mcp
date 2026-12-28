# Independent review request for @jamesbond379

**From Romar · EMBLEM NLP · 28 December 2026**  
**Scope** — Read-only review of [GH Projects MCP, draft PR #138 — Candidate: fail-closed exact-action write approval gate](https://github.com/EMBLEM-NLP/gh-projects-mcp/pull/138)  
**Current disposition** — HOLD · UNSIGNED · no release or write authority

Hi [@jamesbond379](https://github.com/jamesbond379),

Would you be willing to give an independent opinion on whether our internal GitHub Projects connector is ready for formal release review? I need your judgment about the evidence, especially where it falls short. You can decline, limit the scope or say that you need more information.

**A short private reply is enough for the first step.** Please tell me whether you control your own GitHub account and its recovery, whether you can make an independent decision, and whether any conflict limits your review. A role description is enough. Please keep personal recovery details private.

You can skip to the short reply in section 5 if you are deciding whether to help. Your existing read access is sufficient for the linked source. You can use your own browser and device. No Terminal, software installation, Apple device, new organization membership or signing setup is required. Please do not request access to any private qualification Project or submit a GitHub approval for this request.

## 1. What you are being asked to decide

The connector exposes 61 operations. The [historical qualification register](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/docs/acceptance/qualification-matrix-38869f5.md#L7-L14) records **30 distinct operation types** demonstrated under earlier, narrow conditions. These comprise 21 protected reads and nine owner-authorized actions. The remaining 31 comprise 30 writes and one private export.

The [shipping policy in this draft](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/lib/shipped-read-policy.mjs#L8-L50) permits 21 reads when its contract is valid. It blocks 40 other operations, including previously demonstrated writes. If the contract is unavailable or altered, all 61 must remain blocked. This is a source review. No inspection of the deployed service is requested.

Please consider two questions.

1. **Does this revision keep the current restrictions intact?** Look for places where a caller, an earlier approval, a changed target or an uncertain response could lead to an unintended action.
2. **What evidence would you require before considering one narrowly scoped capability?** The example is adding one ordinary table view to an isolated qualification Project. Every other operation stays outside this proposal.

The [routine-operation limit](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/docs/exact-write-gate-candidate.md#L3-L7) sets a ceiling of seven eligible names. The single-view example is narrower. A partial review is useful. State precisely what you reviewed and leave any unexamined capabilities unverified.

## 2. How to review from your browser

| Step | Open | What to check |
|---|---|---|
| 1 | [Pinned candidate source](https://github.com/EMBLEM-NLP/gh-projects-mcp/tree/c09ebfdfd2240b3f0100f2640e2669e627124278) and [PR #138 — Candidate: fail-closed exact-action write approval gate, files changed](https://github.com/EMBLEM-NLP/gh-projects-mcp/pull/138/files) | Check the full commit below. The PR can move. If it has changed, use the pinned source and state which revision you reviewed. |
| 2 | [Human reviewer requirements](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/docs/acceptance/independent-release-reviewer-brief.md#L33-L57) | Use the role and decision requirements. Its opening list references earlier code, so use the revision and inventory records in this handoff for this review. |
| 3 | [Shipped read restrictions](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/lib/shipped-read-policy.mjs#L17-L50) and [HTTP request identity](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/lib/http-transport.mjs#L204-L222) | Confirm that missing policy blocks access and a GitHub bearer token alone establishes no verified human caller. The HTTP code records `identityVerified: false`. |
| 4 | [Exact-action requirements](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/docs/exact-write-gate-candidate.md#L3-L13) and [challenge creation](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/lib/exact-write-gate.mjs#L48-L88) | Check that the action, normalized arguments, caller, audience, scope and deadline are bound. A pending challenge held in process memory alone cannot establish durable replay protection across restarts. |
| 5 | [Ordinary table-view constraints](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/pilots/mobile-approval/view-create-plan.mjs#L28-L55) and [admission, tab order and final send checks](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/pilots/mobile-approval/audited-view-create-host.mjs#L80-L125) | Trace which checks are implemented and which require a trusted host to supply evidence. A callback name does not prove the source of its evidence. |
| 6 | [Artifact and rollback requirements](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/docs/acceptance/unsigned-release-evidence.md#L25-L41) and [image collection workflow](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/.github/workflows/draft-image-evidence.yml#L8-L52) | Compare build source, collector and artifact identity. Record any evidence you cannot inspect. |

### Exact review target

| Reference | Value |
|---|---|
| Repository | [EMBLEM-NLP/gh-projects-mcp](https://github.com/EMBLEM-NLP/gh-projects-mcp) |
| Draft source commit | [`c09ebfdfd2240b3f0100f2640e2669e627124278`](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/c09ebfdfd2240b3f0100f2640e2669e627124278) |
| Draft source tree | `49989ac3d137a88c030299c54f969eb0503a5465` |
| Base commit at handoff | [`de67b82a881043a00cab93cd41957ba8cd982c44`](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/de67b82a881043a00cab93cd41957ba8cd982c44) |
| Image build source used by both evidence runs | [`85852350e1bc536641d0df583fbad18765039803`](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/85852350e1bc536641d0df583fbad18765039803) |
| Image build source tree | `b2b41ecda790d9561c108c6985fface64a1110a6` |

At handoff, GitHub reported successful runs for [CI](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52191286438), [Mobile approval pilot](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52191286468), [Hosted MCP container smoke](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52191286561), [Code Mode 61 synthetic acceptance](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52191286475) and [pinned image evidence](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52191286451). These results support source and fixture checks. They do not establish a live owner decision or identify a deployed artifact.

### How to distinguish the two image inventories

The [workflow’s source selection](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/.github/workflows/draft-image-evidence.yml#L15-L30) checks out the collector and build source separately. The two ZIPs below have the same display name. Match the **artifact ID** before referring to either digest.

| Evidence | Earlier retained inventory | Draft-head inventory |
|---|---|---|
| Collector | [3793fb33](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/3793fb332a7729bb39d490e535ffdfe92476453e) | [c09ebfdf](https://github.com/EMBLEM-NLP/gh-projects-mcp/commit/c09ebfdfd2240b3f0100f2640e2669e627124278) |
| Run | [52187520034](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52187520034) | [52191286451](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52191286451) |
| Artifact | [18006513090](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52187520034/artifacts/18006513090) | [18009006262](https://github.com/EMBLEM-NLP/gh-projects-mcp/actions/runs/52191286451/artifacts/18009006262) |
| ZIP size | 504,785 bytes | 504,740 bytes |
| ZIP SHA-256 | `2a88cffcd2bcb8ee707e1b4719c5bf8df1644429f757c8be179fe4fcd39e9f1e` | `2dca37c7abbc2b9a7f4cb48b37f7528f45c2bedd0bb0a901f6864e2e82423761` |
| Hosted expiry, UTC | 3 Jan 2027, 23:22:58 | 3 Jan 2027, 23:56:46 |
| Verification available to Romar | ZIP bytes and five members previously checked | GitHub metadata checked. Independent ZIP-byte verification remains open. |

The earlier archive contains an inventory, application and operating-system component lists, an image manifest and an unsigned receipt. The inventory identified 100 application components and 88 operating-system components. Neither a component list nor a ZIP digest demonstrates that an installed image matches a reviewed build. The earlier archive lacks the runnable layers. The differing ZIP hashes alone do not tell us which contents differ.

You do not need to download or execute anything. If evidence has expired or is inaccessible, record **UNKNOWN** and request a sanitized replacement. Distinguish a digest you read on GitHub from one you independently computed. The earlier image-index attestation lookup returned HTTP 404. Its signing status remains unresolved.

## 3. Questions for the proposed first capability

For each question, mark **PASS**, **FAIL** or **UNKNOWN**. Include a source link or explain what you would need to decide. A missing control or a provider that you cannot verify should stay visible.

- **Identity.** Can the connector only propose an action? Can the trusted local host distinguish the enrolled owner from a caller that supplies a name, account role or bearer token?
- **Exact scope.** Would the owner see one private qualification Project, one new table view, its exact title and exactly two ordered columns? Are extra views, sorting, grouping, filtering, pruning and changes to existing tabs excluded?
- **Fresh state.** Are the existing tab order, item order, fields and workflow effects checked again? Are the expected Implemented and Completed DATE fields identified exactly and unused? The original trusted historical DATE verifier is unavailable. A present-day observation alone cannot authenticate an old receipt.
- **Approval and refusal.** Can a genuine owner decision be verified for this exact request before the original deadline? Do denial, expiry, changed inputs and unavailable evidence stop the action?
- **Single use.** Can simultaneous processes or a restart cause a second send? An uncertain outcome must stay consumed. Recovery must inspect the resulting state without repeating the operation.
- **Independent readback.** Would separate observations prove exactly one new view was appended and the prior views, items and fields were preserved? An acknowledgement alone is insufficient.
- **Release and rollback.** Can an independent party verify the exact runnable bytes, origin, distributor, expiry, revocation and rollback target? Does an unexpected build or policy change restore the safe read-only state?

The owner-local passkey implementation is an isolated proposal. It has separate local evidence and is outside the pinned public review target. Please mark its real enrollment, Safari interaction, durable storage and live readback unknown unless separately demonstrated through an approved review process.

For client coverage, keep Dot, ChatGPT, Local Codex and Managed Codex Cloud separate. The [client and host requirements](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/docs/acceptance/independent-release-reviewer-brief.md#L35-L38) also call out Windows/Edge for the browser-only workflow, and private export has separate protections. You do not need to install or operate any of these clients. Record the evidence you actually saw.

## 4. Where your role ends

| Role | Responsibility |
|---|---|
| **You, if willing** | Personally stand behind a written technical recommendation and identify exclusions or conflicts. An assistant may help inspect public evidence. You make the decision. |
| **Independent release distributor and verifier** | Under a separately accepted policy, authenticate the exact artifact and decision, verify custody, guard against substitution and enforce revocation and rollback. No one is being enrolled in this role here. |
| **Romar, owner** | Retain personal control of the owner passkey and decide each exact operation separately. A release recommendation cannot authorize a board change. |
| **Special Project creation** | [Additional custody and session requirements](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/docs/acceptance/independent-release-reviewer-brief.md#L35-L37) apply. Creating a Project and adding a view to an existing Project are different actions. This review grants neither. |

A future GitHub-only process could use [required reviewers and self-review prevention](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#required-reviewers) in an independently governed environment with [deployment creation disabled](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/control-deployments#using-environments-without-deployments). This is a proposal. No such review job is configured for this request. [GitHub review history](https://docs.github.com/en/rest/actions/workflow-runs#get-the-review-history-for-a-workflow-run) records an account decision, and [GitHub supports API-based approvals](https://docs.github.com/en/rest/actions/workflow-runs#review-pending-deployments-for-a-workflow-run). We still need evidence of human action and proof that the exact review applies to the exact artifact. [Build attestations](https://docs.github.com/en/actions/concepts/security/artifact-attestations) alone do not supply that judgment.

**Please keep this review private.** Do not request admin access, install tools, paste commands, approve a deployment, sign an artifact, change a setting or perform a live Project action. Never send a password, passkey, token, recovery code, key, challenge, private receipt or private Project data. If asked for any of these, stop and tell Romar.

## 5. Reply privately to Romar

### Short reply if you are deciding whether to help

> I am willing / willing with limits / unavailable to review this candidate.  
> Independent control of my account and recovery — yes / no / uncertain.  
> Conflicts or limits I need to disclose — [brief description, no secrets].  
> I can review [scope]. I would need [missing evidence].

### Review reply if you have examined the evidence

```text
Reviewer and role — [your own words]
Review date and revision — [date, full commit SHA]
Independence and conflicts — [confirm or explain limitations]
Scope personally reviewed — [source, runs, inventories or specific controls]
Evidence actually verified — [links and how each was checked]
Evidence I could not verify — [missing or inaccessible items]
Identity and owner decision — [PASS / FAIL / UNKNOWN, reason]
Target scope and collateral effects — [PASS / FAIL / UNKNOWN, reason]
Expiry, replay and uncertain outcomes — [PASS / FAIL / UNKNOWN, reason]
Artifact, custody and rollback — [PASS / FAIL / UNKNOWN, reason]
Live qualification and client coverage — [verified scope and gaps]
Recommendation — [choose one verdict below]
Changes or proof required before reconsideration — [specific list]
```

| Verdict | When to use it |
|---|---|
| **HOLD** | Required evidence or trust is unavailable. Identify the missing proof. |
| **REQUEST_CHANGES** | You found a specific defect. Describe the problem and the result you expect after correction. |
| **READY_FOR_FORMAL_RELEASE_REVIEW** | You can support advancing the exact candidate to a separate formal review under the [governing criteria](https://github.com/EMBLEM-NLP/gh-projects-mcp/blob/c09ebfdfd2240b3f0100f2640e2669e627124278/docs/acceptance/independent-release-reviewer-brief.md#L40-L57). This recommendation carries no signing or deployment authority. |

If your review covers only part of the candidate, report the findings and exclusions. The release remains on HOLD while mandatory evidence is unresolved. A clear account of what you could not verify is valuable.

Thank you,  
Romar
