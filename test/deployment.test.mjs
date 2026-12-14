import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../lib/server-factory.mjs';
import { captureRuntime, deploymentDrift } from '../lib/tools-deployment.mjs';

const commit = 'b'.repeat(40);
const time = '2026-12-14T17:00:00Z';
const env = { GH_PROJECTS_BUILD_SHA: commit, GH_PROJECTS_BUILT_AT: time,
  GH_PROJECTS_DEPLOYED_AT: time, GH_TOKEN: 'private' };

test('checkout, build, unversioned and conflicting revisions never leak environment details', () => {
  assert.deepEqual(captureRuntime(env, {}), {
    commit, source: 'build', trackedChanges: null, builtAt: time, deployedAt: time,
  });
  const bad = captureRuntime({ GH_PROJECTS_BUILD_SHA: 'private', GH_PROJECTS_BUILT_AT: 'private' }, {});
  assert.equal(bad.commit, null);
  assert.equal(bad.builtAt, null);
  assert.equal(bad.deployedAt, null);
  assert.equal(captureRuntime({}, {commit}).source, 'checkout');
  const conflict = captureRuntime(env, {commit: 'a'.repeat(40)});
  assert.equal(conflict.commit, null);
  let calls = 0;
  for (const item of [bad, conflict]) {
    assert.equal(deploymentDrift(item, () => calls++).status, 'unknown');
  }
  assert.equal(calls, 0);
});

test('drift only reads the fixed upstream, distinguishing differences from local edits', () => {
  const read = (...args) => {
    assert.deepEqual(args, ['api', '/repos/EMBLEM-NLP/gh-projects-mcp/commits/main']);
    return { stdout: JSON.stringify({sha: commit}) };
  };
  assert.equal(deploymentDrift({commit}, read).status, 'same_commit');
  assert.equal(deploymentDrift({commit, trackedChanges: true}, read).status, 'modified');
  assert.equal(deploymentDrift({commit: 'a'.repeat(40)}, read).status, 'different');
  for (const fail of [() => { throw Error('private'); }, () => ({stdout:'{"sha":"private"}'})]) {
    const report = deploymentDrift({commit}, fail);
    assert.equal(report.status, 'unknown');
    assert.equal(report.main, null);
    assert.doesNotMatch(JSON.stringify(report), /private/);
  }
});

test('actual MCP discovery matches inventory, including disabled registrations and client gaps', async t => {
  const server = createMcpServer();
  const client = new Client({name:'diagnostic-test',version:'1'});
  const [c, s] = InMemoryTransport.createLinkedPair();
  t.after(async () => { await client.close(); await server.close(); });
  await server.connect(s);
  await client.connect(c);
  const call = (name, args = {}) => client.callTool({name, arguments:args});
  const decode = r => JSON.parse(r.content[0].text);
  const tools = (await client.listTools()).tools;
  for (const name of ['gh_runtime_version','gh_tool_inventory','gh_deployment_drift']) {
    assert.equal(tools.find(tool => tool.name === name).annotations.readOnlyHint, true);
  }
  assert.equal(decode(await call('gh_runtime_version')).transport, 'stdio');
  const report = decode(await call('gh_tool_inventory'));
  assert.deepEqual(report.exposed, tools.map(t => t.name).sort());
  assert.equal(report.counts.exposed, 61);
  assert.equal(report.client, null);
  server._registeredTools.gh_issue_close.disable();
  const observed = report.exposed.filter(n => !['gh_issue_close','gh_preflight'].includes(n));
  const result = decode(await call('gh_tool_inventory', {surface:'dot',observed}));
  assert.deepEqual(result.restricted, ['gh_issue_close']);
  assert.deepEqual(result.exposed, (await client.listTools()).tools.map(t => t.name).sort());
  assert.deepEqual(result.client.missing, ['gh_preflight']);
  assert.equal(result.client.restricted, null);
  assert.equal((await call('gh_tool_inventory', {surface:'dot'})).isError, true);
  assert.equal((await call('gh_tool_inventory', {surface:'dot', observed:['gh_x','gh_x']})).isError, true);
});
