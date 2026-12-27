// Synthetic-only contract. No subscriptions, transport, credentials or write adapters.
import { isDeepStrictEqual as same } from 'node:util';
import { hookCatalog } from '../../../lib/skill-workflow-catalog.mjs';
import { auditOwnerReceipt, digest } from './codex-acceptance/receipt-audit.mjs';

const catalog = hookCatalog();
const source = 'owner-approval-service';
const kind = 'approval.review.terminal';
const schema = 'gh-projects.outcome.v1';
const scope = Object.freeze({ ownerLogin: 'SYNTHETIC-ORG', ownerId: 'O_FIXTURE',
  repositoryId: 'R_FIXTURE', projectId: 'PVT_FIXTURE', projectNumber: 9001 });
const cases = new Map([
  ['issue-created', ['gh_issue_create', 'Issue', 'I_FIXTURE', 701, null, 1]],
  ['issue-added', ['gh_project_item_add', 'Issue', 'I_FIXTURE', 701, 'PVTI_ISSUE', 2]],
  ['draft-pr-added', ['gh_project_item_add', 'PullRequest', 'PR_FIXTURE', 702, 'PVTI_PR', 3]]
]);
const at = n => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();
function requireProof(ok) {
  if (!ok) throw Error('Quarantine synthetic outcome');
}

// Fixed independent fixture catalog, never populated from an incoming notification.
// For issues headSha is the associated agent revision, not an issue property.
export function fixtureFor(review) {
  requireProof(cases.has(review));
  const [operation, type, id, number, item, n] = cases.get(review);
  const subject = { type, id, headSha: String(n).repeat(40), url: null };
  const action = { operation, scope, subject, number, draftPR: type === 'PullRequest' };
  const readback = { ...action, complete: true, matchingItemIds: item ? [item] : [],
    observedAt: at(n+1) };
  const intentKey = digest(action), post = digest(readback), control = digest(scope);
  const proof = { proposalDigest: intentKey, verifiedReviewDigest: intentKey, intentKey,
    readbackBeforeDigest: digest(['before', action]), expectedPostDigest: post,
    readbackAfterDigest: post, controlBeforeDigest: control, controlAfterDigest: control,
    journalVerifiedBefore: n-1, journalVerifiedAfter: n,
    journalUncertainBefore: 0, journalUncertainAfter: 0, readbackIndependent: true,
    decisionCode: 'DECISION_EXECUTED', intentState: 'verified' };
  const receipt = { syntheticOnly: true, source, review, occurredAt: at(n),
    scopeFingerprint: control, proof, ...action };
  return { receipt: structuredClone(receipt), readback: structuredClone(readback) };
}

// One offline batch models a private idempotent outbox. Rebuild from the
// trusted prefix on replay. No shared, durable or live storage is opened.
export function syntheticOutbox(prefix = []) {
  requireProof(catalog.status === 'proposal-only' && catalog.eventEnvelope.version === '1' &&
    catalog.eventKinds.some(e => e.kind === kind && e.sources.includes(source)));
  const deliveries = new Map(), latest = new Map();
  function accept(receipt, readback, receivedAt) {
    const expected = fixtureFor(receipt?.review);
    const audit = auditOwnerReceipt(receipt.proof);
    requireProof(audit.normalizedReceiptConsistent && audit.intentState === 'verified' &&
      audit.verifiedDelta === 1 && same(receipt, expected.receipt) &&
      same(readback, expected.readback) && readback.complete === true &&
      digest(readback) === audit.readbackAfterDigest);
    const { review, occurredAt, operation, subject, number, draftPR } = expected.receipt;
    const verifiedAt = expected.readback.observedAt;
    const ms = Date.parse(receivedAt);
    requireProof(Number.isFinite(ms) && new Date(ms).toISOString() === receivedAt &&
      ms >= Date.parse(verifiedAt) && ms - Date.parse(occurredAt) <= 60000);
    const sourceDeliveryId = review;
    const dedupKey = digest([source, review, kind, scope, expected.receipt.proof.intentKey, subject.headSha]);
    const fingerprint = digest(expected.receipt);
    if (deliveries.has(review)) {
      requireProof(deliveries.get(review) === fingerprint);
      return null;
    }
    const entity = digest([scope, subject.type, subject.id]);
    requireProof(!latest.has(entity) || latest.get(entity) < occurredAt);
    const projectItemId = expected.readback.matchingItemIds[0] ?? null;
    const event = { version: '1', source, sourceDeliveryId, kind, occurredAt, receivedAt,
      scope, subject, dedupKey,
      proof: { verification: 'synthetic-only', sourceReference: fingerprint,
        readbackReference: audit.readbackAfterDigest, verifiedAt },
      data: { schema, syntheticOnly: true, operation, result: 'verified', number,
        draftPR, projectItemId, membership: projectItemId === null ? 'absent' : 'present' } };
    requireProof(catalog.eventEnvelope.required.every(k => Object.hasOwn(event,k)));
    deliveries.set(review, fingerprint);
    latest.set(entity, occurredAt);
    return event;
  }
  // Restore only the bounded, trusted prefix of already emitted fixture events.
  // Recompute every envelope. A corrupt, stale or duplicate prefix must stop replay.
  requireProof(Array.isArray(prefix) && prefix.length <= cases.size);
  for (const event of prefix) {
    const { receipt, readback } = fixtureFor(event?.sourceDeliveryId);
    requireProof(same(event, accept(receipt, readback, event.receivedAt)));
  }
  return accept;
}
