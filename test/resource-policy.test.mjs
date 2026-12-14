import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function policy(path) {
  const source = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const section = source.split(/^## Mandatory resource hyperlinks$/m);
  assert.equal(section.length, 2, path + ' must contain exactly one hyperlink policy');
  return section[1].split(/^## /m)[0].trim();
}

test('repository, shared client skill and delegated agent carry the same hyperlink rule', () => {
  const canonical = policy('AGENTS.md');
  for (const file of ['skills/gh-project-manage/SKILL.md', '.claude/agents/gh-project-manager.md']) {
    assert.equal(policy(file), canonical, file + ' has drifted from the repository policy');
  }
});

test('policy covers output surfaces, target identity, unresolved resources and validation', () => {
  const rule = policy('AGENTS.md').replace(/\s+/g, ' ');
  for (const term of [
    'reports', 'audits', 'recommendations', 'progress updates', 'handoffs', 'final answers',
    'must use descriptive Markdown links', 'repositories', 'issues', 'sub-issues', 'pull requests',
    'projects', 'project views', 'branches', 'commits', 'GitHub Actions runs', 'source files',
    'documentation', 'external specifications', 'dependencies', 'canonical URL',
    'cross-repository', 'Never guess', 'Unresolved reference', 'npm run links:check -- report.md --repo owner/name',
  ]) assert.ok(rule.includes(term), 'missing policy requirement: ' + term);
});
