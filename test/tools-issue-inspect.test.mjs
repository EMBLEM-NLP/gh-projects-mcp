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
    return { data: { node: query.includes('subIssues') ? tree : { blockedBy: empty, blocking: empty } } };
  }
  const cli = new GhCliBackend({ spawn(cmd, args) {
    assert.equal(cmd, 'gh');
    assert.equal(args[0], 'api');
    const data = args[1] === 'graphql' ? response(args[3].slice(6)) : issue;
    return { stdout: JSON.stringify(data), stderr: '', status: 0 };
  } });
  const api = new GitHubApiBackend({ token: 'test', request({ method, url, body }) {
    if (method === 'GET') {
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
  const result = await call(new GitHubApiBackend({ token: 'test', request({ method, body }) {
    if (method === 'GET') return { ...issue, type: undefined, milestone: null, assignees: [] };
    if (body.query.includes('blockedBy')) throw new Error('forbidden');
    return { data: { node: tree } };
  } }));
  const data = JSON.parse(result.content[0].text);
  assert.deepEqual(data.unavailable, ['type', 'blockedBy', 'blocking']);
  assert.equal(data.milestone, null);
  assert.deepEqual(data.assignees, []);
  assert.deepEqual(data.subIssues, tree.subIssues);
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
