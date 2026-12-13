const inspect = `query($p:ID!,$c:ID!){
  p:node(id:$p){__typename ... on Issue{id number repository{id nameWithOwner}}}
  c:node(id:$c){__typename ... on Issue{id number repository{id} parent{id number repository{nameWithOwner}}}}
}`;
const attach = `mutation($p:ID!,$c:ID!){
  addSubIssue(input:{issueId:$p,subIssueId:$c,replaceParent:false}){
    issue{id number}
    subIssue{id number parent{id}}
  }
}`;

export function linkSubissue(gql, { parentNodeId, childNodeId, apply = false }) {
  if (parentNodeId === childNodeId) throw new Error('An issue cannot be its own sub-issue.');
  const args = ['-f', `p=${parentNodeId}`, '-f', `c=${childNodeId}`];
  const { p, c } = gql(inspect, ...args)?.data ?? {};
  if (p?.__typename !== 'Issue' || c?.__typename !== 'Issue' ||
      p.id !== parentNodeId || c.id !== childNodeId ||
      !p.repository?.id || p.repository.id !== c.repository?.id ||
      typeof p.repository.nameWithOwner !== 'string' ||
      !Object.hasOwn(c, 'parent') || (c.parent !== null && !c.parent?.id)) {
    throw new Error('Both issues and their current relationship must be verifiable in the same repository.');
  }
  const summary = { repository: p.repository.nameWithOwner, parentNumber: p.number, childNumber: c.number };
  if (c.parent?.id === p.id) return { ...summary, status: 'already_linked' };
  if (c.parent !== null) {
    return {
      ...summary, status: 'conflict', existingParentNumber: c.parent.number,
      existingParentRepository: c.parent.repository?.nameWithOwner,
    };
  }
  if (!apply) return { ...summary, status: 'would_link' };
  const result = gql(attach, ...args)?.data?.addSubIssue;
  if (result?.issue?.id !== p.id || result?.subIssue?.id !== c.id || result.subIssue.parent?.id !== p.id) {
    throw new Error('GitHub did not confirm the new relationship. Preview the pair before retrying.');
  }
  return { ...summary, status: 'linked', addSubIssue: result };
}
