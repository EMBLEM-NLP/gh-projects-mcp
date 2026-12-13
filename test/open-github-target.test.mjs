import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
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

test('adds navigate to the board only after exact item URL and Project identity match', () => {
  const args = {owner, number: 7, url: pr};
  assert.equal(resolve('gh_project_item_add', args, {id: 'PVTI_x', url: pr}), board);
  assert.equal(resolve('gh_project_item_add', args, {id: 'PVTI_x', url: pr + '0'}), null);
  assert.equal(resolve('gh_project_item_add', {...args, number: 8}, {id: 'PVTI_x', url: pr}), null);
  assert.equal(resolve('gh_project_item_add', args, {url: pr}), null);
});

test('view writes open one exact view, with a board fallback for batches', () => {
  const base = {owner, number: 7};
  assert.equal(resolve('gh_project_view_edit', {...base, viewName: 'Old', name: 'Work'}, {
    verified: true, view: {number: 2, name: 'Work'},
  }), board + '/views/2');
  const v = {number: 2, name: 'Work'};
  const w = {number: 3, name: 'Next'};
  assert.equal(resolve('gh_project_view_create', {...base, views: [{name: 'Work'}]}, {
    verified: true, created: 1, changedViews: [v],
  }), board + '/views/2');
  assert.equal(resolve('gh_project_view_create', {...base, views: [v, w]}, {
    verified: true, created: 2, changedViews: [v,w],
  }), board);
  assert.equal(resolve('gh_project_view_create', {...base, views: [v]}, {
    verified: true, created: 0, changedViews: [],
  }), null);
});

test('field edits use a configured project ID, never invent an item deep link', () => {
  assert.equal(resolve('gh_project_item_edit', {projectId:'PVT_a', itemId:'PVTI_a'}, 'Field updated.'), board);
  assert.equal(resolve('gh_project_item_edit', {projectId:'PVT_b', itemId:'PVTI_a'}, 'Field updated.'), null);
});

test('issue and PR writes use returned paths, with exact repo and issue edit number', () => {
  const args = {owner, repo:'example-repo', number: 7};
  const issue = 'https://github.com/' + repo + '/issues/7';
  assert.equal(resolve('gh_issue_edit', args, {issue:{url:issue}}), issue);
  assert.equal(resolve('gh_issue_edit', {...args, number:8}, {issue:{url:issue}}), null);
  assert.equal(resolve('gh_pr_create', args, {url:pr}), pr);
  assert.equal(resolve('gh_pr_create', {...args, repo:'wrong'}, {url:pr}), null);
});

test('native link routes to the parent only with explicit apply and independent verification', () => {
  const result = {repository:repo, status:'linked', parentNumber:6, childNumber:1, receipt:{relationshipVerified:true}};
  assert.equal(resolve('gh_subissue_link', {apply:true}, result), 'https://github.com/' + repo + '/issues/6');
  assert.equal(resolve('gh_subissue_link', {}, result), null);
  assert.equal(resolve('gh_subissue_link', {apply:true}, {...result, receipt:undefined}), null);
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
