import { z } from 'zod';
import { gql } from './gql.mjs';
import { assertConfirmed } from './helpers.mjs';

const workflowFields = 'id number name enabled createdAt updatedAt project { id url }';
const statusFields = 'id status body startDate targetDate updatedAt';
const view = `query Workflow($id:ID!, $number:Int!) {
  node(id:$id) { ... on ProjectV2 { id workflow(number:$number) { ${workflowFields} } } }
}`;
const remove = `mutation DeleteWorkflow($id:ID!) {
  deleteProjectV2Workflow(input:{workflowId:$id}) { deletedWorkflowId projectV2 { id } }
}`;

function pageQuery(connection, fields) {
  return `query Operations($id:ID!, $first:Int!, $after:String) {
    node(id:$id) { ... on ProjectV2 {
      id page: ${connection}(first:$first, after:$after) {
        totalCount pageInfo { hasNextPage endCursor } nodes { ${fields} }
      }
    } }
  }`;
}

const workflows = pageQuery('workflows', workflowFields);
const updates = pageQuery('statusUpdates', statusFields);

function read(projectId, result) {
  if (result?.errors?.length || result?.data?.node?.id !== projectId) {
    throw new Error('Incomplete project response. Check project ID, read permissions and server schema support.');
  }
  return result.data.node;
}

function page(query, document, {projectId, cursor, pageSize = 100}) {
  const args = ['-f', 'id=' + projectId, '-F', 'first=' + pageSize];
  if (cursor) args.push('-f', 'after=' + cursor);
  const data = read(projectId, query(document, ...args)).page;
  if (!Number.isInteger(data?.totalCount) || !Array.isArray(data.nodes)
    || data.nodes.some(n => !n?.id) || typeof data.pageInfo?.hasNextPage !== 'boolean') {
    throw new Error('Incomplete page. Check server schema and permissions.');
  }
  const {nodes, totalCount, pageInfo: {hasNextPage, endCursor}} = data;
  if (hasNextPage && (!nodes.length || !endCursor || endCursor === cursor)) {
    throw new Error('GitHub did not return a usable continuation cursor.');
  }
  return {nodes, totalCount, hasNextPage, nextCursor: hasNextPage ? endCursor : null};
}

function listUpdates(query, args) {
  if (args.pageSize !== undefined || args.cursor !== undefined) return page(query, updates, args);
  const all = [], seen = new Set();
  let cursor, total;
  do {
    const p = page(query, updates, {...args, cursor});
    total ??= p.totalCount;
    if (p.totalCount !== total || seen.has(p.nextCursor) || all.length + p.nodes.length > total) {
      throw new Error('Status update pagination changed or repeated. Retry with pageSize and cursor.');
    }
    seen.add(p.nextCursor);
    all.push(...p.nodes);
    cursor = p.nextCursor;
  } while (cursor);
  if (new Set(all.map(n => n.id)).size !== total) throw new Error('Incomplete status update enumeration.');
  return all;
}

function lookup(query, {projectId, workflowNumber}) {
  const {workflow} = read(projectId, query(view, '-f', 'id=' + projectId, '-F', 'number=' + workflowNumber));
  if (workflow === null) return null;
  if (!workflow?.id || workflow.number !== workflowNumber || workflow.project?.id !== projectId) {
    throw new Error('Workflow identity could not be verified.');
  }
  return workflow;
}

function deleteWorkflow(query, args) {
  assertConfirmed(args.confirm, 'delete project workflow');
  const {workflowId, projectId} = args;
  if (lookup(query, args)?.id !== workflowId) throw new Error('Workflow does not match the specified project and number.');
  let receipt;
  try {
    const response = query(remove, '-f', 'id=' + workflowId);
    receipt = response?.data?.deleteProjectV2Workflow;
    if (response?.errors?.length || receipt?.deletedWorkflowId !== workflowId
      || receipt?.projectV2?.id !== projectId || lookup(query, args) !== null) {
      throw new Error('Unexpected mutation receipt or readback.');
    }
  } catch (error) {
    throw new Error('Workflow deletion unverified. Check the workflow list before retrying. ' + error.message);
  }
  return {...receipt, verified: true};
}

export function registerProjectOperationsTools(server, query = gql) {
  const id = z.string().min(1).max(256);
  const one = {projectId: id, workflowNumber: z.number().int().positive().max(2147483647)};
  const many = {projectId: id, pageSize: z.number().int().min(1).max(100).optional(),
    cursor: z.string().min(1).max(2048).optional().describe('Opaque nextCursor from the same connection and project')};
  function tool(name, description, schema, handler) {
    server.tool(name, description, schema, async args => {
      try {
        return {content: [{type:'text', text: JSON.stringify(handler(args), null, 2)}]};
      } catch (error) {
        return {isError:true, content:[{type:'text', text:error.message}]};
      }
    });
  }
  tool('gh_project_workflow_list', 'Read one page of GitHub Projects workflows (up to 100). Follow nextCursor while hasNextPage.', many,
    args => page(query, workflows, args));
  tool('gh_project_workflow_view', 'Read a GitHub Projects workflow by its project ID and workflow number.', one, args => {
    const workflow = lookup(query, args);
    if (!workflow) throw new Error('Workflow not found or not accessible.');
    return workflow;
  });
  tool('gh_project_workflow_delete', 'Delete the exact project workflow after checking its project, number and node ID. Requires confirm:true.',
    {...one, workflowId:id, confirm:z.boolean()}, args => deleteWorkflow(query, args));
  tool('gh_status_update_list', 'List all project status updates as an array. Supply pageSize or cursor for a page with nodes, totalCount, hasNextPage and nextCursor.',
    many, args => listUpdates(query, args));
}
