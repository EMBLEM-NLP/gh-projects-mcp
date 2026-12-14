import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerProjectSnapshot, summarizeSnapshot } from '../lib/tools-project-snapshot.mjs';

const input = { owner: 'example', number: 7, limit: 2, statusField: 'Status' };
const item = (id, optionId, name) => ({
  id, type: 'DRAFT_ISSUE', isArchived: false, status: optionId ? { optionId, name } : null,
  content: { id: id + '-draft', title: 'Synthetic title' },
});
function fixture({ items = [], totalCount = items.length, hasNextPage = false, endCursor = null } = {}) {
  return { repositoryOwner: { login: 'example', projectV2: {
    id: 'synthetic-board', number: 7, title: 'Test Board', public: false,
    fields: { totalCount: 26, pageInfo: { hasNextPage: true }, nodes: [{ id: 'f1' }, null] },
    views: { totalCount: 1, pageInfo: { hasNextPage: false }, nodes: [{ id: 'v1' }] },
    items: { totalCount, pageInfo: { hasNextPage, endCursor }, nodes: items },
  } } };
}

test('status counts group by option ID and only describe the current page', () => {
  const result = summarizeSnapshot(fixture({
    items: [item('a', '1', 'Done'), item('b', '2', 'Done'), item('c'), item('d', '1', 'Done')],
    totalCount: 8, hasNextPage: true, endCursor: 'next',
  }), input);
  assert.equal(result.project.visibility, 'PRIVATE');
  assert.equal(result.fields.truncated, true);
  assert.equal(result.items.nextCursor, 'next');
  assert.equal(result.statusCounts.scope, 'returned_items_only');
  assert.equal(result.statusCounts.completeForQuery, false);
  assert.equal(result.statusCounts.unassignedOrUnavailable, 1);
  assert.deepEqual(result.statusCounts.byStatus.map((x) => [x.optionId, x.count]), [['1', 2], ['2', 1]]);
});

test('empty query is complete, but a last page with a cursor is not a board total', () => {
  assert.equal(summarizeSnapshot(fixture(), { ...input, query: 'status:Done' }).statusCounts.completeForQuery, true);
  assert.equal(summarizeSnapshot(fixture(), { ...input, cursor: 'prior' }).statusCounts.completeForQuery, false);
});

test('refuses missing boards, incomplete payloads, and broken pagination', () => {
  assert.throws(() => summarizeSnapshot({}, input), /not found or not accessible/);
  assert.throws(() => summarizeSnapshot({ repositoryOwner: { projectV2: {} } }, input), /incomplete/);
  assert.throws(() => summarizeSnapshot(fixture({ hasNextPage: true }), input), /usable next cursor/);
  assert.throws(() => summarizeSnapshot(fixture({ hasNextPage: true, endCursor: 'same' }), { ...input, cursor: 'same' }), /usable next cursor/);
});

test('MCP registers one read-only operation and forwards filters as variables', async () => {
  const server = new McpServer({ name: 'snapshot-fixture', version: '1.0.0' });
  const client = new Client({ name: 'snapshot-test', version: '1.0.0' });
  const calls = [];
  registerProjectSnapshot(server, {
    gql: (query, ...vars) => { calls.push({ query, vars }); return { data: fixture() }; },
    safe: async (fn) => {
      try { return await fn(); } catch (err) { return { isError: true, content: [{ type: 'text', text: err.message }] }; }
    },
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverSide);
    await client.connect(clientSide);
    const { tools } = await client.listTools();
    assert.equal(tools[0].annotations.readOnlyHint, true);
    const args = { ...input, cursor: 'prior', query: 'status:"In Progress"' };
    const result = await client.callTool({ name: 'gh_project_snapshot', arguments: args });
    assert.equal(result.isError ?? false, false);
    assert.equal(calls.length, 1);
    assert.match(calls[0].query, /^\s*query ProjectSnapshot/);
    assert.doesNotMatch(calls[0].query, /In Progress|mutation/);
    assert(calls[0].vars.includes('filter=status:"In Progress"'));
    assert(calls[0].vars.includes('after=prior'));
    const bad = await client.callTool({ name: 'gh_project_snapshot', arguments: { ...input, limit: 51 } });
    assert.equal(bad.isError, true);
    assert.equal(calls.length, 1);
  } finally {
    await client.close();
    await server.close();
  }
});

test('snapshot normalizes conflicting GraphQL PR and issue state enum types', () => {
  const result = summarizeSnapshot(fixture({items:[
    {...item('p'),content:{id:'pr',prState:'MERGED'}},
    {...item('i'),content:{id:'issue',state:'OPEN'}},
  ]}),input);
  assert.deepEqual(result.items.nodes.map(i=>i.content),[{id:'pr',state:'MERGED'},{id:'issue',state:'OPEN'}]);
});
