import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkResourceLinks } from '../lib/check-resource-links.mjs';
import { resolveResource } from '../lib/resource-links.mjs';

const check = text => checkResourceLinks(text, { repository: 'Team/App' });
const base = 'https://github.com/Team/App';

test('finds unlinked references on their original report lines, ignoring code', () => {
  const report = [
    '## Project #1', '- Fix **PR** 2', '- Check Other/Repo#3', '- View 4', '- https://github.com',
    '', '~~~', '#5', '~~~', '', '    #6', '', 'Ignore `#7`', 'Review #8',
  ].join('\n');
  assert.deepEqual(check(report).map(d => d.line), [1, 2, 3, 4, 5, 14]);
});

test('accepts canonical resolver output and CommonMark reference definitions', () => {
  const resources = ['issue', 'pr', 'project', 'view', 'run', 'repo', 'branch', 'commit', 'file'];
  for (const kind of resources) {
    const { markdown } = resolveResource({ kind, owner: 'Team', repo: 'other_repo', ownerType: 'org',
      number: 7, projectNumber: 2, ref: 'abcdef0', path: 'a.md', title: 'Check [links] and #8' });
    assert.deepEqual(check(markdown), [], markdown);
  }
  assert.deepEqual(check('Fix [**#7**][target].\n\n[target]: ' + base + '/issues/7'), []);
});

test('cross-checks identity, route, number and repository context', () => {
  for (const [label, target] of [
    ['#7', 'Team/App/issues/8'], ['PR #7', 'Team/App/issues/7'], ['Issue #7', 'Team/App/pull/7'],
    ['Other/App#7', 'Team/App/issues/7'], ['#7', 'Other/App/issues/7'],
    ['Team/App', 'Other/App'], ['Project #2', 'orgs/Team/projects/3'],
    ['Team Project #1 View #3', 'orgs/Team/projects/1/views/2'],
    ['Team Project #1', 'orgs/Other/projects/1'],
  ]) assert.equal(check('[' + label + '](https://github.com/' + target + ')').length, 1, label);
  assert.equal(check('PR [#7](' + base + '/issues/7)').length, 1);
  assert.deepEqual(check('[Other/App#7](https://github.com/other/app/issues/7)'), []);
});

test('rejects unsafe, deceptive and raw destinations', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,bad','http://example.org', '//example.org',
    'https://user:token@example.org', 'https://github.com.example.org/Team/App/issues/7']) {
    assert.ok(check('[#7](' + url + ')').length);
  }
  assert.ok(check('<https://github.com>').length);
  assert.ok(check('[![alt](javascript:bad)](https://example.org)').length);
  assert.ok(check('<a href="javascript:alert(1)">click</a>').length);
  assert.deepEqual(check('[Documentation](https://example.org/a_(b))'), []);
});
