import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GhCliBackend, GitHubApiBackend } from '../lib/github-backend.mjs';
import { withRequestBackend } from '../lib/request-context.mjs';
import { registerIssueInspectTools } from '../lib/tools-issue-inspect.mjs';

const issue = {
  number: 7, node_id: 'I_7', title: 'Study', html_url: 'https://github.com/o/r/issues/7',
  state: 'closed', state_reason: 'not_planned', labels: ['one', { name: 'two' }],
  assignees: [{ login: 'tester' }], type: { id: 3, name: 'Task' },
  milestone: { number: 2, title: 'M2' },
};
const empty = { nodes: [], totalCount: 0, pageInfo: { hasNextPage: false, endCursor: null } };
const tree = {
  parent: null, subIssuesSummary: { completed: 0, total: 101, percentCompleted: 0 },
  subIssues: { totalCount: 101, pageInfo: { hasNextPage: true, endCursor: 'more' }, nodes: [{ id: 'I_8' }] },
};
function call(backend) {
  let handler;
  registerIssueInspectTools({ tool(name, _desc, _schema, fn) {
    assert.equal(name, 'gh_issue_inspect');
    handler = fn;
  } });
  return withRequestBackend(backend, () => handler({ owner: 'o', repo: 'r', number: 7 }));
}

test('inspect uses REST and independent read-only GraphQL probes on both backends', async () => {
  function response(query) {
    assert.match(query, /^query/);
    assert.match(query, /subIssues/);
    return { data: { node: tree } };
  }
  const cli = new GhCliBackend({ spawn(cmd, args) {
    assert.equal(cmd, 'gh');
    assert.equal(args[0], 'api');
    const data = args[1] === 'graphql' ? response(args[3].slice(6)) : args[1].includes('/dependencies/') ? [] : issue;
    return { stdout: JSON.stringify(data), stderr: '', status: 0 };
  } });
  const api = new GitHubApiBackend({ token: 'test', request({ method, url, body }) {
    if (method === 'GET') {
      if (/dependencies\/(blocked_by|blocking)\?per_page=100&page=1$/.test(url)) return [];
      assert.match(url, /repos\/o\/r\/issues\/7$/);
      return issue;
    }
    assert.equal(url, 'https://api.github.com/graphql');
    assert.deepEqual(body.variables, { id: 'I_7' });
    return response(body.query);
  } });
  const result = await call(api);
  assert.deepEqual(await call(cli), result);
  const data = JSON.parse(result.content[0].text);
  assert.deepEqual(data.unavailable, []);
  assert.equal(data.stateReason, 'not_planned');
  assert.deepEqual(data.labels, ['one', 'two']);
  assert.deepEqual(data.assignees, ['tester']);
  assert.deepEqual(data.type, issue.type);
  assert.deepEqual(data.milestone, issue.milestone);
  assert.deepEqual(data.subIssuesSummary, tree.subIssuesSummary);
  assert.equal(data.subIssues.pageInfo.hasNextPage, true);
  assert.equal(data.parent, null);
  assert.deepEqual(data.blockedBy, empty);
});

test('unknown metadata and forbidden dependencies remain distinct from null or empty', async () => {
  const result = await call(new GitHubApiBackend({ token: 'test', request({ method, url }) {
    if (url.includes('/blocked_by?')) throw new Error('GitHub API 403 Forbidden');
    if (url.includes('/blocking?')) throw new Error('GitHub API 404 Not Found');
    if (method === 'GET') return { ...issue, type: undefined, milestone: null, assignees: [] };
    return { data: { node: tree } };
  } }));
  const data = JSON.parse(result.content[0].text);
  assert.deepEqual(data.unavailable, ['type', 'blockedBy', 'blocking']);
  assert.equal(data.milestone, null);
  assert.deepEqual(data.assignees, []);
  assert.deepEqual(data.subIssues, tree.subIssues);
  assert.deepEqual(data.dependencyStatus, {
    blockedBy: { availability: 'unavailable', reason: 'forbidden', httpStatus: 403, pagesRead: 0 },
    blocking: { availability: 'unavailable', reason: 'not-found-or-inaccessible', httpStatus: 404, pagesRead: 0 },
  });
});

