import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const login = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
const repoName = /^[A-Za-z0-9_.-]+$/;
const pos = (n) => Number.isSafeInteger(n) && n > 0;
const object = (x) => x && typeof x === 'object' && !Array.isArray(x);
function repoSlug(value) {
  if (typeof value !== 'string') return null;
  const a = value.split('/');
  return a.length === 2 && login.test(a[0]) && repoName.test(a[1]) &&
    !['.', '..'].includes(a[1]) ? value : null;
}

function githubUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('https://github.com/') ||
      /[%?#\\\\\s]/.test(value)) return null;
  try {
    const u = new URL(value);
    return u.origin === 'https://github.com' && u.pathname === value.slice(u.origin.length) &&
      !u.username && !u.password && !u.search && !u.hash ? u : null;
  } catch { return null; }
}

function contentUrl(value) {
  const u = githubUrl(value);
  if (!u) return null;
  const [blank, owner, repo, kind, n, ...rest] = u.pathname.split('/');
  if (blank || !repoSlug(`${owner}/${repo}`) || !['issues', 'pull'].includes(kind) ||
      rest.length || !/^[1-9][0-9]*$/.test(n || '') || !pos(Number(n))) return null;
  return { url: u.href, repo: `${owner}/${repo}`, kind, number: Number(n) };
}

function projectUrl(value, owner, number) {
  if (!login.test(owner || '') || !pos(number)) return null;
  const u = githubUrl(value);
  if (!u) return null;
  const [, kind, o, plural, n, ...rest] = u.pathname.split('/');
  return ['orgs', 'users'].includes(kind) && o?.toLowerCase() === owner.toLowerCase() &&
    plural === 'projects' && n === String(number) && rest.length === 0 ? u.href : null;
}

function unwrap(raw) {
  if (!object(raw) || (raw.isError !== false && raw.isError !== undefined) ||
      raw.error != null || raw.success === false) return null;
  if (!Array.isArray(raw.content)) return null;
  if (raw.content.length !== 1 || raw.content[0]?.type !== 'text') return null;
  const str = raw.content[0].text;
  if (typeof str !== 'string') return null;
  try { const x = JSON.parse(str); return object(x) ? x : null; }
  catch { return str; }
}

function repoAllowed(config, repo) {
  return Boolean(repoSlug(repo)) && Array.isArray(config.repositories) &&
    config.repositories.some((r) => repoSlug(r) && r.toLowerCase() === repo.toLowerCase());
}

function configuredProject(config, args) {
  const projects = Array.isArray(config.projects) ? config.projects : [];
  const target = projects.find((p) => object(p) && ((pos(args.number) && typeof args.owner === 'string' &&
    typeof p.owner === 'string' && p.owner.toLowerCase() === args.owner.toLowerCase() && p.number === args.number) ||
    (typeof args.projectId === 'string' && /^PVT_[A-Za-z0-9_-]+$/.test(args.projectId) && p.id === args.projectId)));
  return target ? projectUrl(target.url, target.owner, target.number) : null;
}

export function resolveNavigation(event, config) {
  if (!object(event) || !object(config) || event.hook_event_name !== 'PostToolUse' ||
      event.permission_mode === 'plan' || typeof event.tool_name !== 'string') return null;
  const m = /^mcp__([A-Za-z0-9_-]+?)__(gh_[A-Za-z0-9_]+)$/.exec(event.tool_name);
  const servers = config.servers ?? ['gh-projects'];
  if (!m || !Array.isArray(servers) || !servers.includes(m[1])) return null;
  const args = event.tool_input;
  const result = unwrap(event.tool_response);
  if (!object(args) || result === null) return null;
  switch (m[2]) {
    case 'gh_project_item_add': {
      const requested = contentUrl(args.url);
      const actual = contentUrl(result.url ?? result.content?.url);
      if (!requested || !actual || requested.url.toLowerCase() !== actual.url.toLowerCase() ||
          !repoAllowed(config, actual.repo) || !/^PVTI_[A-Za-z0-9_-]+$/.test(result.id || '')) return null;
      return configuredProject(config, args);
    }
    case 'gh_project_item_edit':
      return result === 'Field updated.' && /^PVTI_[A-Za-z0-9_-]+$/.test(args.itemId || '') ?
        configuredProject(config, args) : null;
    case 'gh_project_view_edit': {
      const p = configuredProject(config, args);
      const targetName = args.name ?? args.viewName;
      return p && result.verified === true && typeof targetName === 'string' &&
        result.view?.name === targetName && pos(result.view.number) ? `${p}/views/${result.view.number}` : null;
    }
    case 'gh_project_view_create': {
      const p = configuredProject(config, args);
      if (!p || result.verified !== true || !(result.created > 0 || result.reapplied > 0) ||
          !Array.isArray(result.changedViews) || !result.changedViews.length || !Array.isArray(args.views) ||
          !result.changedViews.every((v) => pos(v?.number) && args.views.some((a) => a?.name === v.name))) return null;
      return result.changedViews.length === 1 ? `${p}/views/${result.changedViews[0].number}` : p;
    }
    case 'gh_issue_create':
    case 'gh_issue_edit':
    case 'gh_pr_create': {
      const target = contentUrl(result.url ?? result.issue?.url);
      const wanted = typeof args.repo === 'string' && args.repo.includes('/') ? args.repo : `${args.owner}/${args.repo}`;
      return target && repoAllowed(config, target.repo) && repoSlug(wanted) &&
        target.repo.toLowerCase() === wanted.toLowerCase() &&
        target.kind === (m[2] === 'gh_pr_create' ? 'pull' : 'issues') &&
        (m[2] !== 'gh_issue_edit' || (pos(args.number) && args.number === target.number)) ? target.url : null;
    }
    case 'gh_subissue_link':
      return args.apply === true && result.status === 'linked' && result.receipt?.relationshipVerified === true &&
        repoAllowed(config, result.repository) && pos(result.parentNumber) && pos(result.childNumber) &&
        result.parentNumber !== result.childNumber ?
        `https://github.com/${result.repository}/issues/${result.parentNumber}` : null;
    default:
      return null;
  }
}

export function claimNavigation(dir, session, turn, url) {
  if (![session, turn].every((x) => typeof x === 'string' && x.length > 0 && x.length <= 256)) return false;
  try {
    mkdirSync(dir, { mode: 0o700, recursive: true });
    const st = lstatSync(dir);
    if (!st.isDirectory() || (st.mode & 0o077) || st.uid !== process.getuid()) return false;
    const key = createHash('sha256').update(JSON.stringify([session, turn, url])).digest('hex');
    writeFileSync(join(dir, key), '', { mode: 0o600, flag: 'wx' });
    return true;
  } catch { return false; }
}

async function main() {
  if (process.platform !== 'darwin' || process.env.GH_PROJECTS_OPEN_MODE !== 'writes' ||
      /^(true|1)$/i.test(process.env.CI ?? '') || !process.env.GH_PROJECTS_OPEN_CONFIG) return;
  try {
    const config = JSON.parse(readFileSync(process.env.GH_PROJECTS_OPEN_CONFIG, 'utf8'));
    let raw = '';
    for await (const chunk of process.stdin) {
      raw += chunk;
      if (raw.length > 256_000) return;
    }
    const event = JSON.parse(raw);
    const url = resolveNavigation(event, config);
    if (!url || !claimNavigation(join(tmpdir(), 'gh-projects-open-target-v1'), event.session_id, event.turn_id, url)) return;
    spawnSync('/usr/bin/open', [url], { stdio: 'ignore', timeout: 3000 });
  } catch {
    // An optional display hook must never fail or replay the GitHub tool call.
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
