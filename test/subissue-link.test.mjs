import test from 'node:test';
import assert from 'node:assert/strict';
import { linkSubissue } from '../lib/subissue-link.mjs';

const pair = { parentNodeId: 'P', childNodeId: 'C' };
const apply = { ...pair, apply: true };
const scope = { writeRepos: 'different/repo, ORG/repo' };
const intendedParent = { id: 'P', number: 6 };
function fixture({ parent = null, childRepo = 'R', after = intendedParent, lost = false, readError = false } = {}) {
  const calls = [];
  let attempted = false;
  const gql = (q, ...args) => {
    assert.deepEqual(args, ['-f', 'p=P', '-f', 'c=C']);
    calls.push(q.includes('mutation') ? 'write' : 'read');
    if (q.includes('mutation')) {
      assert.equal(attempted, false, 'never retry automatically');
      assert.match(q, /replaceParent:false/);
      attempted = true;
      if (lost) throw new Error('response lost');
      return { data: { addSubIssue: { issue: { id: 'P' }, subIssue: { id: 'C', parent: { id: 'P' } } } } };
    }
    if (attempted && readError) throw new Error('temporarily unavailable');
    return { data: {
      p: { __typename: 'Issue', id: 'P', number: 6, repository: { id: 'R', nameWithOwner: 'org/repo' } },
      c: { __typename: 'Issue', id: 'C', number: 1, repository: { id: childRepo }, parent: attempted ? after : parent },
    } };
  };
  return { gql, calls };
}

test('preview is read-only and reports the exact pair', () => {
  const { gql, calls } = fixture();
  assert.deepEqual(linkSubissue(gql, pair), { repository: 'org/repo', parentNumber: 6, childNumber: 1, status: 'would_link' });
  assert.deepEqual(calls, ['read']);
});
test('apply is disabled without a valid exact configured repository', () => {
  for (const writeRepos of [undefined, '', 'org/*', 'org/repo-other', 'org/repo,', 'org/repo,org/..']) {
    const { gql, calls } = fixture();
    assert.throws(() => linkSubissue(gql, apply, { writeRepos }), /No write was sent/);
    assert.deepEqual(calls, ['read']);
  }
});
test('apply independently reads back the relationship and returns a receipt', () => {
  const { gql, calls } = fixture();
  const result = linkSubissue(gql, apply, scope);
  assert.equal(result.status, 'linked');
  assert.deepEqual(result.receipt, { relationshipVerified: true, mutationAcknowledged: true });
  assert.deepEqual(calls, ['read', 'write', 'read']);
});
test('lost mutation response is resolved by readback and never retried', () => {
  const { gql, calls } = fixture({ lost: true });
  const result = linkSubissue(gql, apply, scope);
  assert.equal(result.status, 'linked');
  assert.deepEqual(result.receipt, { relationshipVerified: true, mutationAcknowledged: false });
  assert.equal(Object.hasOwn(result, 'addSubIssue'), false);
  assert.deepEqual(calls, ['read', 'write', 'read']);
});
test('an acknowledgement without matching independent readback does not report success', () => {
  for (const outcome of [{ after: null }, { after: { id: 'OTHER' } }, { readError: true }]) {
    const { gql, calls } = fixture(outcome);
    assert.throws(() => linkSubissue(gql, apply, scope), /Preview the pair/);
    assert.deepEqual(calls, ['read', 'write', 'read']);
  }
});
test('replay and conflicting parent never send a mutation', () => {
  for (const [id, status] of [['P', 'already_linked'], ['OTHER', 'conflict']]) {
    const { gql, calls } = fixture({ parent: { id, number: 42, repository: { nameWithOwner: 'org/repo' } } });
    assert.equal(linkSubissue(gql, apply, scope).status, status);
    assert.deepEqual(calls, ['read']);
  }
});
test('cross-repo, self-link, invalid apply and missing nodes fail closed', () => {
  const { gql, calls } = fixture({ childRepo: 'OUTSIDE' });
  assert.throws(() => linkSubissue(gql, apply, scope), /same repository/);
  assert.throws(() => linkSubissue(gql, { parentNodeId: 'P', childNodeId: 'P', apply: true }, scope), /own sub-issue/);
  assert.throws(() => linkSubissue(gql, { ...pair, apply: 'true' }, scope), /boolean/);
  assert.deepEqual(calls, ['read']);
  assert.throws(() => linkSubissue(() => ({ data: { p: null, c: null } }), pair), /verifiable/);
});
