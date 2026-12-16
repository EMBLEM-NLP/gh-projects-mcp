// Resolve ownership from the live project graph. Neither node-ID prefixes nor
// a repository owner's login prove the target of an item field mutation.
export const SCOPE_QUERY = `query ItemScope($project: ID!, $item: ID!, $field: ID!) {
  board: node(id:$project) { ... on ProjectV2 { id number owner { ... on Organization { login } ... on User { login } } } }
  row: node(id:$item) { ... on ProjectV2Item { id project { id } } }
  column: node(id:$field) { ... on ProjectV2FieldCommon { id project { id } isIssueField } }
}`;

export function verifyItemScope(gql, {projectId,itemId,fieldId,owner,number}, allowedOwners) {
  if ((owner === undefined) !== (number === undefined)) throw new Error('Pass owner and number together.');
  const r = gql(SCOPE_QUERY,'-f','project='+projectId,'-f','item='+itemId,'-f','field='+fieldId);
  const {board,row,column} = r?.data ?? {};
  const login = board?.owner?.login;
  if (r?.errors?.length || !login || !board.number || board.id !== projectId ||
      row?.id !== itemId || row?.project?.id !== projectId ||
      column?.id !== fieldId || column?.project?.id !== projectId) {
    throw new Error('Cannot verify project, item and field membership. Refresh IDs and check project read permission.');
  }
  if ((owner !== undefined && (login.toLowerCase() !== owner.toLowerCase() || board.number !== number)) ||
      (allowedOwners && !allowedOwners.some(o => o.toLowerCase() === login.toLowerCase()))) {
    throw new Error('Resolved project is outside the requested or allowed scope.');
  }
  return {owner:login,number:board.number,projectId,itemId,fieldId,isIssueField:column.isIssueField};
}

const issueFieldId = 'issueField { ... on Node { id } }';
export const ISSUE_FIELD_SOURCE_SELECTION = `
  ... on ProjectV2Field { ${issueFieldId} }
  ... on ProjectV2SingleSelectField { ${issueFieldId} }
  ... on ProjectV2MultiSelectField { ${issueFieldId} }`;

const fieldSelection = `__typename ... on ProjectV2FieldCommon {id name dataType isIssueField}
  ${ISSUE_FIELD_SOURCE_SELECTION}
  ... on ProjectV2SingleSelectField {options {id name color description}}
  ... on ProjectV2MultiSelectField {multiSelectOptions {id name color description}}`;

export function catalogQuery(fields) {
  const select = fields ? 'projectV2(number:$number){fields' : 'projectsV2';
  const nodes = fields ? fieldSelection : 'id number title shortDescription readme closed public url createdAt updatedAt';
  const conn = select + '(first:100,after:$after){pageInfo{hasNextPage endCursor} nodes{' + nodes + '}}' + (fields ? '}' : '');
  return `query Catalog($login:String!,$after:String${fields?', $number:Int!':''}) {
    repositoryOwner(login:$login) { ... on Organization { ${conn} } ... on User { ${conn} } }
  }`;
}

export function catalog(gql, owner, number) {
  const fields = number !== undefined;
  const rows = [], seen = new Set(), ids = new Set();
  const args = ['-f','login='+owner, ...(fields?['-F','number='+number]:[])];
  let cursor;
  do {
    const result = gql(catalogQuery(fields), ...args, ...(cursor?['-f','after='+cursor]:[]));
    const root = result?.data?.repositoryOwner;
    const conn = fields ? root?.projectV2?.fields : root?.projectsV2;
    if (result?.errors?.length || !Array.isArray(conn?.nodes) || typeof conn.pageInfo?.hasNextPage !== 'boolean') {
      throw new Error('Cannot enumerate project metadata. Check owner, permissions and API schema.');
    }
    for(const node of conn.nodes) {
      if (!node?.id || ids.has(node.id)) throw new Error('Missing or duplicate node in project metadata.');
      ids.add(node.id);
      if (!fields) rows.push(node);
      else {
        const {__typename, multiSelectOptions, ...field} = node;
        rows.push({...field, type:__typename, ...(multiSelectOptions ? {options:multiSelectOptions} : {})});
      }
    }
    if (!conn.pageInfo.hasNextPage) break;
    cursor = conn.pageInfo.endCursor;
    if(!cursor || seen.has(cursor) || !conn.nodes.length) throw new Error('Invalid metadata cursor.');
    seen.add(cursor);
  } while(cursor);
  return rows;
}

export function projectWindow(projects, state='all', limit) {
  const matching = projects.filter(p => state === 'all' || p.closed === (state === 'closed'));
  const result = matching.slice(0,limit);
  return {projects:result,totalCount:matching.length,truncated:matching.length > result.length};
}
