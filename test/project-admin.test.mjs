import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schema } from '@octokit/graphql-schema';
import { buildSchema, parse, validate } from 'graphql';
import { registerProjectAdminTools } from '../lib/tools-project-admin.mjs';
import { catalog } from '../lib/project-scope.mjs';

const github = buildSchema(schema.idl);
const checked = new Set();
function checkQuery(query) {
  if (checked.has(query)) return;
  assert.deepEqual(
    validate(github, parse(query)).map((error) => error.message),
    [],
  );
  checked.add(query);
}

const board = { owner: 'org', number: 2 };
const yes = { ...board, confirm: true };
const page = (nodes, totalCount = nodes.length, cursor = null) => ({
  nodes,
  totalCount,
  pageInfo: { hasNextPage: cursor !== null, endCursor: cursor },
});
const field = { id: 'source' };
const attachment = { id: 'wrapper', isIssueField: true, issueField: field };
const unrelated = { id: 'other-wrapper', isIssueField: true, issueField: { id: 'other-source' } };
const local = { id: 'local', isIssueField: false };

function harness({ reply, ownerType = 'Organization' } = {}) {
  const handlers = {},
    calls = [];
  registerProjectAdminTools(
    {
      tool(name, _description, _schema, fn) {
        handlers[name] = fn;
      },
    },
    (query, ...flags) => {
      checkQuery(query);
      const vars = Object.fromEntries(
        flags
          .filter((_, index) => index % 2)
          .map((pair) => {
            const equals = pair.indexOf('=');
            return [pair.slice(0, equals), pair.slice(equals + 1)];
          }),
      );
      calls.push({ query, vars });
      const result = reply?.(query, vars);
      if (result !== undefined) return { data: result };

      if (query.includes('query AdminProject')) {
        return {
          data: {
            repositoryOwner: {
              __typename: ownerType,
              login: 'Org',
              projectV2: { id: 'P', number: 2, public: false, viewerCanUpdate: true },
            },
          },
        };
      }
      if (query.includes('query AdminTeam')) {
        return { data: { organization: { login: 'Org', team: { id: 'T', slug: vars.slug } } } };
      }
      if (query.includes('query LinkRepository')) {
        return { data: { repository: { id: 'R', nameWithOwner: vars.owner + '/' + vars.name } } };
      }
      if (query.includes('query AdminUser')) return { data: { user: { id: 'U', login: vars.user } } };
      if (query.includes('query AvailableIssueFields')) {
        return { data: { organization: { login: 'Org', issueFields: page([field, unrelated.issueField]) } } };
      }
      if (query.includes('query AdminCollection')) {
        const key = query.match(/\bid (teams|repositories|fields)\(/)[1];
        return { data: { node: { id: 'P', [key]: page([]) } } };
      }
      if (query.includes('mutation ChangeCollaborator')) {
        return {
          data: {
            updateProjectV2Collaborators: {
              clientMutationId: vars.receipt,
              collaborators: page(vars.role === 'NONE' ? [] : [{ id: vars.actor }]),
            },
          },
        };
      }
      assert.fail('Unexpected query ' + query);
    },
  );
  return {
    calls,
    writes: () => calls.filter((c) => c.query.startsWith('mutation')),
    call: (operation, args) => handlers['gh_project_' + operation](args),
  };
}

function output(response) {
  assert.ok(!response.isError, response.content[0].text);
  return JSON.parse(response.content[0].text);
}

test('repository and team link changes are verified on a fresh connection and retain other links', async () => {
  for (const [param, kind, target, ownerType] of [
    ['repo', 'repository', 'R', 'Organization'],
    ['repo', 'repository', 'R', 'User'],
    ['team', 'team', 'T', 'Organization'],
  ]) {
    const collection = kind === 'team' ? 'teams' : 'repositories';
    const kindName = kind === 'team' ? 'Team' : 'Repository';
    const linkOp = 'linkProjectV2To' + kindName;
    const unlinkOp = 'unlinkProjectV2From' + kindName;
    const other = { id: 'unchanged' };
    let linked = false;
    const fixture = harness({
      ownerType,
      reply(query, vars) {
        if (query.includes(collection + '(first:')) {
          return { node: { id: 'P', [collection]: page([other, ...(linked ? [{ id: target }] : [])]) } };
        }
        if (query.startsWith('mutation')) {
          assert.equal(vars.id, 'P');
          assert.equal(vars.target, target);
          linked = query.includes(linkOp + '(');
          const op = linked ? linkOp : unlinkOp;
          assert.match(query, new RegExp(op + '\\('));
          return { [op]: { [kind]: { id: target } } };
        }
      },
    });
    const args = { ...yes, [param]: 'org/name' };
    assert.deepEqual(output(await fixture.call('link', args)), {
      projectId: 'P',
      target,
      linked: true,
      changed: true,
      verified: true,
    });
    assert.equal(output(await fixture.call('link', args)).changed, false);
    assert.equal(output(await fixture.call('unlink', args)).linked, false);
    assert.equal(output(await fixture.call('unlink', args)).changed, false);
    assert.equal(fixture.writes().length, 2);
    assert.equal(fixture.calls.slice(-1)[0].query.includes(collection + '(first:'), true);
  }
});

test('an acknowledged link cannot pass when readback differs or loses an unrelated link', async () => {
  for (const actual of [[], [{ id: 'R' }], [{ id: 'other' }]]) {
    let reads = 0;
    const fixture = harness({
      reply(query) {
        if (query.includes('repositories(first:')) {
          return { node: { id: 'P', repositories: page(++reads === 1 ? [{ id: 'other' }] : actual) } };
        }
        if (query.includes('mutation ChangeProjectLink'))
          return { linkProjectV2ToRepository: { repository: { id: 'R' } } };
      },
    });
    const res = await fixture.call('link', { ...board, repo: 'org/repo' });
    assert.equal(res.isError, true);
    assert.match(res.content[0].text, /change attempted/);
    assert.equal(fixture.writes().length, 1);
  }
});

test('invalid combinations and missing approvals fail before any GitHub request', async () => {
  const { call, calls } = harness();
  for (const [op, args] of [
    ['unlink', board],
    ['link', { ...board, team: 'other/name' }],
    ['link', { ...board, repo: 'o/r', team: 'org/t' }],
    ['issue_field_set', board],
    ['collaborator_set', board],
    ['collaborator_set', { ...yes, user: 'a', teamSlug: 'b' }],
  ])
    assert.ok((await call(op, args)).isError);
  assert.equal(calls.length, 0);
});

test('access reads distinguish linked teams and repositories from unavailable direct and base roles', async () => {
  const { call } = harness({
    reply(query, vars) {
      if (query.includes('teams(first:')) {
        return {
          node: { id: 'P', teams: page([{ id: vars.cursor || 'first' }], 2, vars.cursor ? null : 'second') },
        };
      }
      if (query.includes('repositories(first:')) return { node: { id: 'P', repositories: page([{ id: 'R' }]) } };
    },
  });
  const access = output(await call('access', board));
  assert.equal(access.viewerCanUpdate, true);
  assert.deepEqual(
    access.linkedTeams.map((team) => team.id),
    ['first', 'second'],
  );
  assert.deepEqual(
    access.linkedRepositories.map((repo) => repo.id),
    ['R'],
  );
  assert.deepEqual(access.unavailable, ['directCollaboratorRoles', 'organizationBaseRole']);

  const personal = harness({ ownerType: 'User' });
  assert.deepEqual(output(await personal.call('access', board)).linkedTeams, []);
  assert.ok(personal.calls.every((c) => !c.query.includes('teams(first:')));
});

test('link mutations refuse incomplete or mismatched project membership reads', async () => {
  for (const node of [
    { id: 'elsewhere', repositories: page([]) },
    { id: 'P', repositories: page([], 2) },
    { id: 'P', repositories: page([{ id: 'duplicate' }, { id: 'duplicate' }]) },
    { id: 'P', repositories: page([], 3, 'invalid') },
  ]) {
    const fixture = harness({ reply: (query) => (query.includes('repositories(first:') ? { node } : undefined) });
    assert.ok((await fixture.call('link', { ...board, repo: 'org/repo' })).isError);
    assert.equal(fixture.writes().length, 0);
  }
});

test('collaborator requests touch one exact actor and acknowledgement leaves the role unverified', async () => {
  for (const key of ['user', 'teamSlug']) {
    for (const role of ['WRITER', 'NONE']) {
      const fixture = harness();
      const r = output(await fixture.call('collaborator_set', { ...yes, [key]: 'demo', role }));
      assert.deepEqual(
        [r.acknowledged, r.actorReturned, r.roleVerified, r.requestedRole],
        [true, role !== 'NONE', false, role],
      );
      const [write] = fixture.writes();
      assert.equal(fixture.writes().length, 1);
      assert.match(write.query, /collaborators:\[\{(user|team)Id:\$actor,role:\$role\}\]/);
      assert.equal(write.vars.actor, key === 'user' ? 'U' : 'T');
      assert.equal(write.vars.role, role);
    }
  }
});

test('a collaborator receipt for a different request remains unverified', async () => {
  const fixture = harness({
    reply(query) {
      if (query.includes('mutation ChangeCollaborator')) {
        return { updateProjectV2Collaborators: { clientMutationId: 'different', collaborators: page([]) } };
      }
    },
  });
  assert.match(
    (await fixture.call('collaborator_set', { ...yes, user: 'demo', role: 'NONE' })).content[0].text,
    /Verify project access settings/,
  );
  assert.equal(fixture.writes().length, 1);
});

function fieldsFixture(afterDetach = [local, unrelated]) {
  let rows = [local, unrelated];
  return harness({
    reply(query) {
      if (query.includes('fields(first:')) return { node: { id: 'P', fields: page(rows) } };
      if (query.includes('mutation AttachIssueField')) {
        rows = [...rows, attachment];
        return { createProjectV2IssueField: { projectV2Field: { id: 'wrapper' } } };
      }
      if (query.includes('mutation DetachIssueField')) {
        rows = afterDetach;
        return { deleteProjectV2Field: { projectV2Field: { id: 'wrapper' } } };
      }
    },
  });
}

test('attach/detach reads distinguish the source, project wrapper and unrelated fields', async () => {
  const fixture = fieldsFixture();
  const args = { ...yes, issueFieldId: 'source', action: 'attach' };
  const attached = output(await fixture.call('issue_field_set', args));
  assert.equal(attached.projectFieldId, 'wrapper');
  assert.equal(attached.verified, true);
  assert.equal(output(await fixture.call('issue_field_set', args)).changed, false);
  assert.ok(
    (await fixture.call('issue_field_set', { ...args, action: 'detach', projectFieldId: 'local' })).isError,
  );
  const detached = output(
    await fixture.call('issue_field_set', { ...args, action: 'detach', projectFieldId: 'wrapper' }),
  );
  const after = output(await fixture.call('issue_fields', board));
  assert.equal(detached.verified, true);
  assert.deepEqual(after.attached, [unrelated]);
  assert.deepEqual(after.available, [field, unrelated.issueField]);
  assert.equal(fixture.writes().length, 2);
  assert.equal(fixture.writes()[1].vars.id, 'wrapper');
});

test('report unverified detachment when unrelated project fields disappear', async () => {
  const fixture = fieldsFixture([unrelated]);
  const args = { ...yes, issueFieldId: 'source' };
  output(await fixture.call('issue_field_set', { ...args, action: 'attach' }));
  const detached = await fixture.call('issue_field_set', {
    ...args,
    action: 'detach',
    projectFieldId: 'wrapper',
  });
  assert.equal(detached.isError, true);
  assert.match(detached.content[0].text, /field inventory before retrying/);
  assert.equal(fixture.writes().length, 2);
});

test('regular field catalog includes source ID alongside the wrapper ID', () => {
  const [result] = catalog(
    (query) => {
      checkQuery(query);
      assert.match(query, /issueField\s*\{/);
      return { data: { repositoryOwner: { projectV2: { fields: page([attachment]) } } } };
    },
    'org',
    2,
  );
  assert.equal(result.id, 'wrapper');
  assert.equal(result.isIssueField, true);
  assert.equal(result.issueField.id, 'source');
});

test('permission errors and mismatched owners never return an empty inventory', async () => {
  const denied = harness({
    reply() {
      throw new Error('403 FORBIDDEN');
    },
  });
  assert.match((await denied.call('issue_fields', board)).content[0].text, /denied access/);
  const mismatch = harness();
  assert.equal((await mismatch.call('access', { ...board, owner: 'different' })).isError, true);
});
