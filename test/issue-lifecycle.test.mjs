import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIssueEditArgs,
  executeIssueStateChange,
  executeIssueMetadataEdit,
  readIssueForLifecycle,
} from '../lib/issue-lifecycle.mjs';

test('issue edit args use additive and removal label flags', () => {
  assert.deepEqual(buildIssueEditArgs({ owner: 'o', repo: 'r', number: 12, labels: ['bug'], removeLabels: ['old'] }), [
    'issue', 'edit', '12', '--repo', 'o/r', '--add-label', 'bug', '--remove-label', 'old',
  ]);
});

test('issue lifecycle reads reject pull requests', () => {
  const gh = () => ({ stdout: JSON.stringify({ number: 4, pull_request: { url: 'x' } }) });
  assert.throws(() => readIssueForLifecycle(gh, 'o', 'r', 4), /pull request/);
});

test('closing refuses before mutation unless confirm is true', () => {
  let writes = 0;
  const gh = (...args) => {
    if (args[0] === 'api') return { stdout: JSON.stringify({ number: 12, state: 'open', labels: [] }) };
    writes += 1;
    return { stdout: '' };
  };
  assert.throws(() => executeIssueStateChange(gh, {
    owner: 'o', repo: 'r', number: 12, state: 'closed', closeReason: 'completed', confirm: false,
  }), /confirm:true/);
  assert.equal(writes, 0);
});

test('confirmed close maps not_planned and verifies returned state', () => {
  const issue = { node_id: 'I_12', number: 12, title: 'x', body: '', state: 'open', state_reason: null, labels: [] };
  const calls = [];
  const gh = (...args) => {
    calls.push(args);
    if (args[0] === 'api') return { stdout: JSON.stringify(issue) };
    if (args[0] === 'issue' && args[1] === 'close') {
      issue.state = 'closed';
      issue.state_reason = 'not_planned';
    }
    return { stdout: '' };
  };
  const result = executeIssueStateChange(gh, {
    owner: 'o', repo: 'r', number: 12, state: 'closed', closeReason: 'not_planned', confirm: true,
  });
  assert.equal(result.state, 'closed');
  assert.equal(result.stateReason, 'not_planned');
  assert.ok(calls.some((args) => args.join(' ').includes('--reason not planned')));
});

const target = { owner: 'o', repo: 'r', number: 12 };

test('metadata CLI uses typed REST fields, additive assignee operations and verifies final state', () => {
  const calls = [];
  const issue = { number: 12, assignees: [{ login: 'Keep' }, { login: 'old' }] };
  const gh = (...args) => {
    if (args.length > 2) calls.push(args);
    if (args[3] === 'PATCH') Object.assign(issue, { milestone: { number: 42 }, type: { name: 'Task' } });
    if (args[3] === 'POST') issue.assignees.push({ login: 'New' });
    if (args[3] === 'DELETE') issue.assignees.splice(1, 1);
    return { stdout: JSON.stringify(issue) };
  };
  const result = executeIssueMetadataEdit(gh, {
    ...target, milestoneNumber: 42, issueType: 'Task', assignees: ['new'], removeAssignees: ['old'],
  });
  assert.deepEqual(result.assignees, ['Keep', 'New']);
  assert.equal(result.milestoneNumber, 42);
  assert.equal(result.issueType, 'Task');
  assert.deepEqual(calls, [
    ['api', 'repos/o/r/issues/12', '--method', 'PATCH', '-F', 'milestone=42', '-f', 'type=Task'],
    ['api', 'repos/o/r/issues/12/assignees', '--method', 'POST', '-f', 'assignees[]=new'],
    ['api', 'repos/o/r/issues/12/assignees', '--method', 'DELETE', '-f', 'assignees[]=old'],
  ]);
});

test('metadata edit refuses contradictory assignees and detects silently dropped fields', () => {
  const writes = [];
  const gh = (...args) => {
    if (args.length > 2) writes.push(args[3]);
    return { stdout: JSON.stringify({ number: 12, assignees: [{ login: 'existing' }] }) };
  };
  assert.throws(() => executeIssueMetadataEdit(gh, { ...target, assignees: ['Foo'], removeAssignees: ['foo'] }), /same assignee/);
  assert.deepEqual(writes, []);
  assert.throws(() => executeIssueMetadataEdit(gh, { ...target, assignees: ['new'], removeAssignees: ['existing'] }), /not added/);
  assert.deepEqual(writes, ['POST']);
  assert.throws(() => executeIssueMetadataEdit(gh, { ...target, removeAssignees: ['existing'] }), /not removed/);
  assert.throws(() => executeIssueMetadataEdit(gh, { ...target, issueType: null }), /type mismatch/);
  assert.throws(() => executeIssueMetadataEdit(gh, { ...target, milestoneNumber: 1 }), /milestone mismatch/);
});
