import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerProjectAdminTools } from '../lib/tools-project-admin.mjs';
const board = { owner: 'org', number: 2 };
const yes = { ...board, confirm: true };
const page = (nodes, more = false) => ({ nodes, pageInfo: { hasNextPage: more, endCursor: 'second' } });
const field = { id: 'source' };
const attachment = { id: 'wrapper', isIssueField: true, issueField: field };

function harness(reply) {
  const handlers = {},
    calls = [];
  registerProjectAdminTools(
    {
      tool(name, d, s, fn) {
        handlers[name] = fn;
      },
    },
    (query, ...flags) => {
      const vars = Object.fromEntries(flags.filter((_, i) => i % 2).map((pair) => pair.split('=')));
      calls.push({ query, vars });
      const data =
        reply?.(query, vars) ??
        (query.includes('repositoryOwner')
          ? { repositoryOwner: { __typename: 'Organization', projectV2: { id: 'P' } } }
          : query.includes('team(slug')
            ? { organization: { team: { id: 'T' } } }
            : query.includes('repository(owner')
              ? { repository: { id: 'R' } }
              : query.includes('user(login')
                ? { user: { id: 'U' } }
                : query.includes('issueFields(')
                  ? { organization: { issueFields: page([field]) } }
                  : query.includes('updateProjectV2Collaborators')
                    ? { updateProjectV2Collaborators: { collaborators: { nodes: [{ id: vars.actor }] } } }
                    : null);
      assert.ok(data, query);
      return { data };
    },
  );
  return { calls, call: (tool, args) => handlers['gh_project_' + tool](args) };
}
const output = (r) => {
  assert.ok(!r.isError, r.content[0].text);
  return JSON.parse(r.content[0].text);
};
test('team and repository links and unlinks are scoped to one exact target', async () => {
  for (const key of ['repo', 'team'])
    for (const op of ['link', 'unlink']) {
      const { call } = harness((q, v) => {
        if (q.startsWith('mutation')) {
          const kind = key === 'team' ? 'Team' : 'Repository';
          return {
            [op + 'ProjectV2' + (op === 'link' ? 'To' : 'From') + kind]: {
              [kind.toLowerCase()]: { id: v.target },
            },
          };
        }
      });
      assert.equal(output(await call(op, { ...yes, [key]: 'org/name' })).target, key === 'repo' ? 'R' : 'T');
    }
});
test('invalid combinations and absent approvals fail before a GitHub request', async () => {
  const { call, calls } = harness();
  for (const [op, params] of [
    ['unlink', board],
    ['link', { ...board, team: 'other/name' }],
    ['link', { ...board, repo: 'o/r', team: 'org/t' }],
    ['issue_field_set', board],
    ['collaborator_set', board],
    ['collaborator_set', { ...yes, user: 'a', teamSlug: 'b' }],
  ])
    assert.ok((await call(op, params)).isError);
  assert.equal(calls.length, 0);
});
test('access reads expose linked teams separately from unavailable grants and handle pagination', async () => {
  const { call } = harness((q, v) =>
    q.includes('teams(') ? { node: { teams: page([{ id: v.cursor || 'first' }], !v.cursor) } } : undefined,
  );
  const result = output(await call('access', board));
  assert.equal(result.linkedTeams.length, 2);
  assert.deepEqual(result.unavailable, ['directCollaboratorRoles']);
});
test('one user or team per role request without replaying other grants', async () => {
  for (const actor of ['user', 'teamSlug']) {
    const { call, calls } = harness();
    assert.equal(
      output(await call('collaborator_set', { ...yes, [actor]: 'demo', role: 'WRITER' })).roleVerified,
      false,
    );
    assert.match(calls.at(-1).query, /collaborators:\[\{(user|team)Id:\$actor,role:\$role\}\]/);
    assert.equal(calls.at(-1).vars.actor, actor === 'user' ? 'U' : 'T');
  }
});
test('attachment verifies source and wrapper IDs and refuses a local field', async () => {
  let attached = false;
  const { call, calls } = harness((q) => {
    if (q.includes('fields('))
      return { node: { fields: page([{ id: 'local', isIssueField: false }, ...(attached ? [attachment] : [])]) } };
    if (q.startsWith('mutation')) {
      attached = q.includes('createProjectV2IssueField');
      return {};
    }
  });
  const args = { ...yes, issueFieldId: 'source', action: 'attach' };
  assert.equal(output(await call('issue_field_set', args)).changed, true);
  assert.equal(output(await call('issue_field_set', args)).changed, false);
  assert.ok((await call('issue_field_set', { ...args, action: 'detach', projectFieldId: 'local' })).isError);
  assert.equal(
    output(await call('issue_field_set', { ...args, action: 'detach', projectFieldId: 'wrapper' })).changed,
    true,
  );
  assert.equal(calls.filter((c) => c.query.startsWith('mutation')).length, 2);
});
test('permission failure reported as unavailable instead of an empty list', async () => {
  const { call } = harness(() => {
    throw Error('403 FORBIDDEN');
  });
  assert.match((await call('issue_fields', board)).content[0].text, /denied access/);
});
