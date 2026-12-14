import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { listGitHubMcpProjects } from '../lib/github-mcp-project-list.mjs';
import { createMcpServer } from '../lib/server-factory.mjs';

const owner = 'EMBLEM-NLP';
const token = 'test-projects-token';

function mockGitHubMcp(calls, pages, account = { login: owner, type: 'Organization' }) {
  return async (url, init) => {
    assert.equal(init.redirect, 'error');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + token);
    if (String(url) === 'https://api.github.com/users/' + account.login) {
      return new Response(JSON.stringify(account));
    }
    assert.equal(String(url), 'https://api.githubcopilot.com/mcp/x/projects/readonly');
    if (init.method === 'GET') return new Response(null, { status: 405 });

    const request = JSON.parse(init.body);
    if (request.id === undefined) return new Response(null, { status: 202 });

    let result;
    if (request.method === 'initialize') {
      result = {
        protocolVersion: request.params.protocolVersion,
        serverInfo: { name: 'github-projects-fixture', version: '1.0.0' },
        capabilities: { tools: {} },
      };
    } else {
      assert.equal(request.method, 'tools/call');
      assert.equal(request.params.name, 'projects_list');
      result = pages[calls.length];
      calls.push(request.params.arguments);
      assert.ok(result, 'unexpected projects_list call');
    }
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }), {
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

function textPage(page) {
  return { content: [{ type: 'text', text: JSON.stringify(page) }] };
}

async function callProjectList(fetchRequest, login = owner) {
  const server = createMcpServer({
    listProjects: login => listGitHubMcpProjects(login, { token, fetchRequest }),
  });
  const client = new Client({ name: 'project-list-test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    return await client.callTool({ name: 'gh_project_list', arguments: { owner: login } });
  } finally {
    await client.close();
    await server.close();
  }
}

test('gh_project_list maps GitHub MCP IDs and follows the owner-specific cursor', async () => {
  const calls = [];
  const first = {
    id: 883,
    node_id: 'PVT_project3',
    number: 3,
    title: 'Roadmap',
    owner_type: 'org',
    short_description: 'Release planning',
    public: false,
    closed_at: '0001-01-01T00:00:00Z',
    created_at: '2026-10-01T09:00:00Z',
    updated_at: '2026-11-01T09:00:00Z',
  };
  const second = {
    ...first, node_id: 'PVT_project4', number: 4, closed_at: '2026-11-15T09:00:00Z',
  };
  const result = await callProjectList(mockGitHubMcp(calls, [
    textPage({ projects: [first], pageInfo: { hasNextPage: true, nextCursor: 'page-two' } }),
    { content: [], structuredContent: { projects: [second], pageInfo: { hasNextPage: false } } },
  ]));

  assert.equal(result.isError, undefined);
  assert.deepEqual(calls, [
    { method: 'list_projects', owner, owner_type: 'org', perPage: 50 },
    { method: 'list_projects', owner, owner_type: 'org', perPage: 50, after: 'page-two' },
  ]);
  const payload = JSON.parse(result.content[0].text);
  assert.equal(payload.totalCount, 2);
  assert.deepEqual(payload.projects[0], {
    id: first.node_id,
    number: first.number,
    title: first.title,
    shortDescription: first.short_description,
    readme: null,
    closed: false,
    public: first.public,
    url: 'https://github.com/orgs/EMBLEM-NLP/projects/3',
    createdAt: first.created_at,
    updatedAt: first.updated_at,
  });
  assert.equal(payload.projects[1].closed, true);
});

test('gh_project_list specifies the user route for a personal Projects owner', async () => {
  const calls = [];
  const login = 'octocat';
  const result = await callProjectList(mockGitHubMcp(calls, [
    textPage({
      projects: [{ node_id: 'PVT_user', number: 1, title: 'Personal project' }],
      pageInfo: { hasNextPage: false },
    }),
  ], { login, type: 'User' }), login);

  assert.deepEqual(calls, [{ method: 'list_projects', owner: login, owner_type: 'user', perPage: 50 }]);
  assert.equal(JSON.parse(result.content[0].text).projects[0].url, 'https://github.com/users/octocat/projects/1');
});

test('gh_project_list accepts the hosted empty result', async () => {
  const result = await callProjectList(mockGitHubMcp([], [
    textPage({ projects: null, pageInfo: { hasNextPage: false } }),
  ]));
  assert.deepEqual(JSON.parse(result.content[0].text), { projects: [], totalCount: 0 });
});

test('gh_project_list reports a hosted pagination failure as a tool error', async () => {
  const result = await callProjectList(mockGitHubMcp([], [
    textPage({ projects: [], pageInfo: { hasNextPage: true } }),
  ]));
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /pagination cursor/);
});

test('gh_project_list redacts the Projects credential in a hosted tool error', async () => {
  const result = await callProjectList(mockGitHubMcp([], [
    { isError: true, content: [{ type: 'text', text: 'Rejected ' + token }] },
  ]));
  assert.equal(result.isError, true);
  assert.equal(result.content[0].text, 'GitHub Projects MCP: Rejected ***REDACTED***');
});
