// Reference host-side policy. This module does not grant access or configure a
// relay. The relay must supply trusted, fresh GitHub scope resolution and
// action-time approval callbacks; never accept these decisions from the client.
import { readFileSync } from 'node:fs';

const contract = JSON.parse(readFileSync(new URL('../contracts/tools.json', import.meta.url)));
const schemas = new Map(contract.tools.map(t => [t.name, t.inputSchema]));
export const POLICY_ID = 'routine-project-writes-v2-candidate';
export const existingRoutineWrites = Object.freeze([
  'gh_project_draft_edit', 'gh_project_item_add', 'gh_project_item_create',
  'gh_project_item_edit', 'gh_project_item_move', 'gh_project_view_create',
  'gh_project_view_edit',
]);
export const candidateRoutineWrites = Object.freeze([
  'gh_project_create', 'gh_project_edit', 'gh_project_link',
  'gh_project_draft_convert', 'gh_project_field_create',
]);
export const routineWrites = Object.freeze([...existingRoutineWrites, ...candidateRoutineWrites]);
export const conditionalTool = 'gh_subissue_link';

function fail(reason) { throw new Error('Project operation denied: ' + reason); }
function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
function snapshot(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('expected object');
  return freeze(JSON.parse(JSON.stringify(value)));
}
function has(input, ...keys) { return keys.some(key => Object.hasOwn(input, key)); }
function nonempty(value) { return typeof value === 'string' && value.trim().length > 0; }
function safeView(v) {
  if (!v || typeof v !== 'object' || has(v, 'groupBy', 'groupByFieldId',
      'verticalGroupByFieldId', 'sortBy', 'showHierarchy', 'roadmapDateFields', 'viewId')) fail('unsupported or browser-backed view settings');
}

export function prepareProjectOperation(name, input) {
  if (!routineWrites.includes(name) && name !== conditionalTool) fail('operation remains locked');
  const args = snapshot(input);
  const schema = schemas.get(name);
  if (!schema || Object.keys(args).some(k => !Object.hasOwn(schema.properties, k)) ||
      (schema.required ?? []).some(k => !Object.hasOwn(args, k))) fail('invalid tool arguments');
  if (name === 'gh_project_edit') {
    if (has(args, 'visibility', 'closed')) fail('visibility and lifecycle changes remain locked');
    if (!has(args, 'title', 'description', 'readme')) fail('no metadata change requested');
  }
  if (name === 'gh_project_link') {
    if (has(args, 'team') || !nonempty(args.repo) ||
        args.repo.split('/').length !== 2 ||
        args.repo.split('/')[0].toLowerCase() !== String(args.owner).toLowerCase())
      fail('only same-owner repository links are eligible');
  }
  if (name === 'gh_project_field_create' &&
      !['TEXT','NUMBER','DATE','SINGLE_SELECT','MULTI_SELECT','ITERATION'].includes(args.dataType))
    fail('invalid field type');
  if (name === 'gh_project_view_create') {
    if (args.pruneGhostViews !== undefined && args.pruneGhostViews !== false) fail('view pruning remains locked');
    if (!Array.isArray(args.views) || !args.views.length) fail('invalid views');
    args.views.forEach(safeView);
  }
  if (name === 'gh_project_view_edit') safeView(args);
  if (name === conditionalTool) {
    if (has(args, 'apply') && typeof args.apply !== 'boolean') fail('invalid apply');
    if (!nonempty(args.parentNodeId) || !nonempty(args.childNodeId) ||
        args.parentNodeId === args.childNodeId) fail('invalid issue pair');
  }
  return freeze({ name, arguments: args,
    mode: name === conditionalTool && args.apply !== true ? 'preview' : 'approval-required' });
}

// resolveScope is a HOST callback: resolve ALL targets (including node-only IDs,
// repo URLs, field membership and issue pair) under the active authenticated
// identity against the operator's configured allowlist. Return allowed:true and
// an opaque stable fingerprint of the verified identity and target identities,
// or deny. Approval must also be a trusted host action for this exact payload.
// Recheck scope after approval; never retry an ambiguous mutation here.
export async function dispatchProjectOperation(name, args, { resolveScope, approve, invoke } = {}) {
  const proposal = prepareProjectOperation(name, args);
  if (typeof resolveScope !== 'function' || typeof invoke !== 'function') fail('host integration missing');
  async function scope() {
    const result = await resolveScope(proposal);
    if (result?.allowed !== true || !nonempty(result.fingerprint)) fail('scope not verified');
    return result.fingerprint;
  }
  const fingerprint = await scope();
  if (proposal.mode === 'approval-required') {
    const exact = freeze({ ...proposal, scopeFingerprint: fingerprint });
    if (typeof approve !== 'function' || await approve(exact) !== true) fail('exact-call approval required');
    if (await scope() !== fingerprint) fail('scope changed after approval');
  }
  return invoke(proposal.name, proposal.arguments);
}
