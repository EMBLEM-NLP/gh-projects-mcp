import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { gql } from './gql.mjs';
import { assertConfirmed } from './helpers.mjs';
import { ISSUE_FIELD_SOURCE_SELECTION } from './project-scope.mjs';

const login = z.string().regex(/^[a-zA-Z0-9_-]+$/);
const board = { owner: login, number: z.number().int().positive() };
const confirmed = { confirm: z.boolean().describe('True after approval of this exact change.') };
const page = 'totalCount pageInfo { hasNextPage endCursor }';
const selections = {
  fields: `... on ProjectV2FieldCommon { id name isIssueField } ${ISSUE_FIELD_SOURCE_SELECTION}`,
  repositories: 'id nameWithOwner',
  teams: 'id slug',
};

function sameName(actual, expected) {
  return actual?.toLowerCase() === expected.toLowerCase();
}

function sameOtherRows(before, after, changedId, key = (row) => row.id) {
  const expected = new Set(before.filter((row) => row.id !== changedId).map(key));
  const retained = after.filter((row) => row.id !== changedId);
  return retained.length === expected.size && retained.every((row) => expected.has(key(row)));
}

export function registerProjectAdminTools(server, request = gql) {
  function register(name, description, schema, fn) {
    server.tool(name, description, schema, async (args) => {
      try {
        if (schema.confirm) assertConfirmed(args.confirm, name);
        return { content: [{ type: 'text', text: JSON.stringify(fn(args)) }] };
      } catch (error) {
        const message = /forbidden|permission denied|unauthorized|resource not accessible|\b40[13]\b/i.test(
          error.message,
        )
          ? 'GitHub denied access. Check organization membership and project permissions before retrying.'
          : error.message;
        return { isError: true, content: [{ type: 'text', text: message }] };
      }
    });
  }

  function run(query, vars) {
    const args = Object.entries(vars).flatMap(([key, value]) =>
      value === undefined ? [] : [typeof value === 'number' ? '-F' : '-f', key + '=' + value],
    );
    const result = request(query, ...args);
    if (result?.errors?.length || !result?.data) {
      throw new Error('Incomplete GitHub response. Inspect access before retrying.');
    }
    return result.data;
  }

  function project({ owner, number }, orgOnly = true) {
    const entry = run(
      `query AdminProject($owner:String!, $number:Int!) {
      repositoryOwner(login:$owner) {
        __typename login
        ... on ProjectV2Owner { projectV2(number:$number) { id number url public viewerCanUpdate } }
      }
    }`,
      { owner, number },
    ).repositoryOwner;
    if (!entry?.projectV2?.id || entry.projectV2.number !== number || !sameName(entry.login, owner)) {
      throw new Error('Project inaccessible or out of scope. Check the owner, number and GitHub permissions.');
    }
    if (orgOnly && entry.__typename !== 'Organization') {
      throw new Error('Organization-owned project required.');
    }
    return { ...entry.projectV2, owner: entry.login, ownerType: entry.__typename };
  }

  function pages(query, vars, select) {
    const rows = [],
      ids = new Set(),
      cursors = new Set();
    let cursor, total;
    do {
      const conn = select(run(query, { ...vars, cursor }));
      if (
        !Array.isArray(conn?.nodes) ||
        !Number.isSafeInteger(conn.totalCount) ||
        conn.totalCount < 0 ||
        typeof conn.pageInfo?.hasNextPage !== 'boolean'
      ) {
        throw new Error('Incomplete GitHub collection. Check permissions and retry the read.');
      }
      total ??= conn.totalCount;
      if (conn.totalCount !== total) throw new Error('GitHub collection changed while paging.');
      for (const node of conn.nodes) {
        if (!node?.id || ids.has(node.id)) throw new Error('Inaccessible or repeated node in GitHub collection.');
        rows.push(node);
        ids.add(node.id);
      }
      if (!conn.pageInfo.hasNextPage) {
        if (rows.length !== total)
          throw new Error('Incomplete GitHub collection. Check permissions and retry the read.');
        return rows;
      }
      cursor = conn.pageInfo.endCursor;
      if (
        typeof cursor !== 'string' ||
        !cursor ||
        cursors.has(cursor) ||
        !conn.nodes.length ||
        rows.length >= total
      ) {
        throw new Error('Invalid continuation cursor for project administration.');
      }
      cursors.add(cursor);
    } while (cursor);
  }

  function projectRows(projectId, collection) {
    const query = `query AdminCollection($id:ID!, $cursor:String) {
      node(id:$id) { ... on ProjectV2 {
        id ${collection}(first:100, after:$cursor) {
          ${page}
          nodes { ${selections[collection]} }
        }
      } }
    }`;
    return pages(query, { id: projectId }, (data) =>
      data.node?.id === projectId ? data.node[collection] : null,
    );
  }

  function availableFields(owner) {
    const query = `query AvailableIssueFields($owner:String!, $cursor:String) {
      organization(login:$owner) {
        login issueFields(first:100, after:$cursor) {
          ${page}
          nodes { ... on Node { id } ... on IssueFieldCommon { name dataType visibility } }
        }
      }
    }`;
    return pages(query, { owner }, (data) =>
      sameName(data.organization?.login, owner) ? data.organization.issueFields : null,
    );
  }

  function getIssueFields(args) {
    const { id: projectId, owner } = project(args);
    const available = availableFields(owner);
    const fields = projectRows(projectId, 'fields');
    return { projectId, available, fields, attached: fields.filter((f) => f.isIssueField === true) };
  }

  register(
    'gh_project_issue_fields',
    'List organization issue fields and project attachments with distinct IDs.',
    board,
    (args) => {
      const { projectId, available, attached } = getIssueFields(args);
      return { projectId, available, attached };
    },
  );

  register(
    'gh_project_issue_field_set',
    'Attach or detach one reusable issue field and verify its project wrapper. Detach requires the source and wrapper IDs.',
    {
      ...board,
      ...confirmed,
      issueFieldId: z.string().min(1),
      projectFieldId: z.string().min(1).optional(),
      action: z.enum(['attach', 'detach']),
    },
    (args) => {
      const before = getIssueFields(args);
      const { projectId } = before;
      const { issueFieldId, projectFieldId, action } = args;
      if (!before.available.some((field) => field.id === issueFieldId)) {
        throw new Error('Issue field unavailable in this organization.');
      }
      const attachedSources = new Set(before.attached.map((field) => field.issueField?.id));
      if (
        attachedSources.has(undefined) ||
        attachedSources.size !== before.attached.length ||
        before.attached.some((field) => field.issueField.id === field.id)
      ) {
        throw new Error('Cannot verify the source of every attached issue field.');
      }
      const existing = before.attached.find((field) => field.issueField.id === issueFieldId);
      if (action === 'attach') {
        if (projectFieldId) throw new Error('Pass only the source field ID for attachment.');
        if (existing) return { changed: false, field: existing };
      } else if (!existing || existing.id !== projectFieldId) {
        throw new Error('Refusing to detach an unverified field.');
      }

      try {
        let wrapperId = projectFieldId;
        if (action === 'attach') {
          const data = run(
            `mutation AttachIssueField($id:ID!, $source:ID!) {
            createProjectV2IssueField(input:{projectId:$id,issueFieldId:$source}) {
              projectV2Field { ... on ProjectV2FieldCommon { id } }
            }
          }`,
            { id: projectId, source: issueFieldId },
          );
          wrapperId = data.createProjectV2IssueField?.projectV2Field?.id;
          if (!wrapperId || wrapperId === issueFieldId || before.fields.some((field) => field.id === wrapperId)) {
            throw new Error('Invalid field attachment receipt.');
          }
        } else {
          const data = run(
            `mutation DetachIssueField($id:ID!) {
            deleteProjectV2Field(input:{fieldId:$id}) {
              projectV2Field { ... on ProjectV2FieldCommon { id } }
            }
          }`,
            { id: projectFieldId },
          );
          if (data.deleteProjectV2Field?.projectV2Field?.id !== projectFieldId) {
            throw new Error('Invalid field detachment receipt.');
          }
        }

        const after = getIssueFields(args);
        const mapped = after.attached.filter((field) => field.issueField?.id === issueFieldId);
        const matches =
          action === 'attach'
            ? mapped.length === 1 && mapped[0].id === wrapperId
            : mapped.length === 0 && !after.fields.some((field) => field.id === wrapperId);
        const fieldKey = (field) => JSON.stringify([field.id, field.isIssueField, field.issueField?.id]);
        if (
          after.projectId !== projectId ||
          !after.available.some((field) => field.id === issueFieldId) ||
          !matches ||
          !sameOtherRows(before.fields, after.fields, wrapperId, fieldKey)
        ) {
          throw new Error('Unexpected organization field or project wrapper state.');
        }
        return { changed: true, projectId, issueFieldId, projectFieldId: wrapperId, action, verified: true };
      } catch {
        throw new Error(
          'Issue field change attempted. Verify the source and project field inventory before retrying.',
        );
      }
    },
  );

  function teamId(owner, slug) {
    const org = run(
      `query AdminTeam($owner:String!, $slug:String!) {
      organization(login:$owner) { login team(slug:$slug) { id slug } }
    }`,
      { owner, slug },
    ).organization;
    if (!sameName(org?.login, owner) || !org?.team?.id || !sameName(org.team.slug, slug)) {
      throw new Error('Team inaccessible or out of scope for this organization.');
    }
    return org.team.id;
  }

  register(
    'gh_project_access',
    'Inspect project visibility, current viewer update rights and links. Direct collaborator roles and organization base role are unavailable.',
    board,
    (args) => {
      const p = project(args, false);
      const linkedTeams = p.ownerType === 'Organization' ? projectRows(p.id, 'teams') : [];
      const linkedRepositories = projectRows(p.id, 'repositories');
      const unavailable = ['directCollaboratorRoles'];
      if (p.ownerType === 'Organization') unavailable.push('organizationBaseRole');
      return { ...p, linkedTeams, linkedRepositories, unavailable };
    },
  );

  register(
    'gh_project_collaborator_set',
    'Request a direct role for one organization project actor. Confirm the exact actor and role. NONE removes the direct grant. Read access settings to verify.',
    {
      ...board,
      ...confirmed,
      user: login.optional(),
      teamSlug: login.optional(),
      role: z.enum(['ADMIN', 'WRITER', 'READER', 'NONE']),
    },
    (args) => {
      if (Boolean(args.user) === Boolean(args.teamSlug))
        throw new Error('Pass exactly one user login or teamSlug.');
      const { id } = project(args);
      let actor;
      if (args.user) {
        const user = run('query AdminUser($user:String!) { user(login:$user) { id login } }', {
          user: args.user,
        }).user;
        if (!user?.id || !sameName(user.login, args.user)) throw new Error('User inaccessible or out of scope.');
        actor = user.id;
      } else {
        actor = teamId(args.owner, args.teamSlug);
      }
      const key = args.user ? 'userId' : 'teamId';
      const receipt = randomUUID();
      try {
        const data = run(
          `mutation ChangeCollaborator($id:ID!, $actor:ID!, $role:ProjectV2Roles!, $receipt:String!) {
          updateProjectV2Collaborators(input:{projectId:$id,clientMutationId:$receipt,collaborators:[{${key}:$actor,role:$role}]}) {
            clientMutationId collaborators(first:1) { nodes { ... on Node { id } } }
          }
        }`,
          { id, actor, role: args.role, receipt },
        );
        const response = data.updateProjectV2Collaborators;
        const actorReturned = response?.collaborators?.nodes?.some((node) => node?.id === actor) === true;
        if (response?.clientMutationId !== receipt || (args.role !== 'NONE' && !actorReturned)) {
          throw new Error('Unexpected collaborator mutation receipt.');
        }
        // The return connection contains actors, never their role or effective access.
        return {
          projectId: id,
          actor,
          requestedRole: args.role,
          acknowledged: true,
          actorReturned,
          roleVerified: false,
        };
      } catch {
        throw new Error('Collaborator change attempted. Verify project access settings before retrying.');
      }
    },
  );

  for (const unlink of [false, true]) {
    register(
      unlink ? 'gh_project_unlink' : 'gh_project_link',
      unlink
        ? 'Unlink one repository or team and verify the association is removed. Confirm the exact target and check affected team access.'
        : 'Link one repository or team and verify the association. Adding the project to a team can grant team members read access.',
      {
        ...board,
        repo: z
          .string()
          .regex(/^[\w-]+\/[\w.-]+$/)
          .optional(),
        team: z
          .string()
          .regex(/^[\w-]+\/[\w-]+$/)
          .optional(),
        ...(unlink ? confirmed : {}),
      },
      (args) => {
        if (Boolean(args.repo) === Boolean(args.team)) throw new Error('Pass exactly one repo or team.');
        const [owner, name] = (args.repo || args.team).split('/');
        if (args.team && !sameName(owner, args.owner)) throw new Error('Team must belong to project owner.');
        const { id } = project(args, Boolean(args.team));
        let target;
        if (args.team) {
          target = teamId(owner, name);
        } else {
          const repo = run(
            `query LinkRepository($owner:String!, $name:String!) {
            repository(owner:$owner, name:$name) { id nameWithOwner }
          }`,
            { owner, name },
          ).repository;
          if (!repo?.id || !sameName(repo.nameWithOwner, args.repo))
            throw new Error('Repository inaccessible or out of scope.');
          target = repo.id;
        }
        const collection = args.team ? 'teams' : 'repositories';
        const before = projectRows(id, collection);
        const linked = !unlink;
        if (before.some((row) => row.id === target) === linked) {
          return { projectId: id, target, linked, changed: false, verified: true };
        }
        const kind = args.team ? 'team' : 'repository';
        const op = (unlink ? 'unlinkProjectV2From' : 'linkProjectV2To') + (args.team ? 'Team' : 'Repository');
        try {
          const data = run(
            `mutation ChangeProjectLink($id:ID!, $target:ID!) {
            ${op}(input:{projectId:$id,${kind}Id:$target}) { ${kind} { id } }
          }`,
            { id, target },
          );
          if (data[op]?.[kind]?.id !== target) throw new Error('Unexpected link mutation receipt.');
          const after = projectRows(id, collection);
          if (after.some((row) => row.id === target) !== linked || !sameOtherRows(before, after, target)) {
            throw new Error('Unexpected project link state.');
          }
          return { projectId: id, target, linked, changed: true, verified: true };
        } catch {
          throw new Error(
            'Project link change attempted. Verify project links and affected team access before retrying.',
          );
        }
      },
    );
  }
}
