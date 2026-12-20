// Project read queries share the same pagination checks for CLI and direct API.
// Only scalar variables are needed here. The CLI reserves "query" for the document.
export function queryProject(gql, query, { login, number, first, after, filter }) {
  const args = ['-f', 'login=' + login, '-F', 'number=' + number, '-F', 'first=' + first];
  if (after != null) args.push('-f', 'after=' + after);
  if (filter !== undefined) args.push('-f', 'filter=' + filter);
  return gql(query, ...args);
}

// The limit bounds one response. A resumed response is a suffix, so it can
// exhaust the cursor without containing every row in the original connection.
export function readProjectConnection(name, root, request, { limit = Infinity, cursor = null } = {}) {
  const nodes = [],
    ids = new Set(),
    cursors = new Set();
  if (cursor) cursors.add(cursor);
  let project,
    totalCount,
    after = cursor;
  for (;;) {
    const first = Math.min(100, limit - nodes.length);
    const result = request(first, after);
    const current = result?.data?.[root]?.projectV2;
    const page = current?.[name];
    if (
      result?.errors?.length ||
      !current?.id ||
      !Array.isArray(page?.nodes) ||
      !Number.isSafeInteger(page.totalCount) ||
      page.totalCount < 0 ||
      typeof page.pageInfo?.hasNextPage !== 'boolean' ||
      page.nodes.length > first
    ) {
      throw new Error(`Incomplete project ${name} response. Check project, permissions and API limits.`);
    }
    project ??= current;
    totalCount ??= page.totalCount;
    if (current.id !== project.id || current.updatedAt !== project.updatedAt || page.totalCount !== totalCount) {
      throw new Error(`Project or ${name} count changed during pagination. Restart the read.`);
    }
    for (const node of page.nodes) {
      if (!node?.id || ids.has(node.id)) throw new Error(`Missing or duplicate ID in project ${name}.`);
      ids.add(node.id);
      nodes.push(node);
    }
    const { hasNextPage, endCursor } = page.pageInfo;
    if (
      nodes.length > totalCount ||
      (hasNextPage && nodes.length >= totalCount) ||
      (!cursor && !hasNextPage && nodes.length !== totalCount)
    ) {
      throw new Error(`Inconsistent project ${name} count. Restart the read.`);
    }
    if (
      hasNextPage &&
      (!page.nodes.length ||
        typeof endCursor !== 'string' ||
        !endCursor ||
        endCursor.length > 2048 ||
        cursors.has(endCursor))
    ) {
      throw new Error(`Invalid or repeated project ${name} cursor. Restart the read.`);
    }
    if (!hasNextPage || nodes.length === limit) {
      return {
        id: project.id,
        url: project.url,
        updatedAt: project.updatedAt,
        nodes,
        page: {
          totalCount,
          returnedCount: nodes.length,
          complete: !cursor && !hasNextPage,
          hasNextPage,
          nextCursor: hasNextPage ? endCursor : null,
        },
      };
    }
    cursors.add(endCursor);
    after = endCursor;
  }
}

const archiveStates = { active: 'NOT_ARCHIVED', archived: 'ARCHIVED', all: 'ARCHIVED,NOT_ARCHIVED' };
const field = 'field { ... on ProjectV2FieldCommon { id name } }';
const fieldValueSelection = `    __typename
    ... on ProjectV2ItemFieldTextValue { text ${field} }
    ... on ProjectV2ItemFieldNumberValue { number ${field} }
    ... on ProjectV2ItemFieldDateValue { date ${field} }
    ... on ProjectV2ItemFieldSingleSelectValue { optionId name color ${field} }
    ... on ProjectV2ItemFieldIterationValue { iterationId title startDate duration ${field} }
    ... on ProjectV2ItemFieldMultiSelectValue { value options { id name color description } ${field} }`;

function encodeContinuation(identity) {
  return 'pifv1.' + Buffer.from(JSON.stringify(identity)).toString('base64url');
}

