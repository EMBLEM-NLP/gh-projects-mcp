import { z } from 'zod';
import { gql } from './gql.mjs';

const states = { active: 'NOT_ARCHIVED', archived: 'ARCHIVED', all: 'ARCHIVED,NOT_ARCHIVED' };
const selections = {
  fields: `__typename ... on ProjectV2FieldCommon { id name dataType isIssueField }
    ... on ProjectV2SingleSelectField { options { id name } }
    ... on ProjectV2MultiSelectField { multiSelectOptions { id name } }`,
  views: 'id number name layout filter',
  statusUpdates: 'id status body startDate targetDate createdAt updatedAt',
  items: `id type isArchived
    content {
      __typename
      ... on DraftIssue { id title }
      ... on Issue {
        id number title state url
        parent { id number url }
        subIssuesSummary { completed total percentCompleted }
      }
      ... on PullRequest { id number title prState: state url }
    }
    status: fieldValueByName(name: $statusField) {
      ... on ProjectV2ItemFieldSingleSelectValue { optionId name }
    }`,
};

export const projectQuery = `query ExportIdentity($owner:String!, $number:Int!) {
  repositoryOwner(login:$owner) {
    login
    ... on Organization { projectV2(number:$number) { ...Board } }
    ... on User { projectV2(number:$number) { ...Board } }
  }
}
fragment Board on ProjectV2 { id number title url closed updatedAt }`;

export function pageQuery(key, archive) {
  const items = key === 'items';
  if (!Object.hasOwn(selections, key) || !Object.hasOwn(states, archive)) throw new Error('Unknown export selection.');
  return `query ExportPage($id:ID!, $size:Int!, $cursor:String${items ? ', $statusField:String!' : ''}) {
    node(id:$id) {
      ... on ProjectV2 {
        id updatedAt
        ${key}(first:$size, after:$cursor${items ? ', archivedStates:[' + states[archive] + ']' : ''}) {
          totalCount pageInfo { hasNextPage endCursor }
          nodes { ${selections[key]} }
        }
      }
    }
  }`;
}

async function read(request, ...args) {
  const response = await request(...args);
  if (!response?.data || response.errors?.length) throw new Error('GitHub returned incomplete GraphQL data. Check permissions and API limits.');
  return response.data;
}

async function enumerate(request, project, key, {archive, pageSize, statusField}) {
  const query = pageQuery(key, archive);
  const args = ['-f', 'id=' + project.id, '-F', 'size=' + pageSize];
  if (key === 'items') args.push('-f', 'statusField=' + statusField);
  const nodes = [], ids = new Set(), cursors = new Set();
  let cursor, expected;
  do {
    const {node} = await read(request, query, ...args, ...(cursor ? ['-f','cursor=' + cursor] : []));
    const page = node?.[key];
    if (node?.id !== project.id || node.updatedAt !== project.updatedAt || !Array.isArray(page?.nodes)
        || !Number.isSafeInteger(page.totalCount) || typeof page.pageInfo?.hasNextPage !== 'boolean') {
      throw new Error('Project changed or incomplete ' + key + ' page. Retry export.');
    }
    expected ??= page.totalCount;
    if (page.totalCount !== expected) throw new Error(key + ' count changed during export.');
    for (const entry of page.nodes) {
      if (!entry?.id || ids.has(entry.id)) throw new Error('Missing or duplicate ID in ' + key + '.');
      if (key === 'items' && (typeof entry.isArchived !== 'boolean' ||
          (archive !== 'all' && entry.isArchived !== (archive === 'archived')))) {
        throw new Error('GitHub returned unexpected archive state.');
      }
      ids.add(entry.id);
      nodes.push(entry);
    }
    if (!page.pageInfo.hasNextPage) break;
    cursor = page.pageInfo.endCursor;
    if (!cursor || cursors.has(cursor) || !page.nodes.length || nodes.length >= expected) {
      throw new Error('Invalid pagination cursor or count in ' + key + '.');
    }
    cursors.add(cursor);
  } while (cursor);
  if (nodes.length !== expected) throw new Error('Truncated ' + key + ' export.');
  return { totalCount: expected, complete: true, nodes };
}

// Single normalized CSV with a JSON payload so nested hierarchy and metadata
// remain lossless. All cells begin with a safe constant or JSON punctuation.
function csv(report) {
  const quote = value => '"' + JSON.stringify(value).replaceAll('"','""') + '"';
  const rows = ['section,index,json', 'project,0,' + quote(report.project), 'scope,0,' + quote(report.scope)];
  for (const key of Object.keys(selections)) {
    report[key].nodes.forEach((node,i) => rows.push(key + ',' + i + ',' + quote(node)));
  }
  return rows.join('\r\n') + '\r\n';
}

export async function exportProject({owner, number, archive = 'active', pageSize = 50, format = 'json', statusField = 'Status'}, request = gql) {
  const {repositoryOwner} = await read(request, projectQuery, '-f','owner=' + owner, '-F','number=' + number);
  const project = repositoryOwner?.projectV2;
  if (!project?.id) throw new Error('Project unavailable. Check owner, project number and permissions.');
  const report = {project: {...project, owner: repositoryOwner.login}, scope: {archive,statusField}};
  for (const key of Object.keys(selections)) {
    report[key] = await enumerate(request, project, key, {archive,pageSize,statusField});
  }
  const status = report.fields.nodes.filter(field => field.name === statusField);
  report.scope.statusAvailable = status.length === 1 && status[0].dataType === 'SINGLE_SELECT';
  let unavailable = 0;
  for (const item of report.items.nodes) {
    if (!item.content?.id) unavailable++;
    if (item.content?.prState) {
      item.content.state = item.content.prState;
      delete item.content.prState;
    }
    if (!report.scope.statusAvailable || !item.status?.optionId) item.status = null;
  }
  report.scope.unavailableContent = unavailable;
  return format === 'csv' ? csv(report) : JSON.stringify(report);
}

export function registerProjectExportTools(server) {
  server.registerTool('gh_project_export', {
    description: 'Read all pages of project field definitions, views, status updates and items with status, parent and progress. JSON or CSV. Fails on pagination gaps. Excludes private content unavailable to the viewer.',
    inputSchema: {
      owner: z.string().regex(/^[a-zA-Z0-9_-]+$/),
      number: z.number().int().positive().max(2147483647),
      archive: z.enum(['active','archived','all']).default('active'),
      pageSize: z.number().int().min(1).max(100).default(50),
      statusField: z.string().min(1).max(100).default('Status'),
      format: z.enum(['json','csv']).default('json'),
    },
    annotations: {readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint:true},
  }, async input => {
    try {
      return {content:[{type:'text', text:await exportProject(input)}]};
    } catch (error) {
      return {isError:true, content:[{type:'text', text:error.message}]};
    }
  });
}