test('reject PRs before querying relationships', async () => {
  let calls = 0;
  const result = await call(new GitHubApiBackend({ token: 'test', request() {
    calls++;
    return { ...issue, pull_request: {} };
  } }));
  assert.equal(calls, 1);
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /pull request/);
});

function related(id) {
  return { id, node_id: `I_${id}`, number: id, title: `Item ${id}`,
    state: 'open', html_url: `https://github.com/other/repo/issues/${id}` };
}

test('bounded pagination returns distinct native issue links and stable IDs, not hierarchy', async () => {
  const calls = [];
  const result = await call(new GitHubApiBackend({ token: 'test', request({ method, url, body }) {
    if (method === 'POST') {
      assert.doesNotMatch(body.query, /blockedBy|blocking/);
      return { data: { node: tree } };
    }
    const endpoint = new URL(url);
    if (endpoint.pathname.endsWith('/7')) return issue;
    const n = Number(endpoint.searchParams.get('page'));
    calls.push([endpoint.pathname, n]);
    if (endpoint.pathname.endsWith('/blocked_by')) {
      return n === 1 ? Array.from({ length: 100 }, (_, i) => related(i + 100)) : [related(199), related(200)];
    }
    assert.match(endpoint.pathname, /\/blocking$/);
    return [related(400)];
  } }));
  const data = JSON.parse(result.content[0].text);
  assert.equal(data.blockedBy.totalCount, 101);
  assert.deepEqual(data.blockedBy.nodes.at(-1), {
    id: 'I_200', databaseId: 200, number: 200, title: 'Item 200',
    url: 'https://github.com/other/repo/issues/200', state: 'OPEN',
  });
  assert.equal(data.blocking.totalCount, 1);
  assert.ok(data.blockedBy.nodes.every(n => n.id !== 'I_8'));
  assert.deepEqual(calls.map(([path, n]) => [path.split('/').at(-1), n]),
    [['blocked_by', 1], ['blocked_by', 2], ['blocking', 1]]);
});

test('later error retains known nodes but does not claim a total or verified empty', async () => {
  const result = await call(new GitHubApiBackend({ token: 'test', request({ method, url }) {
    if (method === 'POST') return { data: { node: tree } };
    if (url.endsWith('/7')) return issue;
    if (url.includes('/blocking?')) return [];
    if (url.endsWith('page=1')) return Array.from({ length: 100 }, (_, i) => related(i + 100));
    throw Object.assign(new Error('not found'), { status: 404 });
  } }));
  const data = JSON.parse(result.content[0].text);
  assert.equal(data.blockedBy.nodes.length, 100);
  assert.equal(data.blockedBy.totalCount, null);
  assert.equal(data.blockedBy.pageInfo.nextPage, 2);
  assert.deepEqual(data.dependencyStatus.blockedBy, {
    availability: 'partial', reason: 'not-found-or-inaccessible', httpStatus: 404, pagesRead: 1,
  });
  assert.deepEqual(data.blocking, empty);
});

test('full pages are capped at five requests per direction, with partial result visible', async () => {
  let calls = 0;
  const result = await call(new GitHubApiBackend({ token: 'test', request({ method, url }) {
    if (method === 'POST') return { data: { node: tree } };
    if (url.endsWith('/7')) return issue;
    calls++;
    const p = Number(new URL(url).searchParams.get('page'));
    return Array.from({ length: 100 }, (_, i) => related(p * 100 + i));
  } }));
  const data = JSON.parse(result.content[0].text);
  assert.equal(calls, 10);
  assert.equal(data.blockedBy.nodes.length, 500);
  assert.equal(data.blockedBy.pageInfo.nextPage, 6);
  assert.equal(data.blockedBy.totalCount, null);
  assert.equal(data.dependencyStatus.blocking.reason, 'page-limit');
});
