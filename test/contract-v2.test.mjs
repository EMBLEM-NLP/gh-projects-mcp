import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createMcpServer } from '../lib/server-factory.mjs';
import { v1, expected, hash, inventory } from './contract-v2-spec.mjs';
import { contract, fixtureArgs, policy, sampleArgs, valid } from '../pilot/cloudflare-code-mode-61/src/fixture61.mjs';

const bytes = readFileSync(new URL('../contracts/tools.json', import.meta.url));
const matrix = JSON.parse(readFileSync(new URL('../docs/acceptance/qualification-matrix-38869f5.json', import.meta.url)));
const reads = matrix.tools.filter(t => t.category === 'protected-read').map(t => t.name).sort();

test('v2 is exactly the approved projection of frozen v1, including all metadata', () => {
  assert.equal(hash(bytes), 'fc80addf095b7bbaeb64d7e8eecdd01dd53e0f87520ecd57ace8fdebc5c77ca3');
  assert.deepEqual(JSON.parse(bytes), expected);
  assert.deepEqual(contract, expected);
  assert.equal(inventory.filter(([,changes]) => changes.length).length, 23);
  assert.deepEqual(Object.keys(policy).filter(name => policy[name] === 'read').sort(), reads);
  assert.equal(reads.length, 21);
});

test('all 61 paired inputs, missing required keys, unknown properties, defaults and read boundary', async t => {
  const server = createMcpServer();
  t.after(() => server.close());
  const excluded = v1.tools.map(tool => tool.name).filter(name => !reads.includes(name)).sort();
  assert.equal(excluded.length, 40);
  assert.deepEqual(server.deniedOperations, excluded);
  for (const [i, old] of v1.tools.entries()) {
    const { name, inputSchema: next } = contract.tools[i];
    const schema = server._registeredTools[name].inputSchema;
    const args = fixtureArgs[name] ?? sampleArgs(next);
    const accepts = (values, before, after) => {
      assert.equal(valid(old.inputSchema, values), before, name);
      assert.equal(valid(next, values), after, name);
      assert.equal(schema.safeParse(values).success, after, name);
    };
    accepts(args, true, true);
    accepts({ ...args, unexpectedKey: true }, old.inputSchema.additionalProperties !== false, false);
    for (const key of next.required ?? []) {
      const missing = { ...args };
      delete missing[key];
      accepts(missing, false, false);
    }
    for (const [key, field] of Object.entries(next.properties)) {
      if (Object.hasOwn(field, 'default')) assert.equal(schema.parse(args)[key], field.default, name);
      if (field.maximum === Number.MAX_SAFE_INTEGER) {
        accepts({ ...args, [key]: Number.MAX_SAFE_INTEGER }, true, true);
        accepts({ ...args, [key]: Number.MAX_SAFE_INTEGER + 1 }, true, false);
      }
    }
  }
});

test('date metadata keeps native ISO calendar validation and both nullable axis mappings stay strict', async t => {
  const server = createMcpServer();
  t.after(() => server.close());
  const tools = server._registeredTools;
  const status = tools.gh_status_update_create.inputSchema;
  for (const key of ['startDate','targetDate']) {
    const args = { projectId: 'fixture', status: 'ON_TRACK' };
    for (const date of ['2025-02-29', '2026-04-31', '2024-02-29T00:00:00Z', null]) {
      assert.equal(status.safeParse({ ...args, [key]: date }).success, false);
    }
    assert.equal(status.safeParse({ ...args, [key]: '2024-02-29' }).success, true);
  }
  const axis = tools.gh_project_view_edit.inputSchema.shape.roadmapDateFields;
  const pair = { startFieldId: null, targetFieldId: 'fixture' };
  for (const key of ['expected','requested']) {
    const both = { expected: pair, requested: pair };
    assert.equal(axis.safeParse(both).success, true);
    for (const bad of [{}, { ...pair, extra: true }, { ...pair, targetFieldId: '' }]) {
      assert.equal(axis.safeParse({ ...both, [key]: bad }).success, false);
    }
  }
});

test('all tightened nested integer inputs keep the safe endpoint and reject overflow', async t => {
  const server = createMcpServer();
  t.after(() => server.close());
  const period = { startDate: '2026-01-01', duration: 1 };
  const cases = [
    ['gh_issue_edit', n => ({ milestoneNumber: n })],
    ['gh_project_field_create', n => ({ iterationConfiguration: { ...period, duration: n, iterations: [period] } })],
    ['gh_project_field_create', n => ({ iterationConfiguration: { ...period, iterations: [{ ...period, duration: n }] } })],
    ['gh_project_iteration_configure', n => ({ iterations: [{ ...period, duration: n }] })],
    ...['number', 'projectNumber'].map(key => ['gh_resource_links', n => ({ resources: [{ kind: 'view', [key]: n }] })]),
  ];
  for (const [name, patch] of cases) {
    const before = v1.tools.find(tool => tool.name === name).inputSchema;
    const after = contract.tools.find(tool => tool.name === name).inputSchema;
    for (const n of [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1]) {
      const args = { ...sampleArgs(before), ...patch(n) };
      assert.equal(valid(before, args), true, name);
      assert.equal(valid(after, args), Number.isSafeInteger(n), name);
      assert.equal(server._registeredTools[name].inputSchema.safeParse(args).success, Number.isSafeInteger(n), name);
    }
  }
});
