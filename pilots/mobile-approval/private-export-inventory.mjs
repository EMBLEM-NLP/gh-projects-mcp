// Offline comparison of compact synthetic JSON. No transport or authority.
// Each transcript is a count preflight followed by fixed, one-row pages.
import { isDeepStrictEqual as same } from 'node:util';
import { privateExportCounts } from './private-export-counts.mjs';

const selections = {
  fields: `__typename ... on ProjectV2FieldCommon { id name dataType isIssueField }
    ... on ProjectV2SingleSelectField { options { id name } }
    ... on ProjectV2MultiSelectField { multiSelectOptions { id name } }`,
  views: 'id number name layout filter',
  statusUpdates: 'id status body startDate targetDate createdAt updatedAt',
  items: `id type isArchived content { __typename
    ... on DraftIssue { id title }
    ... on Issue { id number title issueState: state url repository { id nameWithOwner }
      parent { id number url repository { id nameWithOwner } }
      subIssuesSummary { total completed percentCompleted } }
    ... on PullRequest { id number title prState: state url repository { id nameWithOwner } }
  } status: fieldValueByName(name:"Status") {
    ... on ProjectV2ItemFieldSingleSelectValue { optionId name } }`
};
const keys = Object.keys(selections);
const check = ok => { if (!ok) throw Error('unavailable'); };
const exact = (o, names) => check(o && typeof o === 'object' && !Array.isArray(o) &&
  same(Object.keys(o).sort(), names.split(' ').sort()));
const text = x => typeof x === 'string' && x.trim().length > 0;
const id = x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(x);
const count = n => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647;
const positive = n => count(n) && n > 0;
const date = x => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) &&
  new Date(x).toISOString().slice(0,10) === x;
const stamp = x => typeof x === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(x) &&
  new Date(x).toISOString() === x.slice(0,-1)+'.000Z';
const unique = (set, value) => { check(!set.has(value)); set.add(value); };
const nullable = x => x === null || typeof x === 'string';

export function inventoryPlan(target) {
  const { owner, number, projectId } = target;
  const preflight = privateExportCounts({ owner, number, projectId });
  const pages = {};
  for (const key of keys) {
    const states = key === 'items' ? ', archivedStates:[ARCHIVED,NOT_ARCHIVED]' : '';
    pages[key] = `query Inventory($owner:String!, $number:Int!, $cursor:String) {
      organization(login:$owner) { id login projectV2(number:$number) {
        id number url title updatedAt closed public
        active: items(first:1, archivedStates:[NOT_ARCHIVED]) { totalCount }
        archived: items(first:1, archivedStates:[ARCHIVED]) { totalCount }
        ${key}(first:1, after:$cursor${states}) {
          totalCount pageInfo { hasNextPage endCursor } nodes { ${selections[key]} }
        }
      } }
    }`;
  }
  return { preflight, pages };
}

function field(row) {
  const kind = row.dataType;
  const extra = kind === 'SINGLE_SELECT' ? 'options' : kind === 'MULTI_SELECT' ? 'multiSelectOptions' : '';
  exact(row, 'id name dataType isIssueField __typename' + (extra ? ' '+extra : ''));
  const type = extra ? (kind === 'SINGLE_SELECT' ? 'SingleSelect' : 'MultiSelect') : kind === 'ITERATION' ? 'Iteration' : '';
  check(row.__typename === 'ProjectV2'+type+'Field' && text(row.name) && typeof row.isIssueField === 'boolean');
  check('ASSIGNEES CLOSED CREATED DATE ISSUE_TYPE ITERATION LABELS LINKED_PULL_REQUESTS MILESTONE MULTI_SELECT NUMBER PARENT_ISSUE REPOSITORY REVIEWERS SINGLE_SELECT SUB_ISSUES_PROGRESS TEXT TITLE TRACKED_BY TRACKS UPDATED'.split(' ').includes(kind));
  if (extra) {
    const ids = new Set();
    check(Array.isArray(row[extra]));
    for (const option of row[extra]) {
      exact(option,'id name');
      check(id(option.id) && text(option.name));
      unique(ids,option.id);
    }
  }
}

