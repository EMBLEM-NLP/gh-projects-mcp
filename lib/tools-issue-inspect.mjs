import { z } from 'zod';
import { gh, gql } from './gql.mjs';
import { readIssueForLifecycle } from './issue-lifecycle.mjs';

const ref = 'id number title url state';
const page = `totalCount nodes { ${ref} } pageInfo { hasNextPage endCursor }`;
const hierarchy = `parent { ${ref} }
  subIssuesSummary { completed total percentCompleted }
  subIssues(first: 100) { ${page} }`;
const perPage = 100;
const maxPages = 5;
const directions = { blockedBy: 'blocked_by', blocking: 'blocking' };

function dependencyNode(issue) {
  if (
    !issue || issue.pull_request || !Number.isSafeInteger(issue.id) || issue.id <= 0
    || typeof issue.node_id !== 'string' || !issue.node_id
    || !Number.isSafeInteger(issue.number) || issue.number <= 0
    || typeof issue.title !== 'string' || !['open', 'closed'].includes(issue.state)
    || typeof issue.html_url !== 'string' || !/^https?:\/\//i.test(issue.html_url)
  ) throw new Error('Unexpected dependency issue response.');
  return {
    id: issue.node_id, databaseId: issue.id, number: issue.number, title: issue.title,
    url: issue.html_url, state: issue.state.toUpperCase(),
  };
}

function errorStatus(error) {
  const code = error.status ?? error.statusCode
    ?? /(?:GitHub API |HTTP (?:status )?)([1-5][0-9]{2})\b/i.exec(error.message ?? '')?.[1];
  return Number(code) || null;
}

function readDependencies(owner, repo, number, direction) {
  // Native GitHub REST edges. Hierarchy and Project membership are not dependencies.
  const root = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${number}/dependencies/${direction}`;
  const nodes = new Map();
  for (let index = 1; index <= maxPages; index++) {
    try {
      const rows = JSON.parse(gh('api', `${root}?per_page=${perPage}&page=${index}`).stdout);
      if (!Array.isArray(rows) || rows.length > perPage) throw new Error('Unexpected dependency page.');
      const pageNodes = rows.map(dependencyNode);
      for (const node of pageNodes) nodes.set(node.id, node);
      if (rows.length < perPage) {
        return {
          connection: {
            nodes: [...nodes.values()], totalCount: nodes.size,
            pageInfo: { hasNextPage: false, endCursor: null },
          },
          status: { availability: 'complete', pagesRead: index },
        };
      }
    } catch (error) {
      const httpStatus = errorStatus(error);
      return {
        connection: index === 1 ? undefined : {
          nodes: [...nodes.values()], totalCount: null,
          pageInfo: { hasNextPage: true, endCursor: null, nextPage: index },
        },
        status: {
          availability: index === 1 ? 'unavailable' : 'partial',
          reason: httpStatus === 403 ? 'forbidden' : httpStatus === 404 ? 'not-found-or-inaccessible' : 'request-failed',
          httpStatus, pagesRead: index - 1,
        },
      };
    }
  }
  return {
    connection: {
      nodes: [...nodes.values()], totalCount: null,
      pageInfo: { hasNextPage: true, endCursor: null, nextPage: maxPages + 1 },
    },
    status: { availability: 'partial', reason: 'page-limit', pagesRead: maxPages },
  };
}

// Hierarchy is fetched separately from the native dependency edges.
function relationships(id, selection) {
  if (!id) return {};
  try {
    return gql(`query($id: ID!) {
      node(id: $id) { ... on Issue { ${selection} } }
    }`, '-f', `id=${id}`).data?.node ?? {};
  } catch {
    // An unavailable relationship must never look like a verified empty list.
    return {};
  }
}

function inspect({ owner, repo, number }) {
  const issue = readIssueForLifecycle(gh, owner, repo, number);
  if (issue.number !== number || !issue.node_id) throw new Error('Unexpected issue response.');
  const tree = relationships(issue.node_id, hierarchy);
  const deps = Object.fromEntries(Object.entries(directions).map(([key, direction]) => [
    key, readDependencies(owner, repo, number, direction),
  ]));
  const fields = {
    id: issue.node_id, number, title: issue.title, url: issue.html_url,
    state: issue.state, stateReason: issue.state_reason,
    labels: issue.labels?.map(label => typeof label === 'string' ? label : label.name),
    assignees: issue.assignees?.map(user => user.login),
    type: issue.type && { id: issue.type.id, name: issue.type.name },
    milestone: issue.milestone && { number: issue.milestone.number, title: issue.milestone.title },
    parent: tree.parent, subIssuesSummary: tree.subIssuesSummary, subIssues: tree.subIssues,
    blockedBy: deps.blockedBy.connection, blocking: deps.blocking.connection,
    dependencyStatus: { blockedBy: deps.blockedBy.status, blocking: deps.blocking.status },
  };
  const unavailable = Object.keys(fields).filter(key => fields[key] === undefined);
  return { ...fields, unavailable };
}

export function registerIssueInspectTools(server) {
  server.tool(
    'gh_issue_inspect',
    'Read issue metadata, REST stateReason, parent, progress, first 100 sub-issues and paginated native dependencies. Check pageInfo.hasNextPage and dependencyStatus for truncation or unavailable edges. Missing fields are listed in unavailable. Pull requests are refused.',
    {
      owner: z.string().regex(/^[A-Za-z0-9_-]+$/),
      repo: z.string().regex(/^(?!\.{1,2}$)[A-Za-z0-9_.-]+$/),
      number: z.number().int().positive(),
    },
    async (params) => {
      try {
        return { content: [{ type: 'text', text: JSON.stringify(inspect(params), null, 2) }] };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: error.message }] };
      }
    },
  );
  return server;
}
