import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fixtureFor, syntheticOutbox } from '../pilots/mobile-approval/swarm-fixtures/project-outcome.mjs';

const received = '2026-01-01T00:00:10.000Z';
const feed = (accept, {receipt,readback}, time=received) => accept(receipt,readback,time);

test('offline gh-projects hooks CLI describes the disabled envelope', () => {
  const catalog = JSON.parse(execFileSync(process.execPath,['scripts/projects.mjs','hooks'],{env:{}}));
  assert.equal(catalog.subscriptionsEnabled,false);
  assert.equal(catalog.mutationAuthority,'none');
  const e = feed(syntheticOutbox(),fixtureFor('issue-created'));
  assert.equal(e.version,catalog.eventEnvelope.version);
  assert.deepEqual(catalog.eventEnvelope.required.filter(k => !Object.hasOwn(e,k)),[]);
  assert.ok(catalog.eventKinds.find(x => x.kind === e.kind).sources.includes(e.source));
  assert.equal(e.data.syntheticOnly,true);
  assert.equal(e.data.schema,'gh-projects.outcome.v1');
  assert.equal(e.proof.verification,'synthetic-only');
  assert.doesNotMatch(JSON.stringify(e),/DECISION_|approved|token|title|body|https:|assertion/i);
});

test('verified absence and a later verified membership remain distinct', () => {
  const accept = syntheticOutbox();
  const a = feed(accept,fixtureFor('issue-created'));
  const b = feed(accept,fixtureFor('issue-added'));
  assert.equal(a.subject.id,b.subject.id);
  assert.deepEqual([a.data.membership,a.data.projectItemId],['absent',null]);
  assert.deepEqual([b.data.membership,b.data.projectItemId],['present','PVTI_ISSUE']);
  assert.notEqual(a.dedupKey,b.dedupKey);
  assert.notEqual(a.subject.headSha,b.subject.headSha);
});

test('draft PR is repository backed, never a Project draft issue', () => {
  const e=feed(syntheticOutbox(),fixtureFor('draft-pr-added'));
  assert.equal(e.subject.type,'PullRequest');
  assert.equal(e.data.draftPR,true);
  assert.equal(e.scope.repositoryId,'R_FIXTURE');
  assert.equal(e.data.projectItemId,'PVTI_PR');
});

test('same outcome from PR wake, agent and recovery is one key independent of arrival', () => {
  const accept=syntheticOutbox(), f=fixtureFor('draft-pr-added');
  const first=feed(accept,f);
  const later='2026-01-01T00:00:40.000Z';
  assert.equal(feed(accept,f,later),null);
  assert.equal(feed(accept,f),null);
  assert.equal(feed(syntheticOutbox(),f,later).dedupKey,first.dedupKey);
  f.receipt.subject.headSha='e'.repeat(40);
  assert.throws(()=>feed(accept,f));
});

test('late verified creation cannot regress known membership',()=>{
  const accept=syntheticOutbox();
  feed(accept,fixtureFor('issue-added'));
  assert.throws(()=>feed(accept,fixtureFor('issue-created')));
});

for(const [name,change] of Object.entries({
  owner:r=>r.scope.ownerId='O_OTHER', login:r=>r.scope.ownerLogin='OTHER',
  repository:r=>r.scope.repositoryId='R_OTHER', project:r=>r.scope.projectId='PVT_OTHER',
  projectNumber:r=>r.scope.projectNumber++, number:r=>r.number++,
  content:r=>r.subject.id='I_OTHER', revision:r=>r.subject.headSha='abc',
  draft:r=>r.subject.type='DraftIssue', approval:r=>r.approved=true,
  hook:r=>r.source='github-webhook', operation:r=>r.operation='gh_issue_close',
  denial:r=>r.proof.decisionCode='DECISION_DENIED', expired:r=>r.proof.decisionCode='expired',
  uncertain:r=>r.proof.intentState='uncertain', unfinished:r=>r.proof.intentState='claimed',
  journal:r=>r.proof.journalVerifiedAfter++, drift:r=>r.proof.controlAfterDigest='b'.repeat(64),
  unbound:r=>r.proof.intentKey='d'.repeat(64), scope:r=>r.scopeFingerprint='c'.repeat(64),
  missing:(_,b)=>delete b.matchingItemIds, partial:(_,b)=>b.complete=false,
  duplicate:(_,b)=>b.matchingItemIds.push('PVTI_ISSUE'),
  mismatch:(_,b)=>b.matchingItemIds=['PVTI_OTHER'], stale:(_,b)=>b.subject.headSha='a'.repeat(40),
  injected:r=>r.body='untrusted'
}))test('quarantine '+name+' without consuming legitimate receipt',()=>{
  const accept=syntheticOutbox(), f=fixtureFor('issue-added');
  change(f.receipt,f.readback);
  assert.throws(()=>feed(accept,f));
  assert.ok(feed(accept,fixtureFor('issue-added')));
});

test('fail closed on unsupported kinds, raw notifications, stale or inverted timestamps',()=>{
  assert.throws(()=>fixtureFor('unregistered'));
  assert.throws(()=>syntheticOutbox()({action:'synchronize'}));
  for(const t of ['2026-01-01T00:00:01.000Z','2026-01-01T00:03:00.000Z','bad']){
    assert.throws(()=>feed(syntheticOutbox(),fixtureFor('issue-added'),t));
  }
});

test('restart rebuilds the bounded prefix and rejects corrupt or duplicate history',()=>{
  const accept=syntheticOutbox();
  const initial=feed(accept,fixtureFor('issue-created'));
  const restored=syntheticOutbox(JSON.parse(JSON.stringify([initial])));
  assert.equal(feed(restored,fixtureFor('issue-created')),null);
  const second=feed(restored,fixtureFor('issue-added'));
  assert.equal(feed(syntheticOutbox([initial,second]),fixtureFor('issue-added')),null);
  assert.throws(()=>syntheticOutbox([initial,initial]));
  assert.throws(()=>syntheticOutbox([second,initial]));
  assert.throws(()=>syntheticOutbox([{...initial,dedupKey:'0'.repeat(64)}]));
});