function metadata(key, row, views) {
  if (key === 'fields') return field(row);
  if (key === 'views') {
    exact(row,'id number name layout filter');
    check(positive(row.number) && text(row.name) && nullable(row.filter) &&
      ['BOARD_LAYOUT','ROADMAP_LAYOUT','TABLE_LAYOUT'].includes(row.layout));
    unique(views,row.number);
  } else {
    exact(row,'id status body startDate targetDate createdAt updatedAt');
    check(['AT_RISK','COMPLETE','INACTIVE','OFF_TRACK','ON_TRACK'].includes(row.status) &&
      nullable(row.body) && stamp(row.createdAt) && stamp(row.updatedAt) && row.createdAt <= row.updatedAt &&
      [row.startDate,row.targetDate].every(d => d === null || date(d)));
  }
}

// Keep repository IDs in the independent identity map, outside the projection.
function normalizeItems(report, repositories, ids) {
  const names = new Set(), repos = new Map(), identities = new Map(), urls = new Map();
  check(Array.isArray(repositories) && repositories.length);
  for (const r of repositories) {
    exact(r,'id nameWithOwner');
    check(id(r.id) && !repos.has(r.id) && text(r.nameWithOwner) &&
      /^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(r.nameWithOwner) &&
      !['.','..'].includes(r.nameWithOwner.split('/')[1]));
    check(r.nameWithOwner.split('/')[0] === report.project.owner);
    unique(ids,r.id);
    unique(names,r.nameWithOwner.toLowerCase());
    repos.set(r.id,r.nameWithOwner);
  }
  function bind(c, path) {
    exact(c.repository,'id nameWithOwner');
    const { id: repo, nameWithOwner } = c.repository;
    check(id(c.id) && positive(c.number) && repos.has(repo) && repos.get(repo) === nameWithOwner &&
      c.url === `https://github.com/${nameWithOwner}/${path}/${c.number}`);
    const slot = repo+'#'+c.number;
    check(!identities.has(c.id) || identities.get(c.id) === c.url);
    check(!urls.has(slot) || urls.get(slot) === c.id);
    if (!identities.has(c.id)) unique(ids,c.id);
    identities.set(c.id,c.url);
    urls.set(slot,c.id);
    delete c.repository;
  }
  const status = report.fields.nodes.filter(f => f.name === 'Status');
  check(status.length === 1 && status[0].dataType === 'SINGLE_SELECT');
  const histogram = new Map(), seen = new Set();
  let archived = 0;
  for (const row of report.items.nodes) {
    exact(row,'id type isArchived content status');
    const c = row.content;
    check(typeof row.isArchived === 'boolean' && id(c.id) && text(c.title));
    unique(seen,c.id);
    if (row.isArchived) archived++;
    if (row.type === 'DRAFT_ISSUE') {
      exact(c,'__typename id title');
      check(c.__typename === 'DraftIssue');
      unique(ids,c.id);
    } else if (row.type === 'PULL_REQUEST') {
      exact(c,'__typename id title number url prState repository');
      check(c.__typename === 'PullRequest' && ['OPEN','CLOSED','MERGED'].includes(c.prState));
      c.state = c.prState;
      delete c.prState;
      bind(c,'pull');
    } else {
      exact(c,'__typename id title number url issueState repository parent subIssuesSummary');
      check(row.type === 'ISSUE' && c.__typename === 'Issue' && ['OPEN','CLOSED'].includes(c.issueState));
      c.state = c.issueState;
      delete c.issueState;
      bind(c,'issues');
      if (c.parent !== null) {
        exact(c.parent,'id number url repository');
        check(c.parent.id !== c.id);
        bind(c.parent,'issues');
      }
      const s = c.subIssuesSummary;
      exact(s,'completed total percentCompleted');
      check(count(s.completed) && count(s.total) && s.completed <= s.total && count(s.percentCompleted));
      const percent = s.total ? 100*s.completed/s.total : 0;
      check(s.percentCompleted === Math.floor(percent) || s.percentCompleted === Math.ceil(percent));
    }
    if (row.status !== null) {
      exact(row.status,'optionId name');
      check(status[0].options.some(o => o.id === row.status.optionId && o.name === row.status.name));
    }
    const option = row.status?.optionId ?? null;
    histogram.set(option,(histogram.get(option) ?? 0)+1);
  }
  return { archived, active:seen.size-archived, statuses:[...histogram] };
}

