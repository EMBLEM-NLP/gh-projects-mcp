import { z } from 'zod';
import { gh, gql } from './gql.mjs';
import { readIssueForLifecycle } from './issue-lifecycle.mjs';

const ref = 'id number title url state';
const page = `totalCount nodes { ${ref} } pageInfo { hasNextPage endCursor }`;
const hierarchy = `parent { ${ref} }
  subIssuesSummary { completed total percentCompleted }
  subIssues(first: 100) { ${page} }`;
const dependencies = `blockedBy(first: 100) { ${page} }
  blocking(first: 100) { ${page} }`;

// Independent probes keep hierarchy available on hosts without dependency fields.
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
  const deps = relationships(issue.node_id, dependencies);
  const fields = {
    id: issue.node_id, number, title: issue.title, url: issue.html_url,
    state: issue.state, stateReason: issue.state_reason,
    labels: issue.labels?.map(label => typeof label === 'string' ? label : label.name),
    assignees: issue.assignees?.map(user => user.login),
    type: issue.type && { id: issue.type.id, name: issue.type.name },
    milestone: issue.milestone && { number: issue.milestone.number, title: issue.milestone.title },
    parent: tree.parent, subIssuesSummary: tree.subIssuesSummary, subIssues: tree.subIssues,
    blockedBy: deps.blockedBy, blocking: deps.blocking,
  };
  const unavailable = Object.keys(fields).filter(key => fields[key] === undefined);
  return { ...fields, unavailable };
}

export function registerIssueInspectTools(server) {
  server.tool(
    'gh_issue_inspect',
    'Read issue metadata, REST stateReason, parent, progress and first 100 sub-issues and dependencies per connection. Check pageInfo.hasNextPage for truncation. Missing fields are listed in unavailable. Pull requests are refused.',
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
