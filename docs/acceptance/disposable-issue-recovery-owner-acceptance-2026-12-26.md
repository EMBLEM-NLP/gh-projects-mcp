# Disposable issue preparation quarantine — owner-local recovery acceptance

**Date:** 2026-12-26 UTC. **Scope:** recovery of an isolated, unclaimed disposable issue-creation preparation quarantine; no native issue creation or other GitHub write. This is a sanitized observation of the private recovery exercise, not a deployment, release, authorization, or new live operation qualification.

## Observed recovery outcome

The original preparation was quarantined and its audit expired without an exact issue intent claim. The historical quarantine and seven previously verified isolated intent records were retained. Recovery did not reopen the old review, extend its expiration, delete the quarantine, reset an intent, or grant permission to create an issue.

Between 19:43 and 19:44 UTC, two distinct owner-local passkey decisions were independently verified in separate sequential review sessions:

1. Attestation of independently corroborated legacy facts, explicitly not an assertion of the unavailable authenticated historical process identity.
2. Authorization of one exact append-only recovery record after a fresh recovery-specific audit and verification of the legacy-facts attestation.

Four independent native inventory observations corroborated the recovery conditions. One append-only recovery record was independently confirmed. The original quarantine and prior verified records remained intact, the exact issue-creation intent remained absent, and no GitHub mutation was made. Temporary owner-only review routes were stopped after verification. Historical evidence was preserved separately from the new recovery record; neither an earlier process identity nor a missing historical stop receipt was reconstructed.

## Timing and guard evidence

The private recovery implementation preserved the original 180-second approval window and the 120-second inventory bound. Persistent read-only workers and deterministic parallel shards reduced repeated startup overhead; every guard retained full source-hash verification rather than relying on a cached or partial result. All 291 source guards and 50 guarded native calls were retained. The final source pin covered 2,062 files. Timeout, source tampering, incomplete inventory, or inconsistent results remained fail-closed rather than allowing continuation on partial evidence.

| Measured step | Seconds |
| --- | ---: |
| Initial native inventory pair | 83.131 |
| Optimized native inventory pair | 55.535 |
| Final native inventory pair | 30.662 |
| Final estimated approval budget | 121.986 |
| Unchanged approval limit | 180.000 |

The final estimate was within the original approval limit; it is an estimate from measured private reads, not an extension of the limit or a guarantee of later approval timing.

The applicable local regression scope passed 536 checks. Five unrelated pre-existing baseline conversion failures were excluded and are not silently counted as successes; this is not a claim that the entire suite passed. This private execution evidence is distinct from hosted synthetic workflow results and does not assert that the recovery implementation was deployed from the public draft branch.

## Qualification boundary

Narrow live coverage remains **29 of 61**: 21 protected read routes and eight exact live owner operation types. The recovery was a local authorization/evidence action, not a new GitHub operation type. Issue creation remains unqualified live; 31 write routes and one private export still require qualification. The next disposable issue creation requires a separate, fresh, independently verified scope audit, exact operation review, and owner decision. An expired recovery audit or consumed recovery decision cannot authorize it. No production permission, client parity, or deployment claim follows from recovery.

The public evidence deliberately omits private resource identifiers, links, host information, approval payloads, credentials, source-hash values and journal keys.
