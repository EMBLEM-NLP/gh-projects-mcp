import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { approvalMetadata } from '../lib/approval-contract.mjs';

const { tools } = JSON.parse(readFileSync(new URL('../contracts/tools.json', import.meta.url)));
const link = tools.find(t => t.name === 'gh_subissue_link');

test('sub-issue approval condition gates only writes and binds the ordered pair', () => {
  assert.equal(link.confirmationRequired, true);
  assert.equal(link.destructive, false);
  const rule = link.conditionalApproval;
  assert.deepEqual(rule, {
    parameter: 'apply', default: false, equals: true,
    bind: ['parentNodeId', 'childNodeId'], otherwise: 'readOnly',
  });
  for (const [input, expected] of [[{}, false], [{ apply: false }, false], [{ apply: true }, true]]) {
    const value = Object.hasOwn(input, rule.parameter) ? input[rule.parameter] : rule.default;
    assert.equal(value === rule.equals, expected);
  }
});

test('fail contract generation for unreviewed apply tools or incompatible preview schema', () => {
  assert.throws(() => approvalMetadata({ ...link, name: 'new_tool' }), /Missing apply/);
  for (const mutate of [
    schema => delete schema.properties.apply,
    schema => { schema.properties.apply.default = true; },
    schema => { schema.properties.apply.type = 'string'; },
    schema => schema.required.push('apply'),
    schema => schema.required.pop(),
  ]) {
    const copy = structuredClone(link);
    mutate(copy.inputSchema);
    assert.throws(() => approvalMetadata(copy), /conditional approval/);
  }
});

test('all required confirm inputs retain their unconditional destructive gate', () => {
  const destructive = tools.filter(t => t.inputSchema.required?.includes('confirm'));
  assert.ok(destructive.length);
  for (const tool of destructive) {
    assert.deepEqual(approvalMetadata(tool), { destructive: true, confirmationRequired: true });
    assert.equal(tool.destructive, true);
    assert.equal(tool.confirmationRequired, true);
    assert.equal(tool.conditionalApproval, undefined);
  }
});