function decodeContinuation(value, expectedItemId) {
  if (!/^pifv1\.[A-Za-z0-9_-]{1,8192}$/.test(value)) throw new Error('Invalid field values continuation; start from the first field page.');
  const encoded = value.slice(6);
  let data;
  try {
    data = JSON.parse(Buffer.from(encoded, 'base64url').toString());
  } catch {
    throw new Error('Invalid field values continuation; start from the first field page.');
  }
  if (
    !data || data.itemId !== expectedItemId ||
    typeof data.projectId !== 'string' || !data.projectId ||
    typeof data.itemUpdatedAt !== 'string' || !data.itemUpdatedAt ||
    typeof data.after !== 'string' || !data.after || data.after.length > 2048 ||
    !Number.isSafeInteger(data.seen) || data.seen < 1 ||
    !Number.isSafeInteger(data.totalCount) || data.seen >= data.totalCount
  ) throw new Error('Invalid field values continuation for this item; start from the first field page.');
  return data;
}

function readFieldValuePage(item, projectId, previous, limit = 100) {
  const { totalCount, pageInfo, nodes } = item.fieldValues ?? {};
  if (
    !Array.isArray(nodes) || !Number.isSafeInteger(totalCount) || totalCount < 0 ||
    typeof pageInfo?.hasNextPage !== 'boolean' || nodes.length > limit
  ) throw new Error('Incomplete project item field values.');

  if (previous && (
    previous.projectId !== projectId || previous.itemUpdatedAt !== item.updatedAt ||
    previous.totalCount !== totalCount
  )) throw new Error('Item identity, timestamp or field values count changed; restart the field read.');

  const nextCursor = pageInfo.hasNextPage ? pageInfo.endCursor : null;
  const seen = (previous?.seen ?? 0) + nodes.length;
  if (
    seen > totalCount ||
    (!pageInfo.hasNextPage && seen !== totalCount) ||
    (pageInfo.hasNextPage && (
      !nodes.length || seen >= totalCount || typeof nextCursor !== 'string' ||
      !nextCursor || nextCursor.length > 2048 || nextCursor === previous?.after
    ))
  ) throw new Error('Inconsistent project item field values page; restart the field read.');

  const continuation = nextCursor && typeof item.updatedAt === 'string' && item.updatedAt
    ? encodeContinuation({ projectId, itemId: item.id, itemUpdatedAt: item.updatedAt, totalCount, seen, after: nextCursor })
    : null;
  return {
    fieldValues: nodes,
    fieldValuesPage: {
      totalCount, returnedCount: nodes.length, seenCount: seen, hasNextPage: pageInfo.hasNextPage,
      nextCursor, continuation,
      complete: !previous && !pageInfo.hasNextPage && nodes.every(Boolean),
    },
  };
}

export function readProjectItemFieldValues(root, graphql, { owner, number, itemId, fieldValuesPageSize = 100, fieldValuesContinuation }) {
  const last = fieldValuesContinuation === undefined ? undefined : decodeContinuation(fieldValuesContinuation, itemId);
  const doc = `query ProjectItemFieldValues($login:String!, $number:Int!, $item:ID!, $first:Int!, $after:String) {
    ${root}(login:$login) { projectV2(number:$number) { id updatedAt } }
    node(id:$item) {
      ... on ProjectV2Item {
        id isArchived updatedAt project { id }
        fieldValues(first:$first, after:$after) {
          totalCount pageInfo { hasNextPage endCursor }
          nodes { ${fieldValueSelection} }
        }
      }
    }
  }`;
  const result = graphql(doc, { login: owner, number, item: itemId, first: fieldValuesPageSize, after: last?.after });
  const project = result?.data?.[root]?.projectV2;
  const item = result?.data?.node;
  if (
    result?.errors?.length || !project?.id || item?.id !== itemId ||
    item.project?.id !== project.id || typeof item.isArchived !== 'boolean' ||
    typeof item.updatedAt !== 'string' || !item.updatedAt
  ) throw new Error('Project item field values unavailable: verify owner, project, item ID and permissions.');
  return {
    projectId: project.id, projectUpdatedAt: project.updatedAt,
    itemId: item.id, itemUpdatedAt: item.updatedAt, isArchived: item.isArchived,
    ...readFieldValuePage(item, project.id, last, fieldValuesPageSize),
  };
}


