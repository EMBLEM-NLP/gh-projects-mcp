import test from 'node:test';
import assert from 'node:assert/strict';
import { schema } from '@octokit/graphql-schema';
import { buildSchema, execute, parse, validate, visit } from 'graphql';
import { templateEvidence } from '../pilots/mobile-approval/swarm-fixtures/template-evidence.mjs';

const target = Object.freeze({
  owner: 'FIXTURE', ownerId: 'O_TEST', projectId: 'PVT_TEST', number: 3,
  url: 'https://github.com/orgs/FIXTURE/projects/3', title: 'Mock project',
  public: false, closed: false, createdAt: '2026-01-01T00:00:00Z',
  beforeUpdatedAt: '2026-01-02T00:00:00Z', afterUpdatedAt: '2026-01-02T00:01:00.001Z',
  beforeTemplate: false, afterTemplate: true
});
const reader = templateEvidence(target);
function sample(after = false) {
  const org = { id: target.ownerId, login: target.owner };
  const projectV2 = {
    id: target.projectId, number: target.number, url: target.url, title: target.title,
    public: target.public, closed: target.closed, createdAt: target.createdAt,
    updatedAt: after ? target.afterUpdatedAt : target.beforeUpdatedAt, template: after,
    owner: { __typename: 'Organization', ...org }
  };
  return { data: { organization: { ...org, projectV2 } } };
}

test('single schema-valid query reads ProjectV2.template Boolean! with exact fixture scope', async () => {
  const github = buildSchema(schema.idl);
  const document = parse(reader.query);
  assert.deepEqual(validate(github, document), []);
  assert.equal(String(github.getType('ProjectV2').getFields().template.type), 'Boolean!');
  assert.equal(document.definitions.length, 1);
  assert.equal(document.definitions[0].operation, 'query');
  const fields = [];
  visit(document, { Field(node) { fields.push(node.name.value); } });
  assert.deepEqual(fields, ['organization','id','login','projectV2','id','number','url','title',
    'public','closed','createdAt','updatedAt','template','owner','__typename','id','login']);
  async function observe(after) {
    const org = sample(after).data.organization;
    return execute({ schema: github, document, variableValues: reader.variables, rootValue: {
      organization: ({ login }) => ({ id: org.id, login, projectV2: ({ number }) => ({ ...org.projectV2, number }) })
    } });
  }
  assert.equal(reader.compare(await observe(false), await observe(true)), 'MATCH');
});

test('direction is explicit, immutable and distinguishes replay', () => {
  const reverse = { ...target, beforeTemplate: true, afterTemplate: false };
  const inverse = templateEvidence(reverse);
  reverse.beforeTemplate = false;
  assert.ok(Object.isFrozen(inverse.variables));
  const a = sample(), b = sample(true);
  assert.equal(reader.compare(b, a), 'UNKNOWN');
  assert.equal(reader.compare(a, a), 'UNKNOWN');
  assert.equal(inverse.compare(a, b), 'UNKNOWN');
  a.data.organization.projectV2.template = true;
  b.data.organization.projectV2.template = false;
  assert.equal(inverse.compare(a, b), 'MATCH');
  assert.equal(reader.compare(a, b), 'UNKNOWN');
});

for (const [key, value] of Object.entries({
  id: 'PVT_OTHER', number: 4, url: target.url + '?other', title: 'Other', public: true,
  closed: true, createdAt: target.beforeUpdatedAt, updatedAt: '2026-01-02T00:00:15Z', template: 'true'
})) test('unknown on either side for drift in '+key, () => {
  for (const i of [0, 1]) {
    const pair = [sample(), sample(true)];
    pair[i].data.organization.projectV2[key] = value;
    assert.equal(reader.compare(...pair), 'UNKNOWN');
  }
});

test('reject ambiguous owner identity and incomplete or non-JSON evidence without invoking code', () => {
  let invoked = false;
  const trap = () => { invoked = true; throw Error(); };
  for (const change of [
    r => r.errors = [], r => r.data = null, r => r.data.organization = null,
    (_, o) => o.login = 'fixture', (_, o) => o.id = 'O_OTHER', (_, o) => o.projectV2 = null,
    (_, o) => o.projectV2 = new Proxy(o.projectV2, { ownKeys: trap }),
    (_, o, p) => p.owner.__typename = 'User', (_, o, p) => p.owner.login = 'OTHER',
    (_, o, p) => p.owner.id = 'O_OTHER', (_, o, p) => delete p.template,
    (_, o, p) => p.template = null, (_, o, p) => p[Symbol()] = true,
    (_, o, p) => Object.defineProperty(p, 'template', {get:trap}),
    (_, o, p) => Object.defineProperty(p, 'title', {enumerable:false}),
    (_, o, p) => Object.setPrototypeOf(p, {other:true})
  ]) {
    const b = sample(true), org = b.data.organization;
    change(b, org, org.projectV2);
    assert.equal(reader.compare(sample(), b), 'UNKNOWN');
  }
  assert.equal(invoked, false);
});

test('refuse malformed or directionless expectations before constructing a reader', () => {
  for (const overrides of [
    { ownerId: 'U_OTHER' }, { number: 0 }, { projectId: '' }, { url: target.url + '/' },
    { public: 0 }, { closed: null }, { title: ' ' }, { beforeTemplate: true }, { afterTemplate: 1 },
    { beforeUpdatedAt: target.afterUpdatedAt }, { afterUpdatedAt: target.createdAt },
    { createdAt: target.afterUpdatedAt }, { afterUpdatedAt: '2026-02-30T00:00:00Z' },
    { afterUpdatedAt: '2026-01-02T00:01:00' }, { extra: null }
  ]) assert.throws(() => templateEvidence({ ...target, ...overrides }), /Invalid template evidence/);
});
