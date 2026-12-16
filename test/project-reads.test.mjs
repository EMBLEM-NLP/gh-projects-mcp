import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schema } from '@octokit/graphql-schema';
import { buildSchema, parse, validate } from 'graphql';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { GitHubApiBackend, GhCliBackend } from '../lib/github-backend.mjs';
import { setBackendForTests, resetBackendForTests } from '../lib/gql.mjs';
import { createMcpServer } from '../lib/server-factory.mjs';
import { ProjectApiCompat } from '../lib/project-api-compat.mjs';
import { makeProjectViewApi } from '../lib/view-api.mjs';

const github = buildSchema(schema.idl);
function check(query) {
  const errors = validate(github, parse(query));
  assert.deepEqual(
    errors.map((e) => e.message),
    [],
  );
}
const connection = (nodes, totalCount = nodes.length, endCursor = null) => ({
  nodes,
  totalCount,
  pageInfo: { hasNextPage: endCursor !== null, endCursor },
});
const project = (key, value, root = 'organization', id = 'P') => ({
  data: { [root]: { projectV2: { id, updatedAt: 'T', [key]: value } } },
});
const row = (id, isArchived = false) => ({ id, isArchived, fieldValues: connection([]) });
const args = { owner: 'Example', number: 1 };
const json = (data) => ({ status: 0, stderr: '', stdout: JSON.stringify(data) });

async function tools(t, backend) {
  setBackendForTests(backend);
  t.after(resetBackendForTests);
  const client = new Client({ name: 'read-test', version: '1' });
  const server = createMcpServer();
  const [tx, rx] = InMemoryTransport.createLinkedPair();
  t.after(async () => {
    await client.close();
    await server.close();
  });
  await server.connect(rx);
  await client.connect(tx);
  return async (name, options = {}) => {
    const result = await client.callTool({ name, arguments: { ...args, ...options } });
    return { ...result, data: result.isError ? undefined : JSON.parse(result.content[0].text) };
  };
}

for (const root of ['organization', 'user']) {
  test(root + ' item query validates against GitHub and maps mixed states without leaking aliases', () => {
    const nodes = [
      { ...row('I'), content: { __typename: 'Issue', state: 'CLOSED' } },
      { ...row('PR'), content: { __typename: 'PullRequest', prState: 'MERGED' } },
      { ...row('D'), content: { __typename: 'DraftIssue', title: 'Draft' } },
      { ...row('R'), content: null },
    ];
    const api = new ProjectApiCompat({
      ownerRoot: () => root,
      graphql(query) {
        check(query);
        return project('items', connection(nodes), root);
      },
    });
    const out = api.itemList('Example', 1);
    assert.deepEqual(
      out.items.map((r) => r.content?.state),
      ['CLOSED', 'MERGED', undefined, undefined],
    );
    assert.equal('prState' in out.items[1].content, false);
    assert.equal(out.items[3].content, null);
    assert.equal(out.complete, true);
  });

  test(root + ' view enumeration visits page two and reconciles IDs', () => {
    const all = Array.from({ length: 101 }, (_, i) => ({ id: 'V' + i, name: 'View ' + i }));
    let calls = 0;
    const api = makeProjectViewApi({
      ownerRoot: () => root,
      gql(query, ...variables) {
        check(query);
        calls++;
        if (calls === 1) return project('views', connection(all.slice(0, 100), 101, 'NEXT'), root);
        assert.equal(calls, 2);
        assert.ok(variables.includes('after=NEXT'));
        return project('views', connection(all.slice(100), 101), root);
      },
    });
    const { view, project: board } = api.findView('Example', 1, { viewId: 'V100' });
    assert.equal(view.name, 'View 100');
    assert.equal(board.views.length, 101);
  });
}

