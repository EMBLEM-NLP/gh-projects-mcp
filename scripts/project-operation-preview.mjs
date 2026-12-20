import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

class Rejected extends Error {}
const requireThat = (value, code, details) => {
  if (!value) throw Object.assign(new Rejected(code), { details });
};
const repoPattern = /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/;
const nodePattern = /^[A-Za-z0-9_-]+$/;
const repository = value => {
  requireThat(typeof value === 'string' && repoPattern.test(value), 'invalid_repository');
  return value.toLowerCase();
};
const nodeId = value => {
  requireThat(typeof value === 'string' && nodePattern.test(value), 'invalid_node_id');
  return value;
};
const project = value => {
  requireThat(value && typeof value.owner === 'string' && /^[A-Za-z0-9-]+$/.test(value.owner)
    && Number.isSafeInteger(value.number) && value.number > 0, 'invalid_project');
  return { owner: value.owner.toLowerCase(), number: value.number, id: nodeId(value.id) };
};
const sameProject = (a, b) => a.owner === b.owner && a.number === b.number && a.id === b.id;
const sameProjectSlot = (a, b) => a.owner === b.owner && a.number === b.number;
const item = value => {
  requireThat(value && typeof value.archived === 'boolean', 'unknown_archive_state');
  const repo = repository(value.repository);
  requireThat(typeof value.url === 'string', 'invalid_source_url');
  const match = /^https:\/\/github\.com\/([A-Za-z0-9-]+\/[A-Za-z0-9_.-]+)\/(issues|pull)\/([1-9][0-9]*)$/.exec(value.url);
  requireThat(match && repository(match[1]) === repo, 'source_url_repository_mismatch');
  return { id: nodeId(value.id), contentId: nodeId(value.contentId), repository: repo,
    url: 'https://github.com/' + repo + '/' + match[2] + '/' + match[3], archived: value.archived };
};
const unique = (values, key = x => x) => new Set(values.map(key)).size === values.length;
const census = snapshot => {
  requireThat(snapshot?.complete === true && Array.isArray(snapshot.items)
    && snapshot.totalCount === snapshot.items.length, 'incomplete_membership_snapshot');
  const items = snapshot.items.map(item);
  requireThat(unique(items, x => x.id) && unique(items, x => x.contentId) && unique(items, x => x.url),
    'duplicate_membership_snapshot');
  return { project: project(snapshot.project), items };
};
const response = (ok, operation, details) => ({
  version: 1, ok, operation, mode: 'read_only_preview', mutationsPerformed: 0, ...details,
});

export function previewProjectOperation(input) {
  const operation = ['import', 'remove'].includes(input?.operation) ? input.operation : null;
  try {
    requireThat(operation, 'unsupported_preview_operation');
    const expected = project(input.expectedProject);
    const expectedRepository = repository(input.expectedRepository);
    if (operation === 'import') {
      const draft = input.draft;
      requireThat(sameProject(expected, project(draft?.project)), 'target_project_mismatch');
      const sourceRepository = repository(draft.sourceRepository);
      const defaultRepository = repository(draft.defaultRepository);
      requireThat(sourceRepository === expectedRepository, 'import_source_repository_mismatch',
        { project: expected, expectedRepository, sourceRepository, defaultRepository });
      requireThat(defaultRepository === expectedRepository, 'default_repository_mismatch',
        { project: expected, expectedRepository, sourceRepository, defaultRepository });
      requireThat(draft.visibility === 'private', 'unexpected_visibility');
      requireThat(draft.autoAdd === false, 'auto_add_not_disabled');
      requireThat(Array.isArray(draft.candidates) && draft.candidateCount === draft.candidates.length,
        'incomplete_import_preview');
      requireThat(draft.candidates.length === 0, 'non_empty_import_not_supported');
      return response(true, operation, { project: expected, expectedRepository, sourceRepository,
        defaultRepository, visibility: 'private', autoAdd: false, importCount: 0, itemsToImport: [] });
    }

    const target = census(input.target);
    const preserve = census(input.preserve);
    requireThat(sameProject(expected, target.project), 'target_project_mismatch');
    requireThat(sameProject(project(input.expectedPreserveProject), preserve.project), 'preserve_project_mismatch');
    requireThat(!sameProjectSlot(target.project, preserve.project) && target.project.id !== preserve.project.id,
      'target_and_preserve_projects_overlap');
    requireThat(Array.isArray(input.itemIds) && input.itemIds.length > 0
      && input.expectedItemCount === input.itemIds.length, 'selection_count_mismatch');
    const ids = input.itemIds.map(nodeId);
    requireThat(unique(ids), 'duplicate_selected_item');
    const byItem = new Map(target.items.map(x => [x.id, x]));
    const byContent = new Map(preserve.items.map(x => [x.contentId, x]));
    const preserveIds = new Set(preserve.items.map(x => x.id));
    requireThat(!target.items.some(x => preserveIds.has(x.id)), 'membership_ids_overlap_projects');
    const items = ids.map(id => {
      const selected = byItem.get(id);
      requireThat(selected, 'selected_item_not_found');
      requireThat(selected.repository === expectedRepository, 'selected_item_repository_mismatch');
      const original = byContent.get(selected.contentId);
      requireThat(original && original.url === selected.url, 'original_membership_not_verified');
      return { membershipToRemove: { projectId: target.project.id, ...selected },
        membershipToKeep: { projectId: preserve.project.id, ...original } };
    });
    const chosen = new Set(ids);
    return response(true, operation, { project: target.project, preserveProject: preserve.project,
      expectedRepository, items, preservedProjectItemCount: preserve.items.length,
      untouchedTargetItemIds: target.items.filter(x => !chosen.has(x.id)).map(x => x.id),
      predictedRemainingTargetCount: target.items.length - items.length,
      effect: 'target_project_memberships_only' });
  } catch (error) {
    if (!(error instanceof Rejected)) throw error;
    return response(false, operation, { reason: error.message, ...error.details });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let result;
  try {
    if (process.argv.length !== 2) throw new Error('No arguments are accepted');
    result = previewProjectOperation(JSON.parse(readFileSync(0, 'utf8')));
  } catch {
    result = response(false, null, { reason: 'invalid_input' });
  }
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  if (!result.ok) process.exitCode = 1;
}
