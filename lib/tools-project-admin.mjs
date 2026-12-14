import { z } from 'zod';
import { gql } from './gql.mjs';
import { assertConfirmed } from './helpers.mjs';

const login = z.string().regex(/^[a-zA-Z0-9_-]+$/);
const board = { owner: login, number: z.number().int().positive() };
const confirmed = { confirm: z.boolean().describe('True after approval of this exact change.') };
const page = 'pageInfo {hasNextPage endCursor}';
const source = 'issueField {... on Node {id}}';
const fields = `fields(first:100,after:$cursor){${page} nodes{
 ... on ProjectV2FieldCommon{id name isIssueField}
 ... on ProjectV2Field{${source}}
 ... on ProjectV2SingleSelectField{${source}}
 ... on ProjectV2MultiSelectField{${source}}
}}`;

export function registerProjectAdminTools(server, request = gql) {
  function register(name, description, schema, fn) {
    server.tool(name, description, schema, async (args) => {
      try {
        if (schema.confirm) assertConfirmed(args.confirm, name);
        return { content: [{ type: 'text', text: JSON.stringify(fn(args)) }] };
      } catch (e) {
        const message = /forbidden|permission|unauthorized|resource not accessible|\b40[13]\b/i.test(e.message)
          ? 'GitHub denied access. Check organization membership and project permissions before retrying.'
          : e.message;
        return { isError: true, content: [{ type: 'text', text: message }] };
      }
    });
  }
  function run(query, vars) {
    const args = Object.entries(vars).flatMap(([key, value]) =>
      value === undefined ? [] : [typeof value === 'number' ? '-F' : '-f', key + '=' + value],
    );
    const result = request(query, ...args);
    if (result.errors?.length || !result.data)
      throw Error('Incomplete GitHub response. Inspect access before retrying.');
    return result.data;
  }
  function project({ owner, number }, orgOnly = true) {
    const p = run(
      `query($owner:String!,$number:Int!){repositoryOwner(login:$owner){__typename
      ... on Organization{projectV2(number:$number){id public viewerCanUpdate}}
      ... on User{projectV2(number:$number){id public viewerCanUpdate}}
    }}`,
      { owner, number },
    ).repositoryOwner;
    if (!p?.projectV2?.id) throw Error('Project inaccessible. Check project number and organization permissions.');
    if (orgOnly && p.__typename !== 'Organization') throw Error('Organization-owned project required.');
    return p.projectV2;
  }
  function pages(query, vars, select) {
    let cursor;
    const rows = [],
      seen = new Set();
    do {
      const c = select(run(query, { ...vars, cursor }));
      if (
        !Array.isArray(c?.nodes) ||
        c.nodes.some((n) => !n?.id) ||
        typeof c.pageInfo?.hasNextPage !== 'boolean'
      ) {
        throw Error('Incomplete GitHub collection. Check organization permissions.');
      }
      rows.push(...c.nodes);
      if (!c.pageInfo.hasNextPage) return rows;
      cursor = c.pageInfo.endCursor;
      if (!cursor || seen.has(cursor)) throw Error('Invalid continuation cursor.');
      seen.add(cursor);
    } while (cursor);
  }
  function listFields(args) {
    const { id } = project(args);
    const available = pages(
      `query($owner:String!,$cursor:String){organization(login:$owner){
      issueFields(first:100,after:$cursor){${page} nodes{... on Node{id} ... on IssueFieldCommon{name dataType visibility}}}
    }}`,
      { owner: args.owner },
      (r) => r.organization?.issueFields,
    );
    const attached = pages(
      `query($id:ID!,$cursor:String){node(id:$id){... on ProjectV2{${fields}}}}`,
      { id },
      (r) => r.node?.fields,
    ).filter((f) => f.isIssueField === true);
    return { projectId: id, available, attached };
  }
  register(
    'gh_project_issue_fields',
    'List organization issue fields and their project attachments with distinct IDs.',
    board,
    listFields,
  );
  register(
    'gh_project_issue_field_set',
    'Attach or detach a reusable issue field. Detach requires both source and project field IDs.',
    {
      ...board,
      ...confirmed,
      issueFieldId: z.string().min(1),
      projectFieldId: z.string().min(1).optional(),
      action: z.enum(['attach', 'detach']),
    },
    (args) => {
      const { projectId, available, attached } = listFields(args);
      const { issueFieldId, projectFieldId, action } = args;
      if (!available.some((f) => f.id === issueFieldId))
        throw Error('Issue field unavailable in this organization.');
      if (attached.some((f) => !f.issueField?.id)) throw Error('Cannot verify source for an attached field.');
      const existing = attached.find((f) => f.issueField.id === issueFieldId);
      if (action === 'attach') {
        if (projectFieldId) throw Error('Pass only the source field ID for attachment.');
        if (existing) return { changed: false, field: existing };
        run(
          `mutation($projectId:ID!,$issueFieldId:ID!){createProjectV2IssueField(input:{projectId:$projectId,issueFieldId:$issueFieldId}){projectV2Field{... on ProjectV2FieldCommon{id}}}}`,
          { projectId, issueFieldId },
        );
      } else {
        if (!existing || existing.id !== projectFieldId) throw Error('Refusing to detach an unverified field.');
        run('mutation($id:ID!){deleteProjectV2Field(input:{fieldId:$id}){clientMutationId}}', {
          id: projectFieldId,
        });
      }
      const after = listFields(args);
      if (
        after.projectId !== projectId ||
        after.attached.some((f) => !f.issueField?.id) ||
        after.attached.some((f) => f.issueField.id === issueFieldId) !== (action === 'attach')
      )
        throw Error('Issue field change unverified. Inspect before retrying.');
      return { changed: true, projectId, issueFieldId, action };
    },
  );

  function teamId(owner, slug) {
    const id = run('query($owner:String!,$slug:String!){organization(login:$owner){team(slug:$slug){id}}}', {
      owner,
      slug,
    }).organization?.team?.id;
    if (!id) throw Error('Team inaccessible in this organization.');
    return id;
  }
  register(
    'gh_project_access',
    'Inspect visibility, viewer update rights and linked teams. Direct collaborator roles unavailable.',
    board,
    (args) => {
      const p = project(args);
      const linkedTeams = pages(
        `query($id:ID!,$cursor:String){node(id:$id){... on ProjectV2{
      teams(first:100,after:$cursor){${page} nodes{id slug}}
    }}}`,
        { id: p.id },
        (r) => r.node?.teams,
      );
      return { ...p, linkedTeams, unavailable: ['directCollaboratorRoles'] };
    },
  );
  register(
    'gh_project_collaborator_set',
    'Update one organization project role. Confirm exact actor and role. NONE removes direct access.',
    {
      ...board,
      ...confirmed,
      user: login.optional(),
      teamSlug: login.optional(),
      role: z.enum(['ADMIN', 'WRITER', 'READER', 'NONE']),
    },
    (args) => {
      if (Boolean(args.user) === Boolean(args.teamSlug)) throw Error('Pass exactly one user login or teamSlug.');
      const { id } = project(args);
      const actor = args.user
        ? run('query($user:String!){user(login:$user){id}}', { user: args.user }).user?.id
        : teamId(args.owner, args.teamSlug);
      if (!actor) throw Error('User inaccessible.');
      const key = args.user ? 'userId' : 'teamId';
      const response = run(
        `mutation($id:ID!,$actor:ID!,$role:ProjectV2Roles!){updateProjectV2Collaborators(
        input:{projectId:$id,collaborators:[{${key}:$actor,role:$role}]}
      ){collaborators(first:1){nodes{... on Node{id}}}}}`,
        { id, actor, role: args.role },
      );
      const actors = response.updateProjectV2Collaborators?.collaborators?.nodes;
      if (!actors?.some((a) => a?.id === actor))
        throw Error('Collaborator change unverified. Inspect project settings before retrying.');
      return { projectId: id, actor, requestedRole: args.role, acknowledged: true, roleVerified: false };
    },
  );
  for (const unlink of [false, true]) {
    register(
      unlink ? 'gh_project_unlink' : 'gh_project_link',
      'Link or unlink exactly one owner/repo or org/team-slug. Linking is separate from access grants.',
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
        if (Boolean(args.repo) === Boolean(args.team)) throw Error('Pass exactly one repo or team.');
        const [owner, name] = (args.repo || args.team).split('/');
        if (args.team && owner.toLowerCase() !== args.owner.toLowerCase())
          throw Error('Team must belong to project owner.');
        const { id } = project(args, Boolean(args.team));
        const target = args.team
          ? teamId(owner, name)
          : run('query($owner:String!,$name:String!){repository(owner:$owner,name:$name){id}}', { owner, name })
              .repository?.id;
        if (!target) throw Error('Repository inaccessible.');
        const kind = args.repo ? 'repository' : 'team';
        const op = (unlink ? 'unlinkProjectV2From' : 'linkProjectV2To') + (args.repo ? 'Repository' : 'Team');
        const result = run(
          `mutation($id:ID!,$target:ID!){${op}(input:{projectId:$id,${kind}Id:$target}){${kind}{id}}}`,
          { id, target },
        );
        if (result[op]?.[kind]?.id !== target) throw Error('Link change unverified. Inspect before retrying.');
        return { projectId: id, target, linked: !unlink };
      },
    );
  }
}