function snapshot(target, transcript) {
  exact(transcript,'preflight pages elapsedMs');
  check(count(transcript.elapsedMs) && transcript.elapsedMs < 30000);
  const plan = inventoryPlan(target);
  let bytes = 0;
  function decode(raw) {
    check(typeof raw === 'string' && Buffer.byteLength(raw) <= 262144);
    bytes += Buffer.byteLength(raw);
    check(bytes <= 2097152);
    const parsed = JSON.parse(raw);
    check(JSON.stringify(parsed) === raw);
    return parsed;
  }
  const budget = plan.preflight.validate(decode(transcript.preflight));
  check(budget.fitsCountBudget && Array.isArray(transcript.pages) &&
    transcript.pages.length === budget.projectionRequests-3);
  const report = { scope:{archive:'all',statusField:'Status',statusAvailable:true,unavailableContent:0} };
  const ids = new Set(), views = new Set();
  unique(ids,target.organizationId);
  unique(ids,target.projectId);
  let index = 0, totals;
  for (const key of keys) {
    const expected = budget.counts[key], nodes = [], cursors = new Set();
    let cursor = null;
    for (let i=0;i<Math.max(1,expected);i++) {
      const page = transcript.pages[index++];
      exact(page,'key variables response');
      check(page.key === key && same(page.variables,{...plan.preflight.variables,cursor}));
      const r = decode(page.response);
      exact(r,'data');
      exact(r.data,'organization');
      const org = r.data.organization;
      exact(org,'id login projectV2');
      check(org.login === target.owner && org.id === target.organizationId);
      const p = org.projectV2;
      exact(p,'id number title url updatedAt closed public active archived '+key);
      const {active,archived,public:visible,[key]:connection,...project} = p;
      check(visible === false && project.closed === false && project.id === target.projectId &&
        project.number === target.number && project.updatedAt === target.updatedAt && text(project.title) &&
        project.url === `https://github.com/orgs/${target.owner}/projects/${target.number}`);
      project.owner = org.login;
      report.project ??= project;
      check(same(report.project,project));
      exact(active,'totalCount');
      exact(archived,'totalCount');
      const pair = [active.totalCount,archived.totalCount];
      totals ??= pair;
      check(pair.every(count) && same(pair,totals) && pair[0]+pair[1] === budget.counts.items);
      exact(connection,'totalCount nodes pageInfo');
      const info = connection.pageInfo;
      exact(info,'hasNextPage endCursor');
      check(connection.totalCount === expected && Array.isArray(connection.nodes) &&
        connection.nodes.length === Number(expected > 0) && info.hasNextPage === (i+1 < expected));
      if (!expected) { check(info.endCursor === null); continue; }
      cursor = info.endCursor;
      check(text(cursor) && cursor.length <= 2048);
      unique(cursors,cursor);
      const row = connection.nodes[0];
      check(id(row.id));
      unique(ids,row.id);
      if (key !== 'items') metadata(key,row,views);
      nodes.push(row);
    }
    report[key] = {totalCount:expected,complete:true,nodes};
  }
  const summary = normalizeItems(report,target.repositories,ids);
  check(summary.active === totals[0] && summary.archived === totals[1]);
  return {report,summary,budget};
}

// Fixture timings and provenance are supplied, never authenticated here.
export function compareInventory(target, first, second, projection) {
  try {
    exact(target,'owner organizationId number projectId updatedAt repositories');
    const started = performance.now();
    check(id(target.organizationId) && stamp(target.updatedAt) && first !== second &&
      first.pages !== second.pages && typeof projection === 'string' && Buffer.byteLength(projection) <= 524288);
    const a = snapshot(target,first), b = snapshot(target,second);
    const parsed = JSON.parse(projection);
    check(same(a,b) && JSON.stringify(parsed) === projection && same(a.report,parsed));
    check(first.elapsedMs + second.elapsedMs + performance.now() - started < 30000);
    return {kind:'SYNTHETIC_MATCH',...a.summary,...a.budget};
  } catch {
    return {kind:'UNAVAILABLE'};
  }
}