function normalizeItem(item, archive, projectId) {
  if (
    typeof item.isArchived !== 'boolean' ||
    (archive !== 'all' && item.isArchived !== (archive === 'archived'))
  ) {
    throw new Error('Unexpected archive state in project items.');
  }
  const { fieldValues, fieldValuesPage } = readFieldValuePage(item, projectId);
  let content = item.content;
  if (content && Object.hasOwn(content, 'prState')) {
    const { prState, ...rest } = content;
    content = { ...rest, state: prState };
  }
  return {
    ...item,
    content,
    fieldValues,
    fieldValuesPage,
  };
}

export function readProjectItems(
  root,
  graphql,
  { owner, number, limit = 200, cursor, query = '', archive = 'active' },
) {
  if (!Number.isSafeInteger(limit) || limit < 1 || !Object.hasOwn(archiveStates, archive)) {
    throw new Error('Invalid item limit or archive scope.');
  }
  const doc = `query ProjectItems($login:String!, $number:Int!, $first:Int!, $after:String, $filter:String) {
    ${root}(login:$login) {
      projectV2(number:$number) {
        id updatedAt
        items(first:$first, after:$after, query:$filter, archivedStates:[${archiveStates[archive]}]) {
          totalCount pageInfo { hasNextPage endCursor }
          nodes {
            id type isArchived createdAt updatedAt
            content {
              __typename
              ... on DraftIssue { id title body }
              ... on Issue { id number title body url state repository { nameWithOwner } }
              ... on PullRequest { id number title body url prState: state repository { nameWithOwner } }
            }
            fieldValues(first:100) {
              totalCount pageInfo { hasNextPage endCursor }
              nodes { ${fieldValueSelection} }
            }
          }
        }
      }
    }
  }`;
  const { nodes, id, updatedAt, page } = readProjectConnection(
    'items',
    root,
    (first, after) => graphql(doc, { login: owner, number, first, after, filter: query }),
    { limit, cursor },
  );
  return {
    projectId: id,
    projectUpdatedAt: updatedAt,
    archive,
    ...page,
    items: nodes.map((item) => normalizeItem(item, archive, id)),
  };
}

// Preserve the legacy array as the first text block. The CLI may return no
// total and never supplies a cursor. Do not infer completeness from the limit.
export function legacyItemResult(parsed) {
  const items = Array.isArray(parsed) ? parsed : parsed?.items;
  const totalCount = parsed?.totalCount ?? null;
  if (
    !Array.isArray(items) ||
    items.some((item) => !item?.id) ||
    new Set(items.map((item) => item.id)).size !== items.length ||
    (totalCount !== null && (!Number.isSafeInteger(totalCount) || totalCount < items.length))
  ) {
    throw new Error('Invalid project item list. Check permissions and retry with pageSize.');
  }
  const complete = totalCount === items.length;
  const structuredContent = {
    items,
    archive: 'active',
    totalCount,
    returnedCount: items.length,
    complete,
    hasNextPage: totalCount === null ? null : !complete,
    nextCursor: parsed?.nextCursor ?? null,
  };
  const content = [{ type: 'text', text: JSON.stringify(items, null, 2) }];
  if (!complete) {
    const count = totalCount === null ? 'total unknown' : 'of ' + totalCount;
    content.push({
      type: 'text',
      text: `Incomplete item list (${items.length} ${count}). Use pageSize and follow nextCursor for a complete read.`,
    });
  }
  return { content, structuredContent };
}
