import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { claimNavigation, resolveNavigation } from '../hooks/open-github-target.mjs';

const owner = 'example-org';
const repo = owner + '/example-repo';
const board = 'https://github.com/orgs/' + owner + '/projects/7';
const pr = 'https://github.com/' + repo + '/pull/4';
const cfg = { projects: [{owner, number: 7, id: 'PVT_a', url: board}], repositories: [repo] };
function event(tool, args, result, override = {}) {
  const content = [{type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result)}];
  return {hook_event_name: 'PostToolUse', tool_name: 'mcp__gh-projects__' + tool,
    tool_input: args, tool_response: {content}, ...override};
}
const resolve = (tool, args, result) => resolveNavigation(event(tool, args, result), cfg);

test('ignore item-add and field-edit results without a receipt proving a new change', () => {
  assert.equal(resolve('gh_project_item_add', {owner, number:7,url:pr}, {id:'PVTI_x', url:pr}), null);
  assert.equal(resolve('gh_project_item_edit', {projectId:'PVT_a', itemId:'PVTI_a'}, 'Field updated.'), null);
});

test('view writes open one exact view, with a board fallback for batches', () => {
  const base = {owner, number: 7};
  assert.equal(resolve('gh_project_view_edit', {...base, viewName: 'Old', name: 'Work'}, {
    verified: true, view: {number: 2, name: 'Work'},
  }), board + '/views/2');
  assert.equal(resolve('gh_project_view_edit', {...base, viewName:'Work'}, {verified:true,view:{number:2,name:'Work'}}), null);
  const v = {number: 2, name: 'Work'};
  const w = {number: 3, name: 'Next'};
  assert.equal(resolve('gh_project_view_create', {...base, views: [{name: 'Work'}]}, {
    verified: true, created: 1, changedViews: [v],
  }), board + '/views/2');
  assert.equal(resolve('gh_project_view_create', {...base, views: [v, w]}, {
    verified: true, created: 2, changedViews: [v,w],
  }), board);
  assert.equal(resolve('gh_project_view_create', {...base, views: [v]}, {
    verified: true, created: 0, reapplied: 1, changedViews: [v],
  }), null);
});

test('fresh issues and PRs use returned paths that match the exact repo', () => {
  const args = {owner, repo:'example-repo', number: 7};
  const issue = 'https://github.com/' + repo + '/issues/7';
  assert.equal(resolve('gh_issue_create', args, {url:issue}), issue);
  assert.equal(resolve('gh_issue_edit', args, {issue:{url:issue}}), null);
  assert.equal(resolve('gh_pr_create', args, {url:pr}), pr);
  assert.equal(resolve('gh_pr_create', {...args, repo:'wrong'}, {url:pr}), null);
});

test('native link routes to the parent only with explicit apply and independent verification', () => {
  const result = {repository:repo, status:'linked', parentNumber:6, childNumber:1, receipt:{relationshipVerified:true,mutationAcknowledged:true}};
  assert.equal(resolve('gh_subissue_link', {apply:true}, result), 'https://github.com/' + repo + '/issues/6');
  assert.equal(resolve('gh_subissue_link', {}, result), null);
  assert.equal(resolve('gh_subissue_link', {apply:true}, {...result, receipt:undefined}), null);
  assert.equal(resolve('gh_subissue_link', {apply:true}, {...result, receipt:{relationshipVerified:true,mutationAcknowledged:false}}), null);
  assert.equal(resolve('gh_subissue_link', {apply:true}, {...result, status:'already_linked'}), null);
});

test('ignore failed, unrecognized, read-only, and unsafe destinations', () => {
  const args = {owner, repo:'example-repo'};
  for (const url of ['https://github.com.evil.test/x/y/pull/4', 'https://github.com/x/../'+repo+'/pull/4',
    pr+'?token=private', pr+'#section', pr+'%2f', 'javascript:alert(1)', pr+'\\bad', pr+' ']) {
    assert.equal(resolve('gh_pr_create', args, {url}), null, url);
  }
  assert.equal(resolve('gh_pr_list', args, {url:pr}), null);
  assert.equal(resolveNavigation(event('gh_pr_create', args, {url:pr}, {tool_name:'mcp__unknown__gh_pr_create'}), cfg), null);
  assert.equal(resolveNavigation(event('gh_pr_create', args, {url:pr}, {tool_response:{isError:true, content:[{type:'text',text:JSON.stringify({url:pr})}]}}), cfg), null);
  assert.equal(resolveNavigation(event('gh_pr_create', args, {url:pr}, {permission_mode:'plan'}), cfg), null);
  assert.equal(resolve('gh_pr_create', args, {body:pr}), null);
});

test('same destination is claimed at most once per turn', () => {
  const d = mkdtempSync(join(tmpdir(), 'gh-open-hook-test-'));
  try {
    assert.equal(claimNavigation(d, 'session', 'turn-a', board), true);
    assert.equal(claimNavigation(d, 'session', 'turn-a', board), false);
    assert.equal(claimNavigation(d, 'session', 'turn-b', board), true);
    assert.equal(claimNavigation(d, 'session', '', board), false);
  } finally { rmSync(d, {recursive:true}); }
});

test('desktop hook emits a Codex handoff once, with link-only fallback', {skip: process.platform !== 'darwin'}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'gh-open-handoff-test-'));
  try {
    const configPath = join(dir, 'targets.json');
    writeFileSync(configPath, JSON.stringify(cfg), {mode: 0o600});
    const env = {...process.env, TMPDIR: dir, CI: 'false', GH_PROJECTS_OPEN_MODE: 'writes', GH_PROJECTS_OPEN_CONFIG: configPath};
    const script = fileURLToPath(new URL('../hooks/open-github-target.mjs', import.meta.url));
    const run = (payload, overrides) => {
      const out = spawnSync(process.execPath, [script], {env: {...env, ...overrides}, encoding: 'utf8', input: JSON.stringify(payload)});
      assert.equal(out.status, 0, out.stderr);
      return out.stdout.trim();
    };
    const e = event('gh_project_view_create', {owner, number:7, views:[{name:'Work'}]}, {
      verified: true, created: 1, changedViews: [{name:'Work',number:2}],
    }, {session_id:'test', turn_id:'one'});
    assert.equal(run(e, {GH_PROJECTS_OPEN_MODE:''}), '');
    assert.equal(run(e, {CI:'true'}), '');
    assert.equal(run({...e, permission_mode:'plan'}), '');
    const out = JSON.parse(run(e));
    const h = out.hookSpecificOutput;
    assert.equal(h.hookEventName, 'PostToolUse');
    assert.match(h.additionalContext, /built-in @Browser/);
    assert.match(h.additionalContext, /clickable link/);
    assert.match(h.additionalContext, /do not use Safari/);
    assert.equal(h.additionalContext.split(' ').filter((x) => x.startsWith('https://')).join(''), board + '/views/2');
    assert.equal(run(e), '');
  } finally { rmSync(dir, {recursive:true}); }
});
