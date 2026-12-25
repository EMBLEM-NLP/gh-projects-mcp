import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { previewProjectOperation } from '../scripts/project-operation-preview.mjs';

const targetProject = { owner: 'fixture-org', number: 20, id: 'project_target' };
const originalProject = { owner: 'fixture-org', number: 10, id: 'project_original' };
const lattice = 'fixture-org/lattice-demo';
const notebook = 'fixture-org/notebook-demo';
const source = { id: 'item_duplicate', contentId: 'issue_7', repository: notebook,
  url: 'https://github.com/' + notebook + '/issues/7', archived: true };
const original = { ...source, id: 'item_original', archived: false };
const unrelated = { id: 'item_unrelated', contentId: 'pull_3', repository: lattice,
  url: 'https://github.com/' + lattice + '/pull/3', archived: false };
const snapshot = (project, items) => ({ complete: true, project, totalCount: items.length, items });
const imports = () => ({ operation: 'import', expectedProject: targetProject,
  expectedRepository: lattice, draft: { project: targetProject, sourceRepository: lattice,
    defaultRepository: lattice, visibility: 'private', autoAdd: false, candidates: [], candidateCount: 0 } });
const removal = () => ({ operation: 'remove', expectedProject: targetProject,
  expectedPreserveProject: originalProject, expectedRepository: notebook,
  target: snapshot(targetProject, [source, unrelated]), preserve: snapshot(originalProject, [original]),
  itemIds: [source.id], expectedItemCount: 1 });

test('wrong preselected source and default repositories independently fail closed', () => {
  for (const field of ['sourceRepository', 'defaultRepository']) {
    const input = imports();
    input.draft[field] = notebook;
    const plan = previewProjectOperation(input);
    assert.equal(plan.ok, false);
    assert.match(plan.reason, /repository_mismatch$/);
    assert.equal(plan.mutationsPerformed, 0);
    assert.equal(plan.itemsToImport, undefined);
    assert.equal(plan.expectedRepository, lattice);
    assert.equal(plan[field], notebook);
  }
});

test('imports never preview a non-empty bulk operation; private empty defaults are accepted', () => {
  const valid = previewProjectOperation(imports());
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.itemsToImport, []);
  const input = imports();
  input.draft.candidates = [source];
  input.draft.candidateCount = 1;
  assert.equal(previewProjectOperation(input).reason, 'non_empty_import_not_supported');
  input.draft.candidateCount = 2;
  assert.equal(previewProjectOperation(input).reason, 'incomplete_import_preview');
});

test('archived duplicate and original membership have exact separate IDs', () => {
  const input = removal();
  const frozen = JSON.stringify(input);
  const plan = previewProjectOperation(input);
  assert.equal(plan.ok, true);
  assert.equal(plan.mutationsPerformed, 0);
  assert.deepEqual(plan.items, [{
    membershipToRemove: { projectId: targetProject.id, ...source },
    membershipToKeep: { projectId: originalProject.id, ...original },
  }]);
  assert.deepEqual(plan.untouchedTargetItemIds, [unrelated.id]);
  assert.equal(plan.predictedRemainingTargetCount, 1);
  assert.equal(JSON.stringify(input), frozen);
});

test('wrong target, unrelated item, missing original, and partial snapshots produce no plan', () => {
  const cases = [
    [x => { x.target.project = originalProject; }, 'target_project_mismatch'],
    [x => { x.itemIds = [unrelated.id]; }, 'selected_item_repository_mismatch'],
    [x => { x.preserve = snapshot(originalProject, []); }, 'original_membership_not_verified'],
    [x => { x.preserve.totalCount = 6; }, 'incomplete_membership_snapshot'],
    [x => { x.target.complete = false; }, 'incomplete_membership_snapshot'],
    [x => { x.itemIds = ['stale_item']; }, 'selected_item_not_found'],
    [x => { x.expectedPreserveProject = targetProject; }, 'preserve_project_mismatch'],
  ];
  for (const [change, reason] of cases) {
    const input = removal();
    change(input);
    const plan = previewProjectOperation(input);
    assert.equal(plan.ok, false);
    assert.equal(plan.reason, reason);
    assert.equal(plan.items, undefined);
  }
});

test('standalone CLI refuses mismatched imports and apply flags; duplicate preview succeeds', () => {
  const path = fileURLToPath(new URL('../scripts/project-operation-preview.mjs', import.meta.url));
  const run = (json, extra = []) => {
    const r = spawnSync(process.execPath, [path, ...extra], { input: JSON.stringify(json), encoding: 'utf8' });
    assert.equal(r.stderr, '');
    return [r.status, JSON.parse(r.stdout)];
  };
  const bad = imports();
  bad.draft.sourceRepository = notebook;
  const [rejected, rejectedPlan] = run(bad);
  assert.equal(rejected, 1);
  assert.equal(rejectedPlan.reason, 'import_source_repository_mismatch');
  const [success, plan] = run(removal());
  assert.equal(success, 0);
  assert.equal(plan.mode, 'read_only_preview');
  assert.equal(plan.mutationsPerformed, 0);
  assert.equal(plan.items[0].membershipToKeep.id, original.id);
  assert.equal(run(removal(), ['--apply'])[0], 1);
});
