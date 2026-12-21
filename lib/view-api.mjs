import { queryProject, readProjectConnection } from './project-reads.mjs';
import { gqlStr } from './helpers.mjs';

export const VIEW_LAYOUT_TO_GRAPHQL = {
  table: 'TABLE_LAYOUT',
  board: 'BOARD_LAYOUT',
  roadmap: 'ROADMAP_LAYOUT',
};

export const VIEW_LAYOUT_FROM_GRAPHQL = Object.fromEntries(
  Object.entries(VIEW_LAYOUT_TO_GRAPHQL).map(([key, value]) => [value, key]),
);

const FIELD_NODE_SELECTION = `
  __typename
  ... on ProjectV2FieldCommon { id name dataType }
`;

export const VIEW_SELECTION = `
  id name number layout filter createdAt updatedAt
  configuration {
    visibleFields(first: 100) { totalCount pageInfo { hasNextPage } nodes { ${FIELD_NODE_SELECTION} } }
  }
  sortByFields(first: 100) {
    totalCount pageInfo { hasNextPage }
    nodes { direction field { ${FIELD_NODE_SELECTION} } }
  }
  groupByFields(first: 10) { totalCount pageInfo { hasNextPage } nodes { ${FIELD_NODE_SELECTION} } }
  verticalGroupByFields(first: 10) { totalCount pageInfo { hasNextPage } nodes { ${FIELD_NODE_SELECTION} } }
`;

function configurationLiteral(visibleFieldIds) {
  if (visibleFieldIds === undefined) return null;
  const ids = visibleFieldIds.map((id) => `"${gqlStr(id)}"`).join(', ');
  return `{visibleFieldIds: [${ids}]}`;
}

function normalizeFieldNodes(connection) {
  return (connection?.nodes ?? []).filter((node) => node?.id).map((node) => ({
    id: node.id,
    name: node.name,
    dataType: node.dataType,
    type: node.__typename,
  }));
}

function fieldsComplete(connection) {
  return connection?.pageInfo?.hasNextPage === false && Array.isArray(connection.nodes)
    && connection.nodes.length === connection.totalCount && connection.nodes.every(node => node?.id);
}

export function normalizeView(view) {
  if (!view) return null;
  return {
    id: view.id,
    name: view.name,
    number: view.number,
    layout: view.layout,
    layoutName: VIEW_LAYOUT_FROM_GRAPHQL[view.layout] ?? view.layout,
    filter: view.filter ?? '',
    createdAt: view.createdAt,
    updatedAt: view.updatedAt,
    visibleFields: normalizeFieldNodes(view.configuration?.visibleFields),
    visibleFieldsComplete: fieldsComplete(view.configuration?.visibleFields),
    sortByFields: view.sortByFields?.nodes?.map(rule => ({
      fieldId: rule?.field?.id, name: rule?.field?.name, direction: rule?.direction?.toLowerCase(),
    })) ?? null,
    sortComplete: view.sortByFields?.pageInfo?.hasNextPage === false
      && view.sortByFields.nodes?.length === view.sortByFields.totalCount
      && view.sortByFields.nodes?.every(rule => rule?.field?.id && rule.direction),
    showHierarchy: null,
    groupByFields: normalizeFieldNodes(view.groupByFields),
    groupByFieldsComplete: fieldsComplete(view.groupByFields),
    verticalGroupByFields: normalizeFieldNodes(view.verticalGroupByFields),
    verticalGroupByFieldsComplete: fieldsComplete(view.verticalGroupByFields),
  };
}

