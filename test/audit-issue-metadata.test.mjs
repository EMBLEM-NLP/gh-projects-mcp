import test from 'node:test';
import assert from 'node:assert/strict';
import { auditIssueMetadata as audit } from '../scripts/audit-issue-metadata.mjs';

const issue = { id: 'I1', number: 7, url: 'https://github.com/o/r/issues/7', state: 'closed',
  stateReason: 'not_planned', labels: [], milestone: null, unavailable: ['type'] };
const item = { id: 'PI1', content: { id: 'I1', state: 'CLOSED' }, status: { name: 'Done' } };

test('partial snapshots never imply completion or populate optional fields', () => {
  const result = audit(issue, { items: { nodes: [item], hasNextPage: true } });
  assert.deepEqual(result.discrepancies, ['done_with_other_close_reason']);
  assert.deepEqual(result.issue.milestone, { status: 'absent', optional: true });
  assert.deepEqual(result.issue.assignees, { status: 'unknown', optional: true });
  assert.equal(result.issue.type.status, 'unknown');
  assert.equal(result.issue.labels.status, 'absent');
  assert.equal(result.project.priority.status, 'unknown');
  assert.equal(result.issue.organizationPriority.status, 'unknown');
});

test('flat CLI fields match by URL and remain independent of organization priority', () => {
  const result = audit({ ...issue, state: 'open', stateReason: null },
    [{ content: { url: issue.url }, priority: 'P0', status: 'Done', 'work type': 'Epic' }]);
  assert.deepEqual(result.discrepancies, ['done_but_open']);
  assert.equal(result.project.priority.value, 'P0');
  assert.equal(result.project.workType.value, 'Epic');
  assert.equal(result.issue.organizationPriority.status, 'unknown');
});

test('API field values and conflicting states produce separate evidence', () => {
  const result = audit({ ...issue, stateReason: 'completed' }, { items: [{
    content: { id: issue.id, state: 'OPEN' }, fieldValues: [
      { field: { name: 'Status' }, name: 'Ready' }, { field: { name: 'Priority', isIssueField: true }, name: 'High' },
    ],
  }] });
  assert.equal(result.project.priority.status, 'unknown');
  assert.deepEqual(result.discrepancies, ['completed_outside_done', 'issue_state_disagrees_with_project_snapshot']);
});

test('missing, ambiguous and unavailable values do not assert membership or completion', () => {
  assert.equal(audit(issue, [{ content: { number: 7 } }]).matchedItems, 0);
  assert.equal(audit(issue, [item, item]).project.status.status, 'unknown');
  assert.deepEqual(audit({ ...issue, stateReason: undefined }, [item]).discrepancies, ['done_completion_unverified']);
  assert.equal(audit(issue, [{ ...item, status: null }]).project.status.status, 'unknown');
  assert.throws(() => audit(issue, {}), /snapshot/);
});
