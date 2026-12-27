import { reportFallback } from './fallback-audit.mjs';
import { z } from 'zod';
import { normalizeView, VIEW_SELECTION } from './view-api.mjs';

export const orderedOptions = {
  sortBy: z.array(z.strictObject({ fieldId: z.string().min(1), direction: z.enum(['asc', 'desc']) })).min(1).optional()
    .describe('Creation only via gh_project_view_create_ordered. Ordered criteria using GraphQL field IDs.'),
  groupByFieldId: z.string().min(1).optional().describe('Horizontal grouping via gh_project_view_create_ordered only'),
  verticalGroupByFieldId: z.string().min(1).optional().describe('Board column field via gh_project_view_create_ordered only'),
  showHierarchy: z.boolean().optional().describe('Unsupported by the public view API. Supplying this option returns a diagnostic before any write.'),
};

export function rejectUnsupportedDisplay({ showHierarchy, sortBy, groupByFieldId, verticalGroupByFieldId }) {
  if (showHierarchy !== undefined) reportFallback('hierarchy');
  if (showHierarchy !== undefined) throw new Error('capability_unavailable: showHierarchy requires GitHub View > Show hierarchy and Save view. No write attempted.');
  if ([sortBy, groupByFieldId, verticalGroupByFieldId].some(v => v !== undefined)) {
    if (sortBy) reportFallback('sortEdit');
    throw new Error('capability_unavailable: use gh_project_view_create_ordered for a new view. For an existing view use GitHub display options and Save view. No write attempted.');
  }
}

const version = '2026-03-10';
function post(backend, path, body) {
  if (backend.kind === 'github-api') {
    return backend.request({
      url: backend.apiUrl + path, method: 'POST', body,
      headers: { ...backend.headers(), 'X-GitHub-Api-Version': version },
    });
  }
  if (backend.kind !== 'gh-cli') throw new Error('Unsupported view creation backend.');
  const result = backend.spawn('gh', ['api', path, '--method', 'POST', '-H', 'X-GitHub-Api-Version: ' + version, '--input', '-'],
    {encoding:'utf8', input:JSON.stringify(body)});
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('gh api view creation failed (status ' + result.status + ').');
  return JSON.parse(result.stdout);
}

function complete(connection, name) {
  if (connection?.pageInfo?.hasNextPage !== false || !Array.isArray(connection.nodes)
    || connection.nodes.some(node => !node?.id) || connection.nodes.length !== connection.totalCount) {
    throw new Error('Incomplete ' + name + ' preflight. No write attempted.');
  }
  return connection.nodes;
}

export function createOrderedView(backend, spec) {
  const { owner, number, name, layout, filter, visibleFieldIds, groupByFieldId, verticalGroupByFieldId, sortBy } = spec;
  rejectUnsupportedDisplay({showHierarchy:spec.showHierarchy});
  if (!sortBy?.length && !groupByFieldId && !verticalGroupByFieldId) throw new Error('Specify a sort or group field.');
  if (layout === 'roadmap' && visibleFieldIds !== undefined) throw new Error('Roadmap cannot set visible fields.');
  if (layout !== 'board' && verticalGroupByFieldId) throw new Error('Vertical grouping requires board layout.');
  const scope = backend.gql(`query($login:String!,$number:Int!) {
    repositoryOwner(login:$login) {
      __typename login
      ... on ProjectV2Owner {
        projectV2(number:$number) {
          id number url
          views(first:100) { totalCount pageInfo { hasNextPage } nodes { id name } }
          fields(first:100) { totalCount pageInfo { hasNextPage } nodes { ... on ProjectV2FieldCommon { id databaseId } } }
        }
      }
    }
  }`, '-f', 'login='+owner, '-F', 'number='+number).data?.repositoryOwner;
  const project = scope?.projectV2;
  const route = { Organization: 'orgs', User: 'users' }[scope?.__typename];
  if (!route || !project?.id || project.number !== number || scope.login?.toLowerCase() !== owner.toLowerCase()) {
    throw new Error('Cannot verify project owner or number. No write attempted.');
  }
  const views = complete(project.views, 'view');
  if (views.some(view => view.name.trim().toLowerCase() === name.trim().toLowerCase())) {
    throw new Error('View name already exists. Edit display options in GitHub. No write attempted.');
  }
  const fields = new Map(complete(project.fields, 'field').map(f => [f.id, f.databaseId]));
  const id = key => {
    const value = fields.get(key);
    if (!Number.isSafeInteger(value) || value < 1) throw new Error('Unresolved project field ID. No write attempted.');
    return value;
  };
  const body = {name, layout};
  if (filter !== undefined) body.filter = filter;
  if (visibleFieldIds) body.visible_fields = visibleFieldIds.map(id);
  if (groupByFieldId) body.group_by = [id(groupByFieldId)];
  if (verticalGroupByFieldId) body.vertical_group_by = [id(verticalGroupByFieldId)];
  if (sortBy) {
    if (new Set(sortBy.map(s => s.fieldId)).size !== sortBy.length) throw new Error('Duplicate sort field.');
    body.sort_by = sortBy.map(s => [id(s.fieldId), s.direction]);
  }
  const path = '/' + route + '/' + encodeURIComponent(scope.login) + '/projectsV2/' + number + '/views';
  try {
    const response = post(backend, path, body);
    const created = response?.value ?? response;
    if (!created?.node_id || !Number.isSafeInteger(created.number)) throw new Error('Missing REST view identity.');
    const data = backend.gql(`query($id:ID!,$number:Int!) {
      node(id:$id) { ... on ProjectV2 { view(number:$number) { ${VIEW_SELECTION} } } }
    }`, '-f', 'id='+project.id, '-F', 'number='+created.number).data;
    const view = normalizeView(data?.node?.view);
    const ids = fields => fields.map(f => f.id);
    const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);
    if (!view || view.id !== created.node_id || view.number !== created.number || view.name !== name || view.layoutName !== layout
      || (filter !== undefined && filter !== view.filter)
      || (visibleFieldIds && !equal(ids(view.visibleFields), visibleFieldIds))
      || (groupByFieldId && !equal(ids(view.groupByFields), [groupByFieldId]))
      || (verticalGroupByFieldId && !equal(ids(view.verticalGroupByFields), [verticalGroupByFieldId]))
      || (sortBy && (!view.sortComplete || !equal(view.sortByFields.map(s => [s.fieldId,s.direction]), sortBy.map(s => [s.fieldId,s.direction]))))) {
      throw new Error('Saved view differs from requested settings.');
    }
    return {verified:true, view, projectUrl:project.url};
  } catch (error) {
    throw new Error('View creation attempted once. Inspect the project before retrying. ' + error.message);
  }
}
