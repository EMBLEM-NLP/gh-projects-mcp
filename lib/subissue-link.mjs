import { redactSecrets } from './runtime-capabilities.mjs';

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

function inspectPair(gql, args, parentNodeId, childNodeId) {
  const response = gql(inspect, ...args);
  const { p, c } = response?.data ?? {};
  if (response?.errors?.length ||
      p?.__typename !== 'Issue' || c?.__typename !== 'Issue' ||
      p.id !== parentNodeId || c.id !== childNodeId ||
      !p.repository?.id || p.repository.id !== c.repository?.id ||
      typeof p.repository.nameWithOwner !== 'string' ||
      !Number.isSafeInteger(p.number) || !Number.isSafeInteger(c.number) ||
      !Object.hasOwn(c, 'parent') || (c.parent !== null && !c.parent?.id)) {
    throw new Error('Both issues and their current relationship must be verifiable in the same repository.');
  }
  return { p, c };
}

function allowedWriteRepository(value, repository) {
  if (typeof value !== 'string' || !value.trim()) return false;
  const entries = value.split(',').map((name) => name.trim().toLowerCase());
  const valid = /^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/;
  if (!entries.every((entry) => valid.test(entry) && !entry.endsWith('/.') && !entry.endsWith('/..'))) return false;
  return entries.includes(repository.toLowerCase());
}

function mutationErrorMessage(error, secrets) {
  const errors = Array.isArray(error) ? error : [error];
  const message = errors.map((entry) => typeof entry === 'string' ? entry : entry?.message)
    .filter((entry) => typeof entry === 'string' && entry.trim())
    .join('; ') || 'GitHub returned no mutation error message.';
  // Keep useful diagnostics without echoing credentials, error metadata or unbounded responses.
  return redactSecrets(message, secrets)
    .replace(/\b(?:gh[pousr]_[a-zA-Z0-9_]+|github_pat_[a-zA-Z0-9_]+)\b/g, '***REDACTED***')
    .replace(/\bBearer\s+[^\s"',;]+/gi, 'Bearer ***REDACTED***')
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim()
    .slice(0, 512);
}

function verificationError(message, mutationError) {
  return new Error([
    message,
    ...(mutationError ? [`Mutation error: ${mutationError}`] : []),
    'Preview the pair before retrying.',
  ].join('\n'));
}

export function linkSubissue(gql, { parentNodeId, childNodeId, apply = false }, { writeRepos, secrets = [] } = {}) {
  if (typeof apply !== 'boolean') throw new Error('apply must be a boolean.');
  if (parentNodeId === childNodeId) throw new Error('An issue cannot be its own sub-issue.');
  const args = ['-f', `p=${parentNodeId}`, '-f', `c=${childNodeId}`];
  const { p, c } = inspectPair(gql, args, parentNodeId, childNodeId);
  const summary = { repository: p.repository.nameWithOwner, parentNumber: p.number, childNumber: c.number };
  if (c.parent?.id === p.id) return { ...summary, status: 'already_linked' };
  if (c.parent !== null) {
    return {
      ...summary, status: 'conflict', existingParentNumber: c.parent.number,
      existingParentRepository: c.parent.repository?.nameWithOwner,
    };
  }
  if (!apply) return { ...summary, status: 'would_link' };
  if (!allowedWriteRepository(writeRepos, summary.repository)) {
    throw new Error('Native sub-issue writes are not enabled for this exact repository. No write was sent.');
  }

  // A timeout does not say whether GitHub accepted the write. Never retry automatically.
  let result;
  let mutationError;
  try {
    const response = gql(attach, ...args);
    if (response?.errors?.length) mutationError = mutationErrorMessage(response.errors, secrets);
    else result = response?.data?.addSubIssue;
  } catch (error) {
    mutationError = mutationErrorMessage(error, secrets);
    // Read back the live relationship even when the mutation response was lost.
  }
  const mutationAcknowledged = result?.issue?.id === p.id && result?.subIssue?.id === c.id &&
    result.subIssue.parent?.id === p.id;
  let verified;
  try {
    verified = inspectPair(gql, args, parentNodeId, childNodeId);
  } catch {
    throw verificationError('Could not verify the relationship after the write attempt.', mutationError);
  }
  if (verified.p.repository.id !== p.repository.id || verified.c.parent?.id !== p.id) {
    throw verificationError('GitHub did not verify the requested relationship after the write attempt.', mutationError);
  }
  return {
    ...summary, status: 'linked',
    ...(mutationAcknowledged ? { addSubIssue: result } : {}),
    receipt: { relationshipVerified: true, mutationAcknowledged },
  };
}
