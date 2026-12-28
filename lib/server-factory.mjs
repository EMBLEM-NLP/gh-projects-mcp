/**
 * gh-projects-mcp — server/tool construction shared by every transport.
 *
 * `createMcpServer()` builds one fully-registered `McpServer` — the exact
 * same domain/tool registrations regardless of caller — so each transport
 * entrypoint (stdio: server.mjs; remote HTTP: lib/http-transport.mjs, #60)
 * connects an identical server to a different `Transport`. Nothing here is
 * transport-specific except the `transport` label threaded into
 * `gh_preflight` (lib/tools-preflight.mjs, #64) so callers can tell which
 * transport served a given response.
 *
 * Thin wrappers over GitHub REST/GraphQL and the local `gh` CLI compatibility
 * backend. Project view create/edit/delete are GraphQL-backed; only optional
 * view settings that GitHub still omits from GraphQL (currently groupBy) use CDP.
 *
 * Every tool takes owner/repo/project-number as explicit parameters —
 * nothing is hardcoded to one project, so this works the same from any
 * repo or chat.
 */
import { ReadOnlyMcpServer } from './shipped-read-policy.mjs';
import { registerProjectAdminTools } from './tools-project-admin.mjs';
import { registerProjectOperationsTools } from './tools-project-operations.mjs';
import { registerProjectExportTools } from './tools-project-export.mjs';
import { verifyItemScope, catalog, projectWindow } from './project-scope.mjs';
import { z } from 'zod';
import { resolveResource } from './resource-links.mjs';
import { checkResourceLinks } from './check-resource-links.mjs';
import { writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gh, gql } from './gql.mjs';
import { registerViewTools } from './tools-views-graphql.mjs';
import { makeProjectViewApi } from './view-api.mjs';
import { roadmapDateFieldsViewIdSchema,readRoadmapDateFields } from './roadmap-axis-contract.mjs';
import { legacyItemResult, queryProject, readProjectItemFieldValues, readProjectItems } from './project-reads.mjs';
import { registerPrTools } from './tools-pr.mjs';
import { registerIssueLifecycleTools } from './tools-issue-lifecycle.mjs';
import { registerIssueInspectTools } from './tools-issue-inspect.mjs';
import { registerWorkflowTools } from './tools-workflows.mjs';
import { registerProjectSnapshot } from './tools-project-snapshot.mjs';
import { linkSubissue } from './subissue-link.mjs';
import { getRequestBackend } from './request-context.mjs';
import { registerPreflightTool } from './tools-preflight.mjs';
import { registerDeploymentTools } from './tools-deployment.mjs';
import { gqlStr, makeOwnerRoot, assertConfirmed } from './helpers.mjs';
import { createProjectField, updateSelectFieldOptions, configureIterationField, updateMultiSelectItemField } from './field-mutations.mjs';

const SERVER_VERSION = '1.9.0';

function listProjectsWithBackend(owner) {
  const result = gh('project', 'list', '--owner', owner, '--format', 'json');
  return JSON.parse(result.stdout);
}

/**
 * Build one fully-registered `McpServer` instance. Callers connect it to
 * whichever `Transport` fits their runtime (`StdioServerTransport` for
 * stdio, `StreamableHTTPServerTransport` for remote HTTP) — see
 * server.mjs and lib/http-transport.mjs.
 *
 * @param {{ transport?: string, listProjects?: (owner: string) => object | Promise<object> }} [options]
 *   `transport` labels the `gh_preflight` report. `listProjects` optionally
 *   supplies the read route for `gh_project_list`.
 * @returns {McpServer}
 */
