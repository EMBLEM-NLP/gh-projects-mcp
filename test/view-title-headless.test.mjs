import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import process from 'node:process';
import { test } from 'node:test';
import { makeProjectViewApi } from '../lib/view-api.mjs';

const original = { id: 'PVTV_fixture', number: 4, name: 'Delivery Roadmap', layout: 'ROADMAP_LAYOUT', filter: 'status:Done' };
const emojiTitle = '🗓️ Delivery Roadmap';
const project = { id: 'PVT_fixture', url: 'https://github.com/orgs/fixture/projects/1', updatedAt: '2026-12-21T00:00:00Z' };
const root = p => ({ data: { organization: { projectV2: { ...project, ...p } } } });
const list = (...nodes) => root({ views: { totalCount: nodes.length, pageInfo: { hasNextPage: false }, nodes } });
const ack = { data: { updateProjectV2View: { projectV2View: { id: original.id } } } };
const makeApi = (answers, calls) => makeProjectViewApi({ ownerRoot: () => 'organization',
  gql: (query, ...args) => { calls.push({ query, args }); return answers.shift(); } });

test('title-only rename sends exact Unicode by variable and checks ID, number, layout and filter', () => {
  const calls = [];
  const api = makeApi([list(original), ack, root({ view: { ...original, name: emojiTitle } })], calls);
  const out = api.renameView('fixture', 1, { viewName: original.name, name: emojiTitle });
  assert.equal(out.view.name, emojiTitle);
  assert.equal(out.view.url, project.url + '/views/4');
  assert.equal(out.verified, true);
  assert.equal(out.changed, true);
  assert.deepEqual(out.verifiedFields, ['id', 'number', 'name', 'layout', 'filter']);
  assert.ok(out.unverifiedFields.includes('date bindings'));
  assert.deepEqual(calls[1].args, ['-f', 'viewId=' + original.id, '-f', 'name=' + emojiTitle]);
  assert.match(calls[1].query, /input: \{viewId:\$viewId, name:\$name\}/);
  assert.doesNotMatch(calls[0].query, /configuration|sortByFields/);
  assert.match(calls[2].query, /view\(number:\$viewNumber\)/);
});

test('no duplicate, stale, or already-applied mutation can run', () => {
  for (const [nodes, name, expected] of [
    [[original, { ...original, id: 'PVTV_other' }], emojiTitle, /exact current title/],
    [[{ ...original, name: emojiTitle }], emojiTitle, /exact current title/],
    [[original], original.name, false],
  ]) {
    const calls = [];
    const api = makeApi([list(...nodes)], calls);
    const invoke = () => api.renameView('fixture', 1, { viewName: original.name, name });
    if (expected instanceof RegExp) assert.throws(invoke, expected);
    else assert.equal(invoke().changed, expected);
    assert.equal(calls.length, 1);
  }
});

test('refuses lost acknowledgement and mismatched readback without retrying', () => {
  for (const [answers, pattern, length] of [
    [[list(original), {}], /not acknowledged/, 2],
    [[list(original), ack, root({ view: { ...original, name: emojiTitle.replace('️', '') } })], /readback failed/, 3],
    [[list(original), ack, root({ view: { ...original, name: emojiTitle, filter: '' } })], /readback failed/, 3],
  ]) {
    const calls = [];
    assert.throws(() => makeApi(answers, calls).renameView('fixture', 1, { viewName: original.name, name: emojiTitle }), pattern);
    assert.equal(calls.length, length);
  }
});

function runCli(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/projects.mjs', 'call', 'gh_project_view_edit', ...args],
      { env, stdio: ['pipe', 'pipe', 'pipe'], timeout: 20_000 });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', status => resolve({ status, stdout, stderr }));
    child.stdin.end(JSON.stringify({ owner: 'fixture', number: 1, viewName: original.name, name: emojiTitle }));
  });
}

test('actual CLI via stdio MCP and direct API backend, entirely on loopback', async () => {
  const calls = [];
  let current = { ...original };
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let payload;
    if (req.url === '/users/fixture') payload = { type: 'Organization' };
    else if (req.url === '/graphql') {
      const { query, variables } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      calls.push({ query, variables });
      if (query.includes('query ProjectViewTitles')) payload = list(current);
      else if (query.includes('mutation RenameProjectView')) {
        current = { ...current, name: variables.name };
        payload = ack;
      } else if (query.includes('query ProjectViewTitle')) payload = root({ view: current });
    }
    if (!payload) res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(payload ?? { error: 'unexpected fixture request' }));
  });
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const env = { ...process.env, GH_PROJECTS_BACKEND: 'api', GH_PROJECTS_TOKEN: 'offline-fixture',
    GH_PROJECTS_API_URL: 'http://127.0.0.1:' + server.address().port, GH_PROJECTS_MCP_URL: '' };
  try {
    assert.equal((await runCli([], env)).status, 1);
    assert.equal(calls.length, 0, 'no GitHub request before exact-write approval');
    const result = await runCli(['--approve-write'], env);
    assert.equal(result.status, 0, result.stderr);
    const receipt = JSON.parse(JSON.parse(result.stdout).content[0].text);
    assert.equal(receipt.view.name, emojiTitle);
    assert.equal(receipt.verified, true);
    assert.equal(calls.length, 3);
    assert.deepEqual(calls[1].variables, { viewId: original.id, name: emojiTitle });
    assert.deepEqual(calls[2].variables, { login: 'fixture', number: 1, viewNumber: 4 });
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
