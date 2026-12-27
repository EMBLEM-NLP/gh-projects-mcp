import test from 'node:test';
import assert from 'node:assert/strict';
import { schema } from '@octokit/graphql-schema';
import { buildSchema, parse, validate, execute, visit } from 'graphql';
import { privateExportCounts } from '../pilots/mobile-approval/private-export-counts.mjs';

const target = { owner: 'FIXTURE', number: 9001, projectId: 'PVT_FAKE' };
const check = privateExportCounts(target);
const keys = ['fields', 'views', 'statusUpdates', 'items'];
function fixture(values = [1, 1, 0, 1]) {
  const projectV2 = { id: target.projectId, number: target.number, public: false };
  keys.forEach((key, i) => { projectV2[key] = { totalCount: values[i] }; });
  return { data: { organization: { login: target.owner, projectV2 } } };
}

test('one schema-valid read, four totals, no row or content selections', async () => {
  const github = buildSchema(schema.idl);
  const document = parse(check.query);
  assert.deepEqual(validate(github, document), []);
  assert.equal(document.definitions.length, 1);
  assert.equal(document.definitions[0].operation, 'query');
  const names = [];
  visit(document, { Field(node) {
    const key = node.name.value;
    names.push(key);
    if (keys.includes(key)) assert.deepEqual(node.arguments.map(a => a.name.value),
      key === 'items' ? ['first', 'archivedStates'] : ['first']);
  } });
  assert.deepEqual(names, ['organization', 'login', 'projectV2', 'id', 'number', 'public',
    ...keys.flatMap(key => [key, 'totalCount'])]);

  const called = [];
  const project = fixture().data.organization.projectV2;
  for (const key of keys) {
    project[key] = args => {
      // The schema supplies default ordering and an empty search string.
      called.push([key, args.first, args.archivedStates]);
      return { totalCount: key === 'items' ? args.archivedStates.length : 1 };
    };
  }
  const response = await execute({ schema: github, document, variableValues: check.variables,
    rootValue: { organization: ({ login }) => ({
      login, projectV2: ({ number }) => ({ ...project, number })
    }) }
  });
  assert.deepEqual(check.validate(response), {
    counts: { fields: 1, views: 1, statusUpdates: 1, items: 2 },
    rows: 5, projectionRequests: 8, fitsCountBudget: true
  });
  assert.deepEqual(called, keys.map(k => [k, 1, k === 'items'
    ? ['ARCHIVED', 'NOT_ARCHIVED'] : undefined]));
});

for (const [values, requests, fit] of [
  [[1,1,0,1],7,true], [[0,0,0,0],7,true], [[2,10,2,3],20,true],
  [[2,11,2,3],21,false], [[2,11,0,3],20,true], [[2,12,0,3],21,false],
  [[14,0,0,0],20,true], [[15,0,0,0],21,false], [[97,1,1,1],103,false],
  [[2147483647,1,1,1],2147483653,false]
]) test('comparison count budget '+values.join(','), () => {
  assert.deepEqual(check.validate(fixture(values)), {
    counts: Object.fromEntries(keys.map((k,i) => [k,values[i]])),
    rows: values.reduce((a,b) => a+b), projectionRequests: requests, fitsCountBudget: fit
  });
});

test('trusted target is pinned and inputs cannot extend the selection', () => {
  const binding = { ...target };
  const bound = privateExportCounts(binding);
  binding.projectId = 'PVT_OTHER';
  assert.equal(bound.validate(fixture()).projectionRequests, 7);
  assert.throws(() => { bound.variables.owner = 'OTHER'; });
  for (const bad of [{ owner: '' }, { number: 0 }, { number: '1' }, { projectId: '' },
    { owner: 'bad login' }, { archive: 'active' }, { query: 'other' }]) {
    assert.throws(() => privateExportCounts({ ...target, ...bad }), /Invalid private export/);
  }
});

for (const key of keys) test('reject invalid or content-bearing '+key, () => {
  for (const count of [-1, 1.5, NaN, Infinity, 2147483648, Number.MAX_SAFE_INTEGER+1,
    null, undefined, '0', true, [], {}]) {
    const r = fixture();
    r.data.organization.projectV2[key].totalCount = count;
    assert.throws(() => check.validate(r), /Invalid private export/);
  }
  const r = fixture();
  r.data.organization.projectV2[key].nodes = [{ body: 'fixture' }];
  assert.throws(() => check.validate(r), /Invalid private export/);
});

test('refuse errors, missing data, wrong identity, unknown visibility and extra content', () => {
  for (const change of [
    r => { r.errors = [{ message: 'fixture' }]; }, r => { r.data = null; },
    r => { r.data.organization = null; }, (_,o) => { o.login = 'OTHER'; },
    (_,o) => { o.projectV2 = null; }, (_,o,p) => { p.id = 'PVT_OTHER'; },
    (_,o,p) => { p.number++; }, (_,o,p) => { p.public = true; },
    (_,o,p) => { delete p.public; }, (_,o,p) => { delete p.statusUpdates; },
    (_,o,p) => { p.title = 'fixture'; }, (_,o,p) => { p.items = null; },
    (_,o,p) => Object.defineProperty(p.views,'totalCount',{get(){throw Error('unexpected getter');}})
  ]) {
    const r = fixture(), o = r.data.organization;
    change(r,o,o.projectV2);
    assert.throws(() => check.validate(r), { message: 'Invalid private export count evidence' });
  }
});