export function createMcpServer({
  transport = 'stdio',
  listProjects = listProjectsWithBackend,
  subissueWriteRepos = process.env.GH_PROJECTS_SUBISSUE_WRITE_REPOS,
  roadmapAxisObserver,
} = {}) {
const server = new ReadOnlyMcpServer({ name: 'gh-projects-mcp', version: SERVER_VERSION });

function text(t) {
  return { content: [{ type: 'text', text: typeof t === 'string' ? t : JSON.stringify(t, null, 2) }] };
}

function errorText(err) {
  return { isError: true, content: [{ type: 'text', text: err.message ?? String(err) }] };
}

async function safe(fn) {
  try { return await fn(); } catch (err) { return errorText(err); }
}

// Resolve whether an owner is a user or an organization, so GraphQL queries pick
// the correct root field (cached per process). gqlStr / makeOwnerRoot are the
// pure, unit-tested helpers extracted into lib/helpers.mjs.
const ownerRoot = makeOwnerRoot(gh);
const viewApi = makeProjectViewApi({ gql, ownerRoot });

// ── Auth ─────────────────────────────────────────────────────────────────────
server.tool(
  'gh_resource_links',
  'Offline. Supply verified resources for canonical Markdown links, or markdown and optional repository (owner/name) to check references. Does not check destination availability.',
  {
    resources: z.array(z.strictObject({
      kind: z.enum(['repo','issue','pr','project','view','branch','commit','run','file','external']),
      owner: z.string().optional(), repo: z.string().optional(),
      number: z.number().int().positive().optional().describe('Resource number or run ID. For a view use its view number.'),
      projectNumber: z.number().int().positive().optional().describe('Parent project number for views'),
      ownerType: z.enum(['org','user']).optional().describe('Required for projects and views'),
      ref: z.string().optional().describe('Branch, commit SHA, or file revision'),
      path: z.string().optional(), title: z.string().optional(), url: z.string().optional(),
    })).min(1).max(100).optional(),
    markdown: z.string().max(250000).optional(),
    repository: z.string().optional(),
  },
  async ({resources, markdown, repository}) => safe(() => {
    if (resources && markdown === undefined && repository === undefined) {
      return text({links: resources.map(resolveResource)});
    }
    if (resources || markdown === undefined) throw new Error('Supply resources or markdown, exclusively.');
    const diagnostics = checkResourceLinks(markdown, {repository});
    const response = text({valid: !diagnostics.length, diagnostics});
    return diagnostics.length ? {...response, isError: true} : response;
  }),
);


server.tool(
  'gh_auth_status',
  "Check the authenticated gh CLI account and whether it has the 'project' scope required for all other tools in this server.",
  {},
  async () => safe(() => {
    const r = gh('auth', 'status');
    return text(r.stdout || r.stderr);
  }),
);

registerProjectSnapshot(server, { gql, safe });
registerProjectAdminTools(server);
registerProjectOperationsTools(server);
registerProjectExportTools(server);

// ── Projects ─────────────────────────────────────────────────────────────────

server.tool(
  'gh_project_list',
  'List GitHub Projects (v2) owned by a user or organization.',
  { owner: z.string().describe('GitHub username or org login'),
    limit: z.number().int().positive().optional(),
    state: z.enum(['open','closed','all']).optional().describe('Explicit filters enumerate pages before limiting. Omit both controls for legacy behavior.') },
  async ({ owner,limit,state }) => safe(async () => {
    if (state === undefined && limit === undefined) return text(await listProjects(owner));
    const projects = listProjects === listProjectsWithBackend ? catalog(gql,owner) : (await listProjects(owner)).projects;
    return text(projectWindow(projects,state,limit));
  }),
);

server.tool(
  'gh_project_view',
  'Get project metadata and views. Check viewsComplete before relying on view membership. On enrichment failure, views contains any known primary rows or null. Explicit roadmapDateFieldsViewId requests scoped browser observation of the roadmap axes; unavailable on API-only hosts.',
  {
    owner: z.string().describe('GitHub username or org login'),
    number: z.number().describe('Project number, e.g. 5'),
    roadmapDateFieldsViewId: roadmapDateFieldsViewIdSchema,
  },
  async ({ owner, number, roadmapDateFieldsViewId }) => safe(async () => {
    if(roadmapDateFieldsViewId!==undefined)return readRoadmapDateFields({owner,number,viewId:roadmapDateFieldsViewId,observer:roadmapAxisObserver,api:viewApi});
    const r = gh('project', 'view', String(number), '--owner', owner, '--format', 'json');
    const project = JSON.parse(r.stdout);
    if (!project?.id) throw new Error('Project not found or not accessible.');
    const known = Array.isArray(project.views) ? project.views : project.views?.nodes;
    const total = project.viewsTotalCount ?? project.views?.totalCount ?? null;
    try {
      const { id, updatedAt, views } = viewApi.readProject(owner, number);
      const ids = new Set(views.map(view => view.id));
      if (id !== project.id || (project.updatedAt && updatedAt !== project.updatedAt)
          || (total !== null && total !== views.length) || known?.some(view => view?.id && !ids.has(view.id))) {
        throw new Error('Project changed during view lookup.');
      }
      return text({ ...project, views, viewsComplete: true, viewsTotalCount: views.length });
    } catch {
      // The primary read may have a useful but bounded preview. Never replace
      // it with an apparently authoritative empty list or leak upstream errors.
      return text({ ...project, views: known?.length ? known : null, viewsComplete: false,
        viewsTotalCount: total,
        viewsError: 'View details unavailable. Retry gh_project_views_list before relying on view membership.' });
    }
  }),
);

server.tool(
  'gh_project_create',
  'Create a new GitHub Project (v2) board for a user or org.',
  {
    owner: z.string().describe('GitHub username or org login to own the project'),
    title: z.string().describe('Project title'),
  },
  async ({ owner, title }) => safe(() => {
    const r = gh('project', 'create', '--owner', owner, '--title', title, '--format', 'json');
    return text(JSON.parse(r.stdout));
  }),
);

server.tool(
  'gh_project_edit',
  'Edit a project\'s metadata: title, description (shortDescription), README body, visibility, and open/closed state. Pass only the fields you want to change. Maps to `gh project edit` (title/description/readme/visibility) and `gh project close`/`--undo` (closed).',
  {
    owner: z.string().describe('Project owner login'),
    number: z.number().describe('Project number'),
    title: z.string().optional().describe('New title'),
    description: z.string().optional().describe('New short description'),
    readme: z.string().optional().describe('New README body (markdown)'),
    visibility: z.enum(['PUBLIC', 'PRIVATE']).optional().describe('Project visibility'),
    closed: z.boolean().optional().describe('true = close the project, false = reopen it'),
  },
  async ({ owner, number, title, description, readme, visibility, closed }) => safe(() => {
    const changed = [];
    const editArgs = ['project', 'edit', String(number), '--owner', owner];
    if (title !== undefined) { editArgs.push('--title', title); changed.push('title'); }
    if (description !== undefined) { editArgs.push('--description', description); changed.push('description'); }
    if (readme !== undefined) { editArgs.push('--readme', readme); changed.push('readme'); }
    if (visibility !== undefined) { editArgs.push('--visibility', visibility); changed.push('visibility'); }
    if (changed.length) gh(...editArgs);
    if (closed !== undefined) {
      const closeArgs = ['project', 'close', String(number), '--owner', owner];
      if (!closed) closeArgs.push('--undo');
      gh(...closeArgs);
      changed.push(closed ? 'closed' : 'reopened');
    }
    if (!changed.length) throw new Error('Nothing to edit — pass at least one of title/description/readme/visibility/closed.');
    return text(`Updated: ${changed.join(', ')}.`);
  }),
);

server.tool(
  'gh_project_delete',
  'Permanently DELETE a project board and all its items. Irreversible — requires confirm:true.',
  {
    owner: z.string().describe('Project owner login'),
    number: z.number().describe('Project number'),
    confirm: z.boolean().describe('Must be true to proceed — cannot be undone'),
  },
  async ({ owner, number, confirm }) => safe(() => {
    assertConfirmed(confirm, 'delete project');
    gh('project', 'delete', String(number), '--owner', owner);
    return text(`Deleted project #${number}.`);
  }),
);

server.tool(
  'gh_project_copy',
  'Copy a project to a new one (fields/views copied; items only with drafts:true).',
  {
    sourceOwner: z.string().describe('Owner of the source project'),
    number: z.number().describe('Source project number'),
    targetOwner: z.string().describe('Owner for the new copy'),
    title: z.string().describe('Title for the new project'),
    drafts: z.boolean().optional().describe('Include draft issues'),
  },
  async ({ sourceOwner, number, targetOwner, title, drafts }) => safe(() => {
    const args = ['project', 'copy', String(number), '--source-owner', sourceOwner, '--target-owner', targetOwner, '--title', title, '--format', 'json'];
    if (drafts) args.push('--drafts');
    const r = gh(...args);
    return text(JSON.parse(r.stdout));
  }),
);

server.tool(
  'gh_project_mark_template',
  'Mark (or, with undo:true, unmark) an ORG-owned project as a template. User-owned projects cannot be templates.',
  {
    owner: z.string().describe('Org owner login'),
    number: z.number().describe('Project number'),
    undo: z.boolean().optional().describe('Unmark instead of mark'),
  },
  async ({ owner, number, undo }) => safe(() => {
    const args = ['project', 'mark-template', String(number), '--owner', owner];
    if (undo) args.push('--undo');
    gh(...args);
    return text(undo ? 'Unmarked as template.' : 'Marked as template.');
  }),
);

// ── Fields ───────────────────────────────────────────────────────────────────

server.tool(
  'gh_project_field_list',
  'List all fields on a project (built-in like Status/Assignees plus custom fields), with their IDs and option IDs for single-select fields. Always call this before gh_project_field_create or gh_project_item_edit to get current IDs — never hardcode them.',
  {
    owner: z.string().describe('Project owner login'),
    number: z.number().describe('Project number'),
  },
  async ({ owner, number }) => safe(() => {
    return text(catalog(gql,owner,number));
  }),
);

server.tool(
  'gh_project_field_create',
  'Create a custom Project field. TEXT/NUMBER/DATE/SINGLE_SELECT/MULTI_SELECT/ITERATION are supported through GraphQL; select fields require options and iteration fields require iterationConfiguration.',
  {
    owner: z.string().describe('Project owner login'),
    number: z.number().describe('Project number'),
    name: z.string().describe('Field name'),
    dataType: z.enum(['TEXT', 'NUMBER', 'DATE', 'SINGLE_SELECT', 'MULTI_SELECT', 'ITERATION']).describe('Field data type'),
    options: z.array(z.string()).optional().describe('Option labels — required for SINGLE_SELECT and MULTI_SELECT'),
    iterationConfiguration: z.strictObject({
      startDate: z.string().describe('Start date of the first iteration, YYYY-MM-DD'),
      duration: z.number().int().positive().describe('Default iteration cadence in days'),
      iterations: z.array(z.strictObject({
        startDate: z.string().describe('ISO date YYYY-MM-DD'),
        duration: z.number().int().positive().describe('Length in days'),
        title: z.string().optional().describe('Iteration title; defaults to Iteration N'),
      })).min(1),
    }).optional().describe('Required when dataType is ITERATION'),
  },
  async ({ owner, number, name, dataType, options, iterationConfiguration }) => safe(() => {
    return text(createProjectField(gql, ownerRoot, { owner, number, name, dataType, options, iterationConfiguration }));
  }),
);

server.tool(
  'gh_project_field_option_update',
  'Safely replace SINGLE_SELECT or MULTI_SELECT options while preserving existing option IDs. Pass the COMPLETE desired option set. Existing IDs are preserved by explicit id, unchanged name, or a single unambiguous rename; ambiguous renames fail closed. Removing options requires allowRemove:true and reports removed IDs/names.',
  {
    fieldId: z.string().describe('SINGLE_SELECT or MULTI_SELECT field node ID'),
    options: z.array(z.strictObject({
      id: z.string().optional().describe('Existing option ID. Supply this for renamed options when more than one rename/addition is ambiguous.'),
      name: z.string(),
      color: z.enum(['GRAY', 'BLUE', 'GREEN', 'YELLOW', 'ORANGE', 'RED', 'PINK', 'PURPLE']).optional().describe('Omit to preserve existing color; new options default GRAY'),
      description: z.string().optional().describe('Omit to preserve existing description; new options default empty'),
    })).min(1).describe('The COMPLETE desired option list'),
    allowRemove: z.boolean().optional().describe('Permit dropping existing options and their item assignments. Default false.'),
  },
  async ({ fieldId, options, allowRemove }) => safe(() => {
    return text(updateSelectFieldOptions(gql, fieldId, options, allowRemove));
  }),
);

server.tool(
  'gh_project_iteration_configure',
  'Configure an ITERATION field using GitHub\'s current schema. startDate/duration default from the first requested iteration for backwards compatibility; existing titles are preserved when omitted and the mutation is round-trip verified.',
  {
    fieldId: z.string().describe('ITERATION field node ID'),
    startDate: z.string().optional().describe('Top-level first iteration start date; defaults to iterations[0].startDate'),
    duration: z.number().int().positive().optional().describe('Top-level cadence in days; defaults to iterations[0].duration'),
    iterations: z.array(z.strictObject({
      startDate: z.string().describe('ISO date YYYY-MM-DD'),
      duration: z.number().int().positive().describe('Length in days'),
      title: z.string().optional().describe('Preserve existing title for matching startDate when omitted'),
    })).min(1),
  },
  async ({ fieldId, startDate, duration, iterations }) => safe(() => {
    return text(configureIterationField(gql, fieldId, { startDate, duration, iterations }));
  }),
);

server.tool(
  'gh_project_field_delete',
  'Permanently DELETE a custom field and its values on all items. Destructive — requires confirm:true. Built-in fields cannot be deleted.',
  {
    fieldId: z.string().describe('Field node ID (from gh_project_field_list)'),
    confirm: z.boolean().describe('Must be true to proceed'),
  },
  async ({ fieldId, confirm }) => safe(() => {
    assertConfirmed(confirm, 'delete field');
    gh('project', 'field-delete', '--id', fieldId);
    return text('Field deleted.');
  }),
);

// ── Items ────────────────────────────────────────────────────────────────────

server.tool(
  'gh_project_item_list',
  'List project items. Default returns the legacy array plus structured counts. Supply pageSize, cursor or archive for a GraphQL object with items, totalCount, hasNextPage and nextCursor. Use itemId and fieldValuesContinuation to read a single item’s independent field-value pages.',
  {
    owner: z.string().describe('Project owner login'),
    number: z.number().int().positive().max(2147483647).describe('Project number'),
    limit: z.number().int().positive().optional().describe('Max rows in the legacy array (default 200). Omit in page mode.'),
    query: z.string().optional().describe('Projects filter syntax, e.g. "assignee:octocat -status:Done"'),
    pageSize: z.number().int().min(1).max(100).optional().describe('Use page mode (default page size 100).'),
    cursor: z.string().min(1).max(2048).optional().describe('Previous nextCursor. Reuse the same project, query and archive scope.'),
    archive: z.enum(['active','archived','all']).optional().describe('Use page mode with the selected archive scope (default active).'),
    itemId: z.string().min(1).max(256).optional().describe('Project item node ID, not issue or pull request ID. Selects field-value mode.'),
    fieldValuesPageSize: z.number().int().min(1).max(100).optional().describe('Number of field values to return for itemId (default 100).'),
    fieldValuesContinuation: z.string().min(1).max(8198).optional().describe('Previous fieldValuesPage.continuation, bound to this exact project item.'),
  },
  async ({ owner, number, limit, query, pageSize, cursor, archive, itemId, fieldValuesPageSize, fieldValuesContinuation }) => safe(() => {
    if (itemId !== undefined || fieldValuesPageSize !== undefined || fieldValuesContinuation !== undefined) {
      if (itemId === undefined || [limit, query, pageSize, cursor, archive].some(v => v !== undefined)) {
        throw new Error('Field-value mode requires itemId and cannot be combined with item list controls.');
      }
      return text(readProjectItemFieldValues(ownerRoot(owner), (doc, { item, ...vars }) => {
        const flags = ['-f', 'login=' + vars.login, '-F', 'number=' + vars.number, '-f', 'item=' + item, '-F', 'first=' + vars.first];
        if (vars.after !== undefined) flags.push('-f', 'after=' + vars.after);
        return gql(doc, ...flags);
      }, { owner, number, itemId, fieldValuesPageSize, fieldValuesContinuation }));
    }
    if (pageSize !== undefined || cursor !== undefined || archive !== undefined) {
      if (limit !== undefined) throw new Error('Use pageSize instead of limit in page mode.');
      return text(readProjectItems(ownerRoot(owner), (doc, vars) => queryProject(gql, doc, vars),
        { owner, number, limit: pageSize ?? 100, query, cursor, archive }));
    }
    const args = ['project', 'item-list', String(number), '--owner', owner, '--format', 'json', '--limit', String(limit ?? 200)];
    if (query) args.push('--query', query);
    return legacyItemResult(JSON.parse(gh(...args).stdout));
  }),
);

server.tool(
  'gh_project_item_add',
  'Add an existing issue or pull request to a project board by URL.',
  {
    owner: z.string().describe('Project owner login'),
    number: z.number().describe('Project number'),
    url: z.string().describe('Full URL of the issue or PR to add'),
  },
  async ({ owner, number, url }) => safe(() => {
    const r = gh('project', 'item-add', String(number), '--owner', owner, '--url', url, '--format', 'json');
    return text(JSON.parse(r.stdout));
  }),
);

server.tool(
  'gh_project_item_create',
  'Create a draft-issue item directly on a project board (no repo issue). Draft issues live only on the board until converted with gh_project_draft_convert. Returns the created item (with its id).',
  {
    owner: z.string().describe('Project owner login'),
    number: z.number().describe('Project number'),
    title: z.string().describe('Draft issue title'),
    body: z.string().optional().describe('Draft issue body (markdown)'),
  },
  async ({ owner, number, title, body }) => safe(() => {
    const args = ['project', 'item-create', String(number), '--owner', owner, '--title', title, '--format', 'json'];
    if (body !== undefined) args.push('--body', body);
    const r = gh(...args);
    return text(JSON.parse(r.stdout));
  }),
);

server.tool(
  'gh_project_draft_edit',
  'Edit a draft issue item\'s title and/or body (updateProjectV2DraftIssue). Accepts the project ITEM id (PVTI_…, from gh_project_item_create/list) and resolves the draft-content id (DI_…) that gh requires; a DI_ id is also accepted directly. For draft items only; use gh_project_item_edit for field values.',
  {
    itemId: z.string().describe('Draft item node ID (PVTI_…) or draft-content id (DI_…)'),
    title: z.string().optional().describe('New title'),
    body: z.string().optional().describe('New body (markdown)'),
  },
  async ({ itemId, title, body }) => safe(() => {
    if (title === undefined && body === undefined) throw new Error('Pass at least one of title/body.');
    // gh project item-edit --id expects the draft CONTENT id (DI_…), not the item id (PVTI_…).
    let draftId = itemId;
    if (!itemId.startsWith('DI_')) {
      const q = `{ node(id: "${gqlStr(itemId)}") { ... on ProjectV2Item { content { __typename ... on DraftIssue { id } } } } }`;
      const contentId = gql(q).data.node?.content?.id;
      if (!contentId) throw new Error('Could not resolve a draft-content id from that item id — is it a draft issue item?');
      draftId = contentId;
    }
    const args = ['project', 'item-edit', '--id', draftId, '--format', 'json'];
    if (title !== undefined) args.push('--title', title);
    if (body !== undefined) args.push('--body', body);
    const r = gh(...args);
    return text(r.stdout || 'Draft updated.');
  }),
);

server.tool(
  'gh_project_draft_convert',
  'Convert a draft-issue item into a real repository issue (convertProjectV2DraftIssueItemToIssue). Verify actual Project field preservation independently before and after; conversion does not establish implementation or completion dates.',
  {
    itemId: z.string().describe('Draft item node ID'),
    repoOwner: z.string().describe('Owner of the repo to create the issue in'),
    repo: z.string().describe('Repo name (without owner) to create the issue in'),
  },
  async ({ itemId, repoOwner, repo }) => safe(() => {
    const repoId = gh('api', `repos/${repoOwner}/${repo}`, '--jq', '.node_id').stdout.trim();
    const q = `mutation { convertProjectV2DraftIssueItemToIssue(input: {itemId: "${itemId}", repositoryId: "${repoId}"}) { item { id content { ... on Issue { number url } } } } }`;
    const r = gql(q);
    return text(r.data.convertProjectV2DraftIssueItemToIssue.item);
  }),
);

const itemScope = {
  owner: z.string().min(1).optional().describe('Expected project owner login. Supply with number.'),
  number: z.number().int().positive().optional().describe('Expected project number. Supply with owner.'),
};
const allowedOwners = process.env.GH_PROJECTS_ITEM_OWNERS?.split(',').map(o=>o.trim()).filter(Boolean);

server.tool(
  'gh_project_item_scope',
  'Read-only. Verify the board owner and both item and field memberships before editing.',
  {...itemScope,projectId:z.string().min(1), itemId:z.string().min(1), fieldId:z.string().min(1)},
  async args => safe(() => text(verifyItemScope(gql,args,allowedOwners))),
);

server.tool(
  'gh_project_item_edit',
  'Set or clear one Project item field value. MULTI_SELECT uses values[] of option IDs; other select/iteration values use value with the current option/iteration ID.',
  {
    ...itemScope,
    projectId: z.string().describe('Project node ID (e.g. "PVT_kwHODNwyZM4B...")'),
    itemId: z.string().describe('Project item node ID'),
    fieldId: z.string().describe('Field node ID'),
    valueType: z.enum(['text', 'number', 'date', 'single_select', 'multi_select', 'iteration']).describe('Which kind of value this field holds'),
    value: z.string().optional().describe('Value for text/number/date/single_select/iteration. Omit with clear=true.'),
    values: z.array(z.string()).optional().describe('MULTI_SELECT option IDs. Use clear=true to clear the field.'),
    clear: z.boolean().optional().describe('Clear the field instead of setting a value'),
  },
  async ({ projectId, itemId, fieldId, valueType, value, values, clear, owner, number }) => safe(() => {
    verifyItemScope(gql,{projectId,itemId,fieldId,owner,number},allowedOwners);
    if (valueType === 'multi_select') {
      return text(updateMultiSelectItemField(gql, { projectId, itemId, fieldId, optionIds: values ?? [], clear: Boolean(clear) }));
    }
    if (values !== undefined) throw new Error('values is only valid when valueType is multi_select.');
    const args = ['project', 'item-edit', '--id', itemId, '--project-id', projectId, '--field-id', fieldId];
    if (clear) {
      args.push('--clear');
    } else {
      if (value === undefined) throw new Error('value is required unless clear=true');
      const flag = { text: '--text', number: '--number', date: '--date', single_select: '--single-select-option-id', iteration: '--iteration-id' }[valueType];
      args.push(flag, value);
    }
    gh(...args);
    return text('Field updated.');
  }),
);

server.tool(
  'gh_project_item_archive',
  'Archive (or unarchive) an item on a project board without deleting the underlying issue/PR.',
  {
    owner: z.string().describe('Project owner login'),
    number: z.number().describe('Project number'),
    itemId: z.string().describe('Project item node ID'),
    undo: z.boolean().optional().describe('Unarchive instead of archive'),
  },
  async ({ owner, number, itemId, undo }) => safe(() => {
    const args = ['project', 'item-archive', String(number), '--owner', owner, '--id', itemId];
    if (undo) args.push('--undo');
    gh(...args);
    return text(undo ? 'Unarchived.' : 'Archived.');
  }),
);

server.tool(
  'gh_project_item_delete',
  'Remove an item from a project board permanently (distinct from archive). Does NOT delete the underlying issue/PR. Destructive — requires confirm:true.',
  {
    owner: z.string().describe('Project owner login'),
    number: z.number().describe('Project number'),
    itemId: z.string().describe('Project item node ID'),
    confirm: z.boolean().describe('Must be true to proceed'),
  },
  async ({ owner, number, itemId, confirm }) => safe(() => {
    assertConfirmed(confirm, 'delete item');
    gh('project', 'item-delete', String(number), '--owner', owner, '--id', itemId);
    return text('Item removed from board.');
  }),
);

server.tool(
  'gh_project_item_move',
  'Reorder an item on the board. Places it after afterItemId, or at the top if omitted (updateProjectV2ItemPosition).',
  {
    projectId: z.string().describe('Project node ID'),
    itemId: z.string().describe('Item node ID to move'),
    afterItemId: z.string().optional().describe('Place the item after this item; omit to move to the top'),
  },
  async ({ projectId, itemId, afterItemId }) => safe(() => {
    const decls = ['$p:ID!', '$i:ID!']; const inputs = ['projectId:$p', 'itemId:$i']; const args = ['-f', `p=${projectId}`, '-f', `i=${itemId}`];
    if (afterItemId) { decls.push('$a:ID'); inputs.push('afterId:$a'); args.push('-f', `a=${afterItemId}`); }
    const q = `mutation(${decls.join(',')}){updateProjectV2ItemPosition(input:{${inputs.join(',')}}){items(first:1){nodes{id}}}}`;
    gql(q, ...args);
    return text('Item moved.');
  }),
);

// ── Views (GraphQL-backed; optional groupBy remains a UI fallback) ─────────────

server.tool(
  'gh_project_views_list',
  'List all project views with IDs, layout, filter, visible fields and grouping. Checks page totals and returns an error if enumeration fails. Explicit roadmapDateFieldsViewId requests scoped browser observation of roadmap axes; unavailable on API-only hosts.',
  {
    owner: z.string().describe('Project owner login'),
    number: z.number().describe('Project number'),
    roadmapDateFieldsViewId: roadmapDateFieldsViewIdSchema,
  },
  async ({ owner, number, roadmapDateFieldsViewId }) => safe(async () => roadmapDateFieldsViewId===undefined?text(viewApi.readProject(owner, number).views):readRoadmapDateFields({owner,number,viewId:roadmapDateFieldsViewId,observer:roadmapAxisObserver,api:viewApi})),
);

// ── Issues & labels ──────────────────────────────────────────────────────────

server.tool(
  'gh_issue_create',
  'Create an issue in a repo. Body is written via a temp file to avoid shell-escaping issues with newlines/quotes.',
  {
    owner: z.string().describe('Repo owner login'),
    repo: z.string().describe('Repo name (without owner)'),
    title: z.string().describe('Issue title'),
    body: z.string().optional().describe('Issue body (markdown)'),
    labels: z.array(z.string()).optional().describe('Labels to apply (must already exist — use gh_label_ensure first)'),
    milestone: z.string().optional().describe('Milestone title (not number) to assign'),
  },
  async ({ owner, repo, title, body, labels, milestone }) => safe(() => {
    const tmpFile = join(tmpdir(), `gh-issue-body-${Date.now()}.md`);
    writeFileSync(tmpFile, body ?? '', 'utf8');
    try {
      const args = ['issue', 'create', '--repo', `${owner}/${repo}`, '--title', title, '--body-file', tmpFile];
      for (const l of labels ?? []) args.push('--label', l);
      if (milestone) args.push('--milestone', milestone);
      const r = gh(...args);
      return text({ url: r.stdout });
    } finally {
      try { unlinkSync(tmpFile); } catch { /* best effort */ }
    }
  }),
);

server.tool(
  'gh_issue_list',
  'List issues in a repo, including each issue\'s GraphQL node id (needed by gh_subissue_link).',
  {
    owner: z.string().describe('Repo owner login'),
    repo: z.string().describe('Repo name (without owner)'),
    state: z.enum(['open', 'closed', 'all']).optional().describe('Filter by state (default: open)'),
    limit: z.number().optional().describe('Max issues to return (default 200)'),
  },
  async ({ owner, repo, state, limit }) => safe(() => {
    const r = gh('issue', 'list', '--repo', `${owner}/${repo}`, '--state', state ?? 'open', '--limit', String(limit ?? 200), '--json', 'id,number,title,url,state,labels');
    return text(JSON.parse(r.stdout));
  }),
);

server.tool(
  'gh_label_ensure',
  'Create a label in a repo if it does not already exist (idempotent — safe to call every time before using a label).',
  {
    owner: z.string().describe('Repo owner login'),
    repo: z.string().describe('Repo name (without owner)'),
    name: z.string().describe('Label name'),
    color: z.string().describe('Hex color, no leading #, e.g. "84b6eb"'),
    description: z.string().optional(),
  },
  async ({ owner, repo, name, color, description }) => safe(() => {
    const existingRaw = gh('label', 'list', '--repo', `${owner}/${repo}`, '--json', 'name');
    const existing = new Set(JSON.parse(existingRaw.stdout).map((l) => l.name));
    if (existing.has(name)) return text(`Label "${name}" already exists — skipped.`);
    const args = ['label', 'create', name, '--repo', `${owner}/${repo}`, '--color', color];
    if (description) args.push('--description', description);
    gh(...args);
    return text(`Created label "${name}".`);
  }),
);

// ── Native sub-issues & status updates ──────────────────────────────────

server.tool(
  'gh_subissue_link',
  'Preview native sub-issue linking for two issue node IDs in the same repository. Only set apply=true with user approval for this exact pair. Never moves a child from another parent. Get node IDs from gh_issue_list.',
  {
    parentNodeId: z.string().min(1).max(256).describe('Parent issue GraphQL node ID'),
    childNodeId: z.string().min(1).max(256).describe('Child issue GraphQL node ID'),
    apply: z.boolean().optional().describe('Default false: read-only preview. True: attach only if the child has no parent.'),
  },
  async (args) => safe(() => text(linkSubissue(gql, args, {
    writeRepos: subissueWriteRepos,
    secrets: [getRequestBackend()?.token, process.env.GH_PROJECTS_TOKEN, process.env.GITHUB_TOKEN, process.env.GH_TOKEN],
  }))),
);

// Keep the draft-07 date format without publishing Zod's implementation regex.
const isoDate = z.iso.date();
const statusDate = z.string().refine(value => isoDate.safeParse(value).success)
  .meta({ format: 'date' }).optional();
server.tool(
  'gh_status_update_create',
  'Post a status update on a project (the "Add status update" feature on the project overview page). Requires project write scope.',
  {
    projectId: z.string().describe('Project node ID'),
    status: z.enum(['ON_TRACK', 'AT_RISK', 'OFF_TRACK', 'COMPLETE', 'INACTIVE']).describe('Status value'),
    startDate: statusDate,
    targetDate: statusDate,
    body: z.string().optional().describe('Status update body (markdown)'),
  },
  async ({ projectId, status, body, startDate, targetDate }) => safe(() => {
    if (startDate && targetDate && targetDate < startDate) throw new Error('targetDate precedes startDate.');
    const q = `mutation($p:ID!,$s:ProjectV2StatusUpdateStatus!,$b:String,$sd:Date,$td:Date){createProjectV2StatusUpdate(input:{projectId:$p,status:$s,body:$b,startDate:$sd,targetDate:$td}){statusUpdate{id status startDate targetDate}}}`;
    const args = ['-f', `p=${projectId}`, '-f', `s=${status}`];
    if (startDate) args.push('-f','sd='+startDate);
    if (targetDate) args.push('-f','td='+targetDate);
    if (body) args.push('-f', `b=${body}`);
    const r = gql(q, ...args);
    return text(r.data);
  }),
);

server.tool(
  'gh_subissue_unlink',
  'Remove a sub-issue link (removeSubIssue). Detaches the child; deletes neither issue.',
  {
    parentNodeId: z.string().describe('Parent issue GraphQL node ID'),
    childNodeId: z.string().describe('Sub-issue GraphQL node ID to detach'),
  },
  async ({ parentNodeId, childNodeId }) => safe(() => {
    const q = `mutation($p:ID!,$c:ID!){removeSubIssue(input:{issueId:$p,subIssueId:$c}){issue{number}}}`;
    const r = gql(q, '-f', `p=${parentNodeId}`, '-f', `c=${childNodeId}`);
    return text(r.data);
  }),
);

server.tool(
  'gh_subissue_reprioritize',
  'Reorder a sub-issue within its parent (reprioritizeSubIssue). Places it after afterChildNodeId, or at the top if omitted.',
  {
    parentNodeId: z.string().describe('Parent issue node ID'),
    childNodeId: z.string().describe('Sub-issue node ID to move'),
    afterChildNodeId: z.string().optional().describe('Place after this sub-issue; omit for top'),
  },
  async ({ parentNodeId, childNodeId, afterChildNodeId }) => safe(() => {
    const decls = ['$p:ID!', '$c:ID!']; const inputs = ['issueId:$p', 'subIssueId:$c']; const args = ['-f', `p=${parentNodeId}`, '-f', `c=${childNodeId}`];
    if (afterChildNodeId) { decls.push('$a:ID'); inputs.push('afterId:$a'); args.push('-f', `a=${afterChildNodeId}`); }
    const q = `mutation(${decls.join(',')}){reprioritizeSubIssue(input:{${inputs.join(',')}}){issue{number}}}`;
    const r = gql(q, ...args);
    return text(r.data);
  }),
);

server.tool(
  'gh_status_update_edit',
  'Edit an existing project status update (any of status/body/startDate/targetDate).',
  {
    statusUpdateId: z.string().describe('Status update node ID (from gh_status_update_list)'),
    status: z.enum(['ON_TRACK', 'AT_RISK', 'OFF_TRACK', 'COMPLETE', 'INACTIVE']).optional(),
    body: z.string().optional(),
    startDate: z.string().optional().describe('YYYY-MM-DD'),
    targetDate: z.string().optional().describe('YYYY-MM-DD'),
  },
  async ({ statusUpdateId, status, body, startDate, targetDate }) => safe(() => {
    const decls = ['$id:ID!']; const inputs = ['statusUpdateId:$id']; const args = ['-f', `id=${statusUpdateId}`];
    if (status !== undefined) { decls.push('$s:ProjectV2StatusUpdateStatus'); inputs.push('status:$s'); args.push('-f', `s=${status}`); }
    if (body !== undefined) { decls.push('$b:String'); inputs.push('body:$b'); args.push('-f', `b=${body}`); }
    if (startDate !== undefined) { decls.push('$sd:Date'); inputs.push('startDate:$sd'); args.push('-f', `sd=${startDate}`); }
    if (targetDate !== undefined) { decls.push('$td:Date'); inputs.push('targetDate:$td'); args.push('-f', `td=${targetDate}`); }
    if (decls.length === 1) throw new Error('Pass at least one field to edit.');
    const q = `mutation(${decls.join(',')}){updateProjectV2StatusUpdate(input:{${inputs.join(',')}}){statusUpdate{id status}}}`;
    const r = gql(q, ...args);
    return text(r.data.updateProjectV2StatusUpdate.statusUpdate);
  }),
);

server.tool(
  'gh_status_update_delete',
  'Delete a project status update. Destructive — requires confirm:true.',
  {
    statusUpdateId: z.string().describe('Status update node ID'),
    confirm: z.boolean().describe('Must be true to proceed'),
  },
  async ({ statusUpdateId, confirm }) => safe(() => {
    assertConfirmed(confirm, 'delete status update');
    const q = `mutation($id:ID!){deleteProjectV2StatusUpdate(input:{statusUpdateId:$id}){clientMutationId}}`;
    gql(q, '-f', `id=${statusUpdateId}`);
    return text('Status update deleted.');
  }),
);

registerViewTools(server);
registerPrTools(server);
registerIssueLifecycleTools(server);
registerIssueInspectTools(server);
registerWorkflowTools(server);
registerPreflightTool(server, { transport });
registerDeploymentTools(server, { version: SERVER_VERSION, transport });

return server.sealCatalog();
}