/** Build a GraphQL-backed Project view client using injected gql/ownerRoot dependencies. */
export function makeProjectViewApi({ gql, ownerRoot }) {
  function readProject(owner, number) {
    const root = ownerRoot(owner);
    const query = `query ProjectViews($login:String!, $number:Int!, $first:Int!, $after:String) {
      ${root}(login:$login) {
        projectV2(number:$number) {
          id url updatedAt
          views(first:$first, after:$after) {
            totalCount pageInfo { hasNextPage endCursor }
            nodes { ${VIEW_SELECTION} }
          }
        }
      }
    }`;
    const { id, url, updatedAt, nodes } = readProjectConnection('views', root,
      (first, after) => queryProject(gql, query, {login:owner, number, first, after}));
    return { id, url, updatedAt, views: nodes.map(normalizeView) };
  }

  // A title-only edit must not depend on expensive or unavailable view
  // configuration fields. Keep the write restricted to view ID and name.
  function renameView(owner, number, { viewName, name }) {
    if (typeof name !== 'string' || !name.trim()) throw new Error('New view name cannot be blank.');
    const root = ownerRoot(owner);
    const selection = 'id number name layout filter';
    const query = `query ProjectViewTitles($login:String!, $number:Int!, $first:Int!, $after:String) {
      ${root}(login:$login) { projectV2(number:$number) {
        id url updatedAt
        views(first:$first, after:$after) {
          totalCount pageInfo { hasNextPage endCursor }
          nodes { ${selection} }
        }
      } }
    }`;
    const project = readProjectConnection('views', root,
      (first, after) => queryProject(gql, query, { login: owner, number, first, after }));
    const exactMatches = project.nodes.filter(view => view.name === viewName);
    if (exactMatches.length !== 1) throw new Error('Expected one Project view with the exact current title.');
    const [current] = exactMatches;
    if (!Number.isSafeInteger(current.number) || current.number < 1) throw new Error('Project view number unavailable.');
    const summarize = (view, changed) => ({
      view: { ...normalizeView(view), url: `${project.url}/views/${view.number}` },
      changed, verified: true, groupByApplied: [],
      verifiedFields: ['id', 'number', 'name', 'layout', 'filter'],
      unverifiedFields: ['date bindings', 'visible fields', 'sorting', 'grouping'],
    });
    if (current.name === name) return summarize(current, false);

    const mutation = `mutation RenameProjectView($viewId:ID!, $name:String!) {
      updateProjectV2View(input: {viewId:$viewId, name:$name}) { projectV2View { id } }
    }`;
    const acknowledgement = gql(mutation, '-f', 'viewId=' + current.id, '-f', 'name=' + name);
    if (acknowledgement?.errors?.length ||
        acknowledgement?.data?.updateProjectV2View?.projectV2View?.id !== current.id) {
      throw new Error('Project view rename not acknowledged. Read the current title before retrying.');
    }
    const readback = `query ProjectViewTitle($login:String!, $number:Int!, $viewNumber:Int!) {
      ${root}(login:$login) { projectV2(number:$number) {
        id url view(number:$viewNumber) { ${selection} }
      } }
    }`;
    const reply = gql(readback, '-f', 'login=' + owner, '-F', 'number=' + number,
      '-F', 'viewNumber=' + current.number);
    const verifiedProject = reply?.data?.[root]?.projectV2;
    const verified = verifiedProject?.view;
    if (reply?.errors?.length || verifiedProject?.id !== project.id || verifiedProject.url !== project.url ||
        verified?.id !== current.id || verified.number !== current.number || verified.name !== name ||
        verified.layout !== current.layout || verified.filter !== current.filter) {
      throw new Error('Project view rename readback failed. No automatic retry or rollback was attempted.');
    }
    return summarize(verified, true);
  }

  function findView(owner, number, { viewId, viewName } = {}) {
    const project = readProject(owner, number);
    let view = null;
    if (viewId) view = project.views.find((candidate) => candidate.id === viewId) ?? null;
    if (!view && viewName) {
      const wanted = viewName.toLowerCase();
      view = project.views.find((candidate) => candidate.name.toLowerCase() === wanted) ?? null;
    }
    if (!view) {
      const descriptor = viewId ? `id ${viewId}` : `name "${viewName}"`;
      throw new Error(`Could not find view ${descriptor} on project #${number}.`);
    }
    return { project, view };
  }

  function createView(owner, number, { name, layout = 'table', filter, visibleFieldIds } = {}) {
    const project = readProject(owner, number);
    const graphLayout = VIEW_LAYOUT_TO_GRAPHQL[layout];
    if (!graphLayout) throw new Error(`Unsupported view layout: ${layout}.`);
    if (graphLayout === 'ROADMAP_LAYOUT' && visibleFieldIds !== undefined) {
      throw new Error('visibleFieldIds is not applicable to roadmap views.');
    }
    const config = configurationLiteral(visibleFieldIds);
    const inputParts = [
      `projectId: "${gqlStr(project.id)}"`,
      `name: "${gqlStr(name)}"`,
      `layout: ${graphLayout}`,
    ];
    if (config) inputParts.push(`configuration: ${config}`);
    const mutation = `mutation { createProjectV2View(input: {${inputParts.join(', ')}}) {
      projectV2View { ${VIEW_SELECTION} }
    } }`;
    let view = normalizeView(gql(mutation).data?.createProjectV2View?.projectV2View);
    if (!view?.id) throw new Error('createProjectV2View returned no view.');

    // CreateProjectV2ViewInput currently has no filter field; apply it immediately via update.
    if (filter !== undefined) {
      view = updateView(owner, number, { viewId: view.id, filter });
    }

    const verified = findView(owner, number, { viewId: view.id }).view;
    if (verified.name !== name || verified.layout !== graphLayout || (filter !== undefined && verified.filter !== filter)) {
      throw new Error(`View verification failed after creating "${name}".`);
    }
    if (visibleFieldIds !== undefined) {
      const actual = verified.visibleFields.map((field) => field.id);
      if (JSON.stringify(actual) !== JSON.stringify(visibleFieldIds)) {
        throw new Error(`Visible-field verification failed after creating "${name}".`);
      }
    }
    return verified;
  }

  function updateView(owner, number, { viewId, viewName, name, layout, filter, visibleFieldIds } = {}) {
    const { view: current } = findView(owner, number, { viewId, viewName });
    const targetLayout = layout === undefined ? current.layout : VIEW_LAYOUT_TO_GRAPHQL[layout];
    if (targetLayout === 'ROADMAP_LAYOUT' && visibleFieldIds !== undefined) {
      throw new Error('visibleFieldIds is not applicable to roadmap views.');
    }
    const parts = [`viewId: "${gqlStr(current.id)}"`];
    if (name !== undefined) parts.push(`name: "${gqlStr(name)}"`);
    if (layout !== undefined) {
      const graphLayout = VIEW_LAYOUT_TO_GRAPHQL[layout];
      if (!graphLayout) throw new Error(`Unsupported view layout: ${layout}.`);
      parts.push(`layout: ${graphLayout}`);
    }
    if (filter !== undefined) parts.push(`filter: "${gqlStr(filter)}"`);
    const config = configurationLiteral(visibleFieldIds);
    if (config) parts.push(`configuration: ${config}`);
    if (parts.length === 1) throw new Error('Nothing to edit — pass name/layout/filter/visibleFieldIds.');

    const mutation = `mutation { updateProjectV2View(input: {${parts.join(', ')}}) {
      projectV2View { ${VIEW_SELECTION} }
    } }`;
    const returned = normalizeView(gql(mutation).data?.updateProjectV2View?.projectV2View);
    if (!returned?.id) throw new Error('updateProjectV2View returned no view.');

    const verified = findView(owner, number, { viewId: current.id }).view;
    if (name !== undefined && verified.name !== name) throw new Error('View-name verification failed after update.');
    if (layout !== undefined && verified.layout !== VIEW_LAYOUT_TO_GRAPHQL[layout]) throw new Error('View-layout verification failed after update.');
    if (filter !== undefined && verified.filter !== filter) throw new Error('View-filter verification failed after update.');
    if (visibleFieldIds !== undefined) {
      const actual = verified.visibleFields.map((field) => field.id);
      if (JSON.stringify(actual) !== JSON.stringify(visibleFieldIds)) throw new Error('Visible-field verification failed after update.');
    }
    return verified;
  }

  function deleteView(owner, number, { viewId, viewName } = {}) {
    const { view } = findView(owner, number, { viewId, viewName });
    const mutation = `mutation { deleteProjectV2View(input: {viewId: "${gqlStr(view.id)}"}) {
      projectV2View { id name }
    } }`;
    const deleted = gql(mutation).data?.deleteProjectV2View?.projectV2View;
    if (!deleted?.id) throw new Error('deleteProjectV2View returned no deleted view.');
    const remaining = readProject(owner, number).views.some((candidate) => candidate.id === view.id);
    if (remaining) throw new Error(`View "${view.name}" still exists after deleteProjectV2View.`);
    return { id: view.id, name: view.name, deleted: true };
  }

  return { readProject, findView, createView, updateView, renameView, deleteView };
}
