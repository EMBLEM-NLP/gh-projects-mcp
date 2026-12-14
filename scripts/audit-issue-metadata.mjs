import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function field(value, optional = false) {
  if (value === undefined) return { status: 'unknown', optional };
  if (value === null || value === '' || (Array.isArray(value) && !value.length)) {
    return { status: 'absent', optional };
  }
  return { status: 'present', optional, value };
}

// gh CLI flattens project fields. The API backend retains fieldValues.
function projectValue(item, name) {
  if (!item) return undefined;
  const key = name.toLowerCase();
  const values = item.fieldValues?.nodes ?? item.fieldValues ?? [];
  const matches = values.filter(v => v?.field?.name?.toLowerCase() === key);
  if (matches.length > 1 || matches[0]?.field?.isIssueField) return undefined;
  if (matches.length) return matches[0].name ?? matches[0].text;
  const keys = Object.keys(item).filter(k => k.toLowerCase() === key);
  if (keys.length !== 1) return undefined;
  const value = item[keys[0]];
  return typeof value === 'string' ? value : value?.name;
}

export function auditIssueMetadata(issue, project) {
  if (!issue?.id && !issue?.url) throw new Error('Expected gh_issue_inspect output with an id or url.');
  const items = project?.items?.nodes ?? project?.items ?? project;
  if (!Array.isArray(items)) throw new Error('Expected project snapshot or item list.');
  const matched = items.filter(item => {
    const content = item?.content;
    if (content?.id && issue.id) return content.id === issue.id;
    return !!issue.url && issue.url === content?.url;
  });
  const item = matched.length === 1 ? matched[0] : undefined;
  const read = key => issue.unavailable?.includes(key) ? undefined : issue[key];
  const state = read('state')?.toLowerCase();
  const reason = read('stateReason');
  const status = !project.statusCounts?.field || project.statusCounts.field === 'Status'
    ? projectValue(item, 'Status') : undefined;
  const discrepancies = [];
  if (matched.length > 1) discrepancies.push('ambiguous_project_match');
  if (status === 'Done') {
    if (state === 'open') discrepancies.push('done_but_open');
    if (state === 'closed' && reason !== 'completed') {
      discrepancies.push(reason ? 'done_with_other_close_reason' : 'done_completion_unverified');
    }
  } else if (status && state === 'closed' && reason === 'completed') {
    discrepancies.push('completed_outside_done');
  }
  if (state && item?.content?.state && item.content.state.toLowerCase() !== state) {
    discrepancies.push('issue_state_disagrees_with_project_snapshot');
  }
  return {
    id: issue.id, url: issue.url, scope: 'supplied_items_only', matchedItems: matched.length,
    issue: {
      state: field(state), stateReason: field(reason, state === 'open'),
      labels: field(read('labels')), type: field(read('type')),
      assignees: field(read('assignees'), true), milestone: field(read('milestone'), true),
      parent: field(read('parent'), true),
      organizationPriority: field(read('organizationPriority'), true),
    },
    project: {
      itemId: item?.id, status: field(status), priority: field(projectValue(item, 'Priority')),
      area: field(projectValue(item, 'Area')), workType: field(projectValue(item, 'Work type')),
    },
    discrepancies,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 4) throw new Error('Usage: node scripts/audit-issue-metadata.mjs issues.json project.json');
    const [input, project] = process.argv.slice(2).map(path => JSON.parse(readFileSync(path, 'utf8')));
    const issues = Array.isArray(input) ? input : [input];
    console.log(JSON.stringify(issues.map(issue => auditIssueMetadata(issue, project)), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