test('legacy gh-cli retains its array and warns when 2 of 37 items are returned', async (t) => {
  const call = await tools(
    t,
    new GhCliBackend({
      spawn: (_, argv) => {
        assert.deepEqual(argv.slice(0, 2), ['project', 'item-list']);
        return json({ items: [{ id: 'A' }, { id: 'B' }], totalCount: 37 });
      },
    }),
  );
  const r = await call('gh_project_item_list', { limit: 2 });
  assert.deepEqual(r.data, [{ id: 'A' }, { id: 'B' }]);
  assert.deepEqual(r.structuredContent.items, r.data);
  assert.equal(r.structuredContent.totalCount, 37);
  assert.equal(r.structuredContent.returnedCount, 2);
  assert.equal(r.structuredContent.complete, false);
  assert.equal(r.structuredContent.nextCursor, null);
  assert.match(r.content[1].text, /pageSize/);
});

test('legacy CLI never invents a total for an array-only response or accepts invalid lists', async (t) => {
  const responses = [
    [],
    { items: [], totalCount: 0 },
    { items: null },
    { items: [{ id: 'A' }, { id: 'A' }], totalCount: 2 },
  ];
  const call = await tools(t, new GhCliBackend({ spawn: () => json(responses.shift()) }));
  const unknown = await call('gh_project_item_list');
  assert.equal(unknown.structuredContent.totalCount, null);
  assert.equal(unknown.structuredContent.complete, false);
  const empty = await call('gh_project_item_list');
  assert.equal(empty.structuredContent.complete, true);
  assert.equal(empty.content.length, 1);
  for (let i = 0; i < 2; i++) assert.equal((await call('gh_project_item_list')).isError, true);
});

test('direct API reports the legacy bound and follows page cursors beyond 200 without changing filters', async (t) => {
  const nodes = Array.from({ length: 201 }, (_, i) => row('I' + i));
  const calls = [];
  const call = await tools(
    t,
    new GitHubApiBackend({
      token: 'fixture',
      request: ({ method, body }) => {
        if (method === 'GET') return { type: 'Organization' };
        check(body.query);
        const { first, after, filter } = body.variables;
        assert.equal(filter, 'status:Todo');
        calls.push([first, after]);
        const i = Number(after || 0);
        return project(
          'items',
          connection(nodes.slice(i, i + first), 201, i + first < 201 ? String(i + first) : null),
        );
      },
    }),
  );
  const query = 'status:Todo';
  const legacy = await call('gh_project_item_list', { query });
  assert.equal(legacy.data.length, 200);
  assert.equal(legacy.structuredContent.totalCount, 201);
  assert.equal(legacy.structuredContent.nextCursor, '200');
  const tail = await call('gh_project_item_list', { query, cursor: '200', pageSize: 5 });
  assert.equal(tail.data.items[0].id, 'I200');
  assert.equal(tail.data.nextCursor, null);
  assert.equal(tail.data.hasNextPage, false);
  assert.equal(tail.data.complete, false);
  assert.deepEqual(calls, [
    [100, null],
    [100, '100'],
    [5, '200'],
  ]);
});

test('explicit CLI pages use typed GraphQL variables and preserve archive scope and field bounds', async (t) => {
  const query = 'status:"In progress"';
  const call = await tools(
    t,
    new GhCliBackend({
      spawn: (_, argv) => {
        if (argv[1] === 'users/Example') return { status: 0, stdout: 'User', stderr: '' };
        assert.deepEqual(argv.slice(0, 2), ['api', 'graphql']);
        const doc = argv.find((s) => s.startsWith('query=')).slice(6);
        check(doc);
        assert.match(doc, /archivedStates:\s*\[ARCHIVED\]/);
        assert.equal(argv.filter((s) => s.startsWith('query=')).length, 1);
        assert.ok(argv.includes('filter=' + query));
        assert.ok(argv.includes('first=1'));
        return json(
          project(
            'items',
            connection(
              [
                {
                  ...row('A', true),
                  content: { __typename: 'PullRequest', prState: 'OPEN' },
                  fieldValues: connection([{ __typename: 'ProjectV2ItemFieldTextValue', text: 'x' }], 2, 'F'),
                },
              ],
              2,
              'C',
            ),
            'user',
          ),
        );
      },
    }),
  );
  const result = await call('gh_project_item_list', { archive: 'archived', pageSize: 1, query });
  assert.ok(!result.isError, result.content[0].text);
  const { items, archive, hasNextPage, nextCursor, totalCount } = result.data;
  assert.deepEqual([archive, hasNextPage, nextCursor, totalCount], ['archived', true, 'C', 2]);
  assert.equal(items[0].content.state, 'OPEN');
  assert.equal(items[0].fieldValues[0].text, 'x');
  assert.equal(items[0].fieldValuesPage.complete, false);
  assert.equal(items[0].fieldValuesPage.totalCount, 2);
  assert.equal(items[0].fieldValuesPage.nextCursor, 'F');
});

