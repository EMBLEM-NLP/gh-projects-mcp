import { z } from 'zod';

export const SNAPSHOT_QUERY = /* GraphQL */ `
query ProjectSnapshot($owner: String!, $number: Int!, $limit: Int!, $after: String, $filter: String, $statusField: String!) {
  repositoryOwner(login: $owner) {
    login
    ... on User { projectV2(number: $number) { ...SnapshotFields } }
    ... on Organization { projectV2(number: $number) { ...SnapshotFields } }
  }
}
fragment SnapshotFields on ProjectV2 {
  id number title url public closed shortDescription updatedAt
  fields(first: 25) {
    totalCount pageInfo { hasNextPage }
    nodes { __typename ... on ProjectV2FieldCommon { id name dataType isIssueField } }
  }
  views(first: 15) {
    totalCount pageInfo { hasNextPage }
    nodes { id number name layout filter }
  }
  items(first: $limit, after: $after, query: $filter) {
    totalCount pageInfo { hasNextPage endCursor }
    nodes {
      id type isArchived
      content {
        ... on DraftIssue { id title }
        ... on Issue { id number title url state parent { id number url } subIssuesSummary { total completed percentCompleted } }
        ... on PullRequest { id number title url prState: state }
      }
      status: fieldValueByName(name: $statusField) {
        ... on ProjectV2ItemFieldSingleSelectValue { optionId name }
      }
    }
  }
}`;

function normalizeContent(content) {
  if (!content?.id) return null;
  const {prState, ...value} = content;
  return prState ? {...value, state: prState} : value;
}

function boundedMetadata(conn) {
  return { nodes: conn.nodes.filter((node) => node?.id), totalCount: conn.totalCount,
    truncated: conn.pageInfo.hasNextPage };
}

export function summarizeSnapshot(data, input) {
  const owner = data?.repositoryOwner;
  const board = owner?.projectV2;
  if (!board) throw new Error('Project not found or not accessible with the current GitHub credentials.');
  const page = board.items;
  if ([page, board.fields, board.views].some((c) => !c?.pageInfo || !Array.isArray(c.nodes))) {
    throw new Error('GitHub returned an incomplete project response.');
  }
  const hasNextPage = page.pageInfo.hasNextPage;
  const nextCursor = hasNextPage ? page.pageInfo.endCursor : null;
  if (hasNextPage && (!nextCursor || nextCursor === input.cursor)) {
    throw new Error('GitHub did not provide a usable next cursor.');
  }
  const items = page.nodes.filter(Boolean).map(({ id, type, isArchived, status, content }) => ({
    id, type, archived: isArchived, status: status?.optionId ? status : null,
    content: normalizeContent(content),
  }));
  const byStatus = new Map();
  let unassignedOrUnavailable = 0;
  for (const item of items) {
    if (!item.status) {
      unassignedOrUnavailable += 1;
      continue;
    }
    const { optionId, name } = item.status;
    byStatus.set(optionId, { optionId, name, count: (byStatus.get(optionId)?.count ?? 0) + 1 });
  }
  return {
    project: { id: board.id, owner: owner.login, number: board.number, title: board.title, url: board.url,
      visibility: board.public ? 'PUBLIC' : 'PRIVATE', closed: board.closed,
      description: board.shortDescription, updatedAt: board.updatedAt },
    fields: boundedMetadata(board.fields),
    views: boundedMetadata(board.views),
    items: { nodes: items, returnedCount: items.length, githubConnectionTotalCount: page.totalCount,
      query: input.query ?? null, nextCursor, hasNextPage },
    statusCounts: { scope: 'returned_items_only', field: input.statusField,
      byStatus: [...byStatus.values()], unassignedOrUnavailable,
      completeForQuery: !input.cursor && !hasNextPage && items.length === page.totalCount },
  };
}

export function registerProjectSnapshot(server, { gql, safe }) {
  server.registerTool('gh_project_snapshot', {
    description: 'Read project metadata, bounded fields and views, and a page of items in one GitHub GraphQL operation. Status counts cover returned items only.',
    inputSchema: {
      owner: z.string().min(1).max(39).regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/),
      number: z.number().int().positive().max(2147483647),
      limit: z.number().int().min(1).max(50).default(20),
      cursor: z.string().min(1).max(1024).optional().describe('Opaque nextCursor; reuse the original project and filters'),
      query: z.string().min(1).max(250).optional().describe('GitHub Projects item filter, e.g. status:Done'),
      statusField: z.string().min(1).max(100).default('Status').describe('Exact single-select field name'),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, async (args) => safe(async () => {
    const variables = ['-f', 'owner=' + args.owner, '-F', 'number=' + args.number,
      '-F', 'limit=' + args.limit, '-f', 'statusField=' + args.statusField];
    if (args.cursor !== undefined) variables.push('-f', 'after=' + args.cursor);
    if (args.query !== undefined) variables.push('-f', 'filter=' + args.query);
    const raw = await gql(SNAPSHOT_QUERY, ...variables);
    if (raw.errors?.length) throw new Error('GitHub returned errors while reading the project.');
    return { content: [{ type: 'text', text: JSON.stringify(summarizeSnapshot(raw.data, args)) }] };
  }));
}
