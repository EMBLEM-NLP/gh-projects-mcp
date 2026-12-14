import { assertConfirmed } from './helpers.mjs';

export function issueCloseReason(reason = 'completed') {
  return reason === 'not_planned' ? 'not planned' : 'completed';
}

export function issueCloseReasonApi(reason = 'completed') {
  return reason === 'not_planned' ? 'not_planned' : 'completed';
}

export function readIssueForLifecycle(ghImpl, owner, repo, number) {
  const raw = ghImpl('api', `repos/${owner}/${repo}/issues/${number}`).stdout;
  const issue = JSON.parse(raw);
  if (issue.pull_request) {
    throw new Error(`Repository item #${number} is a pull request. Use gh_pr_* tools for pull requests.`);
  }
  return issue;
}

export function normalizeIssueLifecycleResult(issue) {
  return {
    id: issue.node_id,
    number: issue.number,
    title: issue.title,
    body: issue.body ?? '',
    state: issue.state,
    assignees: (issue.assignees ?? []).map((user) => user.login),
    milestoneNumber: issue.milestone?.number ?? null,
    issueType: issue.type?.name ?? null,
    stateReason: issue.state_reason ?? null,
    url: issue.html_url ?? issue.url,
    labels: (issue.labels ?? []).map((label) => typeof label === 'string' ? label : label.name).filter(Boolean),
  };
}

export function buildIssueEditArgs({ owner, repo, number, title, body, labels, removeLabels }) {
  const args = ['issue', 'edit', String(number), '--repo', `${owner}/${repo}`];
  if (title !== undefined) args.push('--title', title);
  if (body !== undefined) args.push('--body', body);
  for (const label of labels ?? []) args.push('--add-label', label);
  for (const label of removeLabels ?? []) args.push('--remove-label', label);
  if (args.length === 5) throw new Error('No issue metadata edits were supplied.');
  return args;
}

export function buildIssueCloseArgs(params) {
  const reason = params.closeReason ?? params.reason;
  return ['issue', 'close', String(params.number), '--repo', `${params.owner}/${params.repo}`, '--reason', issueCloseReason(reason)];
}

export function buildIssueReopenArgs({ owner, repo, number }) {
  return ['issue', 'reopen', String(number), '--repo', `${owner}/${repo}`];
}

export function verifyIssueLifecycle(after, { title, body, labels, removeLabels, assignees, removeAssignees, milestoneNumber, issueType, state, closeReason }) {
  if (title !== undefined && after.title !== title) throw new Error('Issue edit verification failed: title mismatch.');
  if (body !== undefined && (after.body ?? '') !== body) throw new Error('Issue edit verification failed: body mismatch.');
  const names = new Set((after.labels ?? []).map((label) => typeof label === 'string' ? label : label.name));
  for (const label of labels ?? []) {
    if (!names.has(label)) throw new Error(`Issue edit verification failed: label "${label}" was not added.`);
  }
  for (const label of removeLabels ?? []) {
    if (names.has(label)) throw new Error(`Issue edit verification failed: label "${label}" was not removed.`);
  }
  const logins = new Set((after.assignees ?? []).map((user) => user.login.toLowerCase()));
  if ((assignees || removeAssignees) && !Array.isArray(after.assignees)) {
    throw new Error('Issue edit verification failed: missing assignees.');
  }
  for (const name of assignees ?? []) {
    if (!logins.has(name.toLowerCase())) throw new Error(`Issue edit verification failed: assignee "${name}" was not added.`);
  }
  for (const name of removeAssignees ?? []) {
    if (logins.has(name.toLowerCase())) throw new Error(`Issue edit verification failed: assignee "${name}" was not removed.`);
  }
  if (milestoneNumber !== undefined && (after.milestone === null ? null : after.milestone?.number) !== milestoneNumber) {
    throw new Error('Issue edit verification failed: milestone mismatch.');
  }
  if (issueType !== undefined && (after.type === null ? null : after.type?.name) !== issueType) {
    throw new Error('Issue edit verification failed: issue type mismatch.');
  }
  if (state !== undefined && after.state !== state) {
    throw new Error(`Issue lifecycle verification failed: expected state ${state}, got ${after.state}.`);
  }
  if (state === 'closed' && after.state_reason !== issueCloseReasonApi(closeReason)) {
    throw new Error(`Issue lifecycle verification failed: expected close reason ${issueCloseReasonApi(closeReason)}, got ${after.state_reason ?? '<none>'}.`);
  }
  return normalizeIssueLifecycleResult(after);
}

export function executeIssueMetadataEdit(ghImpl, params) {
  const before = readIssueForLifecycle(ghImpl, params.owner, params.repo, params.number);
  const { owner, repo, number, milestoneNumber, issueType, assignees = [], removeAssignees = [] } = params;
  const additions = new Set(assignees.map((name) => name.toLowerCase()));
  if (removeAssignees.some((name) => additions.has(name.toLowerCase()))) {
    throw new Error('Cannot add and remove the same assignee.');
  }
  const path = `repos/${owner}/${repo}/issues/${number}`;
  const fields = [];
  if (milestoneNumber !== undefined) fields.push('-F', `milestone=${milestoneNumber}`);
  if (issueType !== undefined) fields.push(issueType === null ? '-F' : '-f', `type=${issueType}`);
  const legacy = params.title !== undefined || params.body !== undefined || params.labels?.length || params.removeLabels?.length;
  if (!legacy && !fields.length && !assignees.length && !removeAssignees.length) throw new Error('No issue metadata edits were supplied.');
  if (legacy) ghImpl(...buildIssueEditArgs(params));
  if (fields.length) ghImpl('api', path, '--method', 'PATCH', ...fields);
  // Dedicated endpoints preserve concurrent changes to unrelated assignments.
  for (const [method, names] of [['POST', assignees], ['DELETE', removeAssignees]]) {
    if (!names.length) continue;
    ghImpl('api', `${path}/assignees`, '--method', method, ...names.flatMap((name) => ['-f', `assignees[]=${name}`]));
    // GitHub may silently ignore additions. Verify before unassigning anyone.
    if (method === 'POST' && removeAssignees.length) verifyIssueLifecycle(readIssueForLifecycle(ghImpl, owner, repo, number), { assignees });
  }
  const after = readIssueForLifecycle(ghImpl, params.owner, params.repo, params.number);
  verifyIssueLifecycle(after, params);
  if (before.number !== after.number) throw new Error('Issue edit verification failed: issue identity changed.');
  return normalizeIssueLifecycleResult(after);
}

export function executeIssueStateChange(ghImpl, params) {
  const before = readIssueForLifecycle(ghImpl, params.owner, params.repo, params.number);
  if (params.state === 'closed') {
    assertConfirmed(params.confirm, 'close issue');
    ghImpl(...buildIssueCloseArgs(params));
  } else if (params.state === 'open' && before.state !== 'open') {
    ghImpl(...buildIssueReopenArgs(params));
  } else if (!['open', 'closed'].includes(params.state)) {
    throw new Error('Issue state must be open or closed.');
  }
  const after = readIssueForLifecycle(ghImpl, params.owner, params.repo, params.number);
  return verifyIssueLifecycle(after, params);
}