test('invalid item controls fail before requesting project data', async (t) => {
  let calls = 0;
  const call = await tools(t, {
    kind: 'gh-cli',
    gh() {
      calls++;
    },
    gql() {
      calls++;
    },
  });
  for (const opts of [
    { limit: 0 },
    { limit: 1.2 },
    { pageSize: 101 },
    { cursor: '' },
    { pageSize: 10, limit: 5 },
    { archive: 'any' },
  ]) {
    assert.equal((await call('gh_project_item_list', opts)).isError, true);
  }
  assert.equal(calls, 0);
});

test('project detail retains primary views on failed enrichment and marks unavailable data explicitly', async (t) => {
  const first = [{ id: 'known', name: 'Known view' }];
  const primary = [{ id: 'P', views: first }, { id: 'P' }, null];
  const call = await tools(t, {
    kind: 'gh-cli',
    gh(...argv) {
      return argv[0] === 'api' ? { stdout: 'Organization' } : json(primary.shift());
    },
    gql() {
      throw new Error('sensitive upstream detail');
    },
  });
  const retained = await call('gh_project_view');
  assert.deepEqual(retained.data.views, first);
  assert.equal(retained.data.viewsComplete, false);
  assert.doesNotMatch(retained.content[0].text, /sensitive upstream detail/);
  const unavailable = await call('gh_project_view');
  assert.equal(unavailable.data.views, null);
  assert.equal(unavailable.data.viewsComplete, false);
  assert.ok(unavailable.data.viewsError);
  assert.equal((await call('gh_project_views_list')).isError, true);
  assert.equal((await call('gh_project_view')).isError, true);
});

test('view listing distinguishes an empty connection from denied, malformed and partial responses', async (t) => {
  const pages = [
    project('views', connection([])),
    { data: { organization: { projectV2: null } } },
    project('views', null),
    project('views', { nodes: [] }),
    { ...project('views', connection([])), errors: [{ message: 'denied' }] },
    project('views', connection([null])),
    project('views', connection([], 1)),
  ];
  const call = await tools(t, {
    kind: 'gh-cli',
    gh: () => ({ stdout: 'Organization' }),
    gql: () => pages.shift(),
  });
  assert.deepEqual((await call('gh_project_views_list')).data, []);
  for (let i = pages.length; i > 0; i--) assert.equal((await call('gh_project_views_list')).isError, true);
});

test('project detail and view listing share complete multi-page reads and reject a different project', async (t) => {
  const pages = [
    project('views', connection([{ id: 'a' }], 2, 'v')),
    project('views', connection([{ id: 'b' }], 2)),
  ];
  const results = [
    ...pages,
    ...pages,
    project('views', connection([{ id: 'foreign' }]), 'organization', 'other'),
  ];
  const call = await tools(t, {
    kind: 'gh-cli',
    gh: (cmd) => (cmd === 'api' ? { stdout: 'Organization' } : json({ id: 'P' })),
    gql: () => results.shift(),
  });
  const detail = await call('gh_project_view');
  assert.equal(detail.data.viewsComplete, true);
  assert.equal(detail.data.viewsTotalCount, 2);
  assert.deepEqual(detail.data.views, (await call('gh_project_views_list')).data);
  const mismatch = await call('gh_project_view');
  assert.equal(mismatch.data.viewsComplete, false);
  assert.equal(mismatch.data.views, null);
});

