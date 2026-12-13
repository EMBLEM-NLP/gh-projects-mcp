import test from 'node:test';
import assert from 'node:assert/strict';
import { linkSubissue } from '../lib/subissue-link.mjs';

const pair = { parentNodeId: 'P', childNodeId: 'C' };
function fixture(parent = null, childRepo = 'R', confirm = true) {
  const calls = [];
  const gql = (q, ...args) => {
    assert.deepEqual(args, ['-f', 'p=P', '-f', 'c=C']);
    calls.push(q);
    if (q.includes('mutation')) {
      assert.match(q, /replaceParent:false/);
      return { data: { addSubIssue: { issue: { id: 'P' }, subIssue: { id: 'C', parent: { id: confirm ? 'P' : 'OTHER' } } } } };
    }
    return { data: {
      p: { __typename: 'Issue', id: 'P', number: 6, repository: { id: 'R', nameWithOwner: 'org/repo' } },
      c: { __typename: 'Issue', id: 'C', number: 1, repository: { id: childRepo }, parent },
    } };
  };
  return { gql, calls };
}

test('preview is read-only and reports the exact pair', () => {
  const { gql, calls } = fixture();
  assert.deepEqual(linkSubissue(gql, pair), { repository: 'org/repo', parentNumber: 6, childNumber: 1, status: 'would_link' });
  assert.equal(calls.length, 1);
});
test('apply confirms the requested relationship and never asks GitHub to replace a parent', () => {
  const { gql, calls } = fixture();
  assert.equal(linkSubissue(gql, { ...pair, apply: true }).status, 'linked');
  assert.equal(calls.length, 2);
});
test('replay and conflicting parent never send a mutation', () => {
  for (const [id, status] of [['P', 'already_linked'], ['OTHER', 'conflict']]) {
    const { gql, calls } = fixture({ id, number: 42, repository: { nameWithOwner: 'org/repo' } });
    assert.equal(linkSubissue(gql, { ...pair, apply: true }).status, status);
    assert.equal(calls.length, 1);
  }
});
test('cross-repo, self-link, and missing nodes fail closed', () => {
  const { gql, calls } = fixture(null, 'OUTSIDE');
  assert.throws(() => linkSubissue(gql, { ...pair, apply: true }), /same repository/);
  assert.equal(calls.length, 1);
  assert.throws(() => linkSubissue(gql, { parentNodeId: 'P', childNodeId: 'P', apply: true }), /own sub-issue/);
  assert.equal(calls.length, 1);
  assert.throws(() => linkSubissue(() => ({ data: { p: null, c: null } }), pair), /verifiable/);
});
test('an unconfirmed write asks for a fresh preview, not a retry', () => {
  const { gql, calls } = fixture(null, 'R', false);
  assert.throws(() => linkSubissue(gql, { ...pair, apply: true }), /Preview the pair/);
  assert.equal(calls.length, 2);
});
