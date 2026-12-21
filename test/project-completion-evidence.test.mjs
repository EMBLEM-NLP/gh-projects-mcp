import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const item = (id, status, state = 'OPEN', type = 'ISSUE') => ({
  id, type, archived: false, status: { name: status },
  content: { id: 'content-' + id, state, url: 'https://example.org/item/' + id },
});
const page = (nodes, options = {}) => ({
  project: { id: 'fixture-project' },
  items: { nodes, returnedCount: nodes.length, githubConnectionTotalCount: nodes.length,
    query: null, hasNextPage: false, nextCursor: null, ...options },
});
const evidence = records => ({ schemaVersion: 1, records });
const rec = (itemId, disposition, more = {}) => ({
  itemId, disposition, summary: 'Fixture outcome',
  links: disposition === 'unverified' ? [] : ['https://example.org/record'], ...more,
});
function run(t, current, options = {}) {
  const path = mkdtempSync(join(tmpdir(), 'completion-evidence-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  const args = ['scripts/project-completion-evidence.mjs', '--current', join(path, 'current.json')];
  writeFileSync(args.at(-1), JSON.stringify(current));
  for (const name of ['previous', 'evidence']) if (options[name] != null) {
    args.push('--' + name, join(path, name + '.json'));
    writeFileSync(args.at(-1), JSON.stringify(options[name]));
  }
  if (options.check) args.push('--check');
  const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.ifError(result.error);
  return { status: result.status, report: result.stdout ? JSON.parse(result.stdout) : null, stderr: result.stderr };
}
test('help describes the actual CLI entry point', () => {
  assert.match(execFileSync(process.execPath, ['scripts/project-completion-evidence.mjs', '--help'], { encoding: 'utf8' }), /--current/);
});
test('Done draft, closed issue and merged pull request are independent completion signals', t => {
  const { status, report } = run(t, page([
    item('a', 'Done', null, 'DRAFT_ISSUE'), item('b', 'Todo', 'CLOSED'),
    item('c', 'In Progress', 'MERGED', 'PULL_REQUEST'), item('d', 'Todo'),
  ]), { check: true });
  assert.equal(status, 1);
  assert.equal(report.counts.missing, 3);
  assert.deepEqual(report.audit.map(row => row.completionSignals), [['project_done'], ['repository_closed'], ['repository_merged']]);
  assert.equal(report.audit[0].evidence, null);
});
test('evidence quality and superseded disposition stay separate from GitHub state', t => {
  const { status, report } = run(t, page(['a', 'b', 'c', 'd'].map(id => item(id, 'Done'))), {
    evidence: evidence([rec('a', 'verified'), rec('b', 'superseded'), rec('c', 'partial'), rec('d', 'unverified')]), check: true,
  });
  assert.equal(status, 1);
  assert.deepEqual(report.audit.map(row => row.disposition), ['verified', 'superseded', 'partial', 'unverified']);
  assert.equal(report.audit[0].evidence.transition, null);
});
test('valid explicit evidence passes and preserves a sourced event timestamp', t => {
  const transition = { actor: 'fixture-actor', occurredAt: '2026-12-21T18:00:00Z', source: 'https://example.org/event' };
  const { status, report } = run(t, page([item('a', 'Done')]), { evidence: evidence([rec('a', 'verified', { transition })]), check: true });
  assert.equal(status, 0);
  assert.deepEqual(report.audit[0].evidence.transition, transition);
});
test('compares prior snapshots and flags old evidence when terminal signals change', t => {
  const before = page([item('a', 'In Progress'), item('b', 'Todo'), item('d', 'Todo')]);
  const after = page([item('a', 'Done'), item('b', 'Todo', 'CLOSED'), item('c', 'Todo')]);
  const { status, report } = run(t, after, { previous: before, evidence: evidence([rec('a', 'verified')]), check: true });
  assert.equal(status, 1);
  assert.equal(report.audit[0].disposition, 'needs_evidence_review');
  assert.deepEqual(report.changes.map(entry => [entry.itemId, entry.kind]), [
    ['a', 'changed'], ['b', 'changed'], ['c', 'added'], ['d', 'absent_from_current_snapshot'],
  ]);
  assert.deepEqual(report.changes[0].fields.projectStatus, { from: 'In Progress', to: 'Done' });
});
test('accepts complete pages and rejects filtered, missing and cross-Project data', t => {
  const first = page([item('a', 'Todo')], { githubConnectionTotalCount: 2, hasNextPage: true, nextCursor: 'cursor-2' });
  const last = page([item('b', 'Done')], { githubConnectionTotalCount: 2 });
  assert.equal(run(t, [first, last]).report.items, 2);
  assert.equal(run(t, [first]).status, 2);
  assert.equal(run(t, page([item('x', 'Done')], { query: 'status:Done' })).status, 2);
  assert.equal(run(t, last, { previous: { ...last, project: { id: 'other' } } }).status, 2);
});
test('rejects invented event metadata, unsafe links, and missing replacement', t => {
  const input = page([item('a', 'Done')]);
  for (const candidate of [
    rec('a', 'verified', { transition: { occurredAt: '2026-12-21T18:00:00Z' } }),
    rec('a', 'verified', { links: ['https://user:password@example.org/record'] }),
    rec('a', 'superseded', { links: [] }),
  ]) assert.equal(run(t, input, { evidence: evidence([candidate]) }).status, 2);
});
test('inaccessible repository state is a visibility gap and cannot pass', t => {
  const { status, report } = run(t, page([item('a', 'Todo', null, 'REDACTED')]), { check: true });
  assert.equal(status, 1);
  assert.equal(report.counts.visibility_gap, 1);
});