test('item reads reject missing projects, count drift, cursor cycles, identity changes, duplicate rows and archive leaks', () => {
  const first = project('items', connection([row('a')], 3, 'C'));
  const response = (conn) => project('items', conn);
  for (const pages of [
    [{ data: { organization: { projectV2: null } } }],
    [{ ...first, errors: [{}] }],
    [response(connection([row('a', true)]))],
    [response(connection([row('a')], 2))],
    [response(connection([row('a')], 2, ''))],
    [first, response(connection([row('b')], 3, 'C'))],
    [first, response(connection([row('a'), row('b')], 3))],
    [first, response(connection([row('b')], 2))],
    [first, project('items', connection([row('b'), row('c')], 3), 'organization', 'other')],
  ]) {
    const api = new ProjectApiCompat({ ownerRoot: () => 'organization', graphql: () => pages.shift() });
    assert.throws(() => api.itemList('Example', 1));
  }
});

test('archive all returns active and archived rows with independent row and field-value completeness', async (t) => {
  const call = await tools(
    t,
    new GitHubApiBackend({
      token: 'fixture',
      request: ({ method, body }) => {
        if (method === 'GET') return { type: 'User' };
        check(body.query);
        assert.match(body.query, /archivedStates:\s*\[ARCHIVED,NOT_ARCHIVED\]/);
        assert.equal(body.variables.first, 100);
        const many = Array.from({ length: 100 }, (_, i) => ({
          __typename: 'ProjectV2ItemFieldTextValue',
          text: String(i),
        }));
        return project(
          'items',
          connection([row('a'), { ...row('b', true), fieldValues: connection(many, 101, 'after100') }]),
          'user',
        );
      },
    }),
  );
  const { data } = await call('gh_project_item_list', { archive: 'all' });
  assert.equal(data.projectId, 'P');
  assert.equal(data.projectUpdatedAt, 'T');
  assert.equal(data.complete, true);
  assert.deepEqual(
    data.items.map((r) => r.fieldValuesPage.complete),
    [true, false],
  );
  assert.equal(data.items[1].fieldValuesPage.nextCursor, 'after100');
});

test('a contradictory empty view read cannot discard the primary API preview', async (t) => {
  const preview = [{ id: 'known', name: 'primary view' }];
  const call = await tools(
    t,
    new GitHubApiBackend({
      token: 'fixture',
      request: ({ method, body }) => {
        if (method === 'GET') return { type: 'Organization' };
        check(body.query);
        return body.query.includes('query ProjectViews')
          ? project('views', connection([]))
          : project('views', connection(preview, 22, 'preview-end'));
      },
    }),
  );
  const { data } = await call('gh_project_view');
  assert.deepEqual(data.views, preview);
  assert.equal(data.viewsTotalCount, 22);
  assert.equal(data.viewsComplete, false);
});

test('view membership completeness is separate from bounded field and group settings', async (t) => {
  const views = connection([
    {
      id: 'v',
      configuration: { visibleFields: connection([{ id: 'f' }], 2, 'next') },
      groupByFields: connection([]),
      verticalGroupByFields: connection([null]),
    },
  ]);
  const call = await tools(t, {
    kind: 'gh-cli',
    gh: () => ({ stdout: 'Organization' }),
    gql: () => project('views', views),
  });
  const {
    data: [view],
  } = await call('gh_project_views_list');
  assert.equal(view.visibleFieldsComplete, false);
  assert.equal(view.groupByFieldsComplete, true);
  assert.equal(view.verticalGroupByFieldsComplete, false);
});

test('a failed later page cannot be used as proof of absence for view mutations', () => {
  const queryLog = [];
  const api = makeProjectViewApi({
    ownerRoot: () => 'organization',
    gql(query) {
      queryLog.push(query);
      return queryLog.length === 1
        ? project('views', connection([{ id: 'V', name: 'Known' }], 2, 'C'))
        : project('views', connection([{ id: 'other' }], 2), 'organization', 'changed');
    },
  });
  assert.throws(() => api.deleteView('Example', 1, { viewId: 'V' }), /changed/);
  assert.equal(queryLog.length, 2);
  assert.ok(queryLog.every((doc) => !doc.includes('mutation')));
});
