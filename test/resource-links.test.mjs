import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveResource } from '../lib/resource-links.mjs';

const repo = { owner: 'acme', repo: 'demo' };
const base = 'https://github.com/acme/demo';

test('repository-scoped identity distinguishes PR, issue, run and cross-repo numbers', () => {
  const issue = { ...repo, kind: 'issue', number: 12, title: 'Read fields' };
  assert.deepEqual(resolveResource(issue), {
    label: 'acme/demo#12 — Read fields', url: base + '/issues/12',
    markdown: '[acme/demo#12 — Read fields](https://github.com/acme/demo/issues/12)',
  });
  assert.equal(resolveResource({ ...repo, kind: 'repo' }).url, base);
  assert.equal(resolveResource({ ...issue, kind: 'pr' }).url, base + '/pull/12');
  assert.equal(resolveResource({ ...issue, kind: 'run' }).url, base + '/actions/runs/12');
  assert.equal(resolveResource({ ...issue, repo: 'other' }).url, 'https://github.com/acme/other/issues/12');
  assert.throws(() => resolveResource({ ...issue, repo: 'other', url: base + '/issues/12' }), /match/);
});

test('project ownership and view identity are explicit', () => {
  const project = { kind: 'project', ownerType: 'org', owner: 'acme', number: 2 };
  assert.equal(resolveResource(project).url, 'https://github.com/orgs/acme/projects/2');
  assert.equal(resolveResource({ ...project, kind: 'view', ownerType: 'user', projectNumber: 7 }).url,
    'https://github.com/users/acme/projects/7/views/2');
  assert.throws(() => resolveResource({ ...project, ownerType: undefined }), /ownerType/);
  assert.throws(() => resolveResource({ ...project, kind: 'view' }), /projectNumber/);
});

test('refs and file paths preserve hierarchy while encoding reserved characters', () => {
  const branch = { ...repo, kind: 'branch', ref: 'feat/a#b' };
  assert.equal(resolveResource(branch).url, base + '/tree/feat/a%23b');
  assert.equal(resolveResource({ ...branch, kind: 'commit', ref: 'a123bcd' }).url, base + '/commit/a123bcd');
  assert.equal(resolveResource({ ...branch, kind: 'file', path: 'é/a (1)?#.md' }).url,
    base + '/blob/feat/a%23b/%C3%A9/a%20%281%29%3F%23.md');
  for (const ref of ['../main', 'refs//a', 'a.lock', 'x[', 'a b', '@{foo}', '-bad']) {
    assert.throws(() => resolveResource({ ...branch, ref }), /ref/);
  }
  for (const path of ['../x', 'x/./y', '/x', 'a\\b']) {
    assert.throws(() => resolveResource({ ...branch, kind: 'file', path }), /path/);
  }
});

test('untrusted titles cannot close the Markdown label or inject active HTML', () => {
  const title = 'bad](javascript:alert(1)) | <img> [x]';
  const external = resolveResource({ kind: 'external', url: 'https://example.org/a(b)', title });
  assert.equal(external.markdown, '[bad\\](javascript:alert(1)) \\| \\<img\\> \\[x\\]](https://example.org/a%28b%29)');
  assert.equal(external.label, title);
  for (const url of ['javascript:alert(1)', 'http://example.org', 'https://a:b@example.org', 'https://example.org/\nx']) {
    assert.throws(() => resolveResource({ kind: 'external', url }));
  }
});

test('reject unresolved identities instead of guessing', () => {
  for (const entry of [
    {}, { kind: 'issue', number: 1 }, { ...repo, kind: 'issue', number: 0 },
    { ...repo, kind: 'pr', number: 1.2 }, { ...repo, kind: 'run', number: Number.MAX_SAFE_INTEGER + 1 },
    { ...repo, kind: 'repo', repo: '..' }, { ...repo, kind: 'repo', owner: 'foo/bar' },
    { ...repo, kind: 'file', path: 'a.md' }, { ...repo, kind: 'commit', ref: 'main' },
    { ...repo, kind: 'unknown' }, { ...repo, kind: 'repo', title: 'bad\nlabel' },
  ]) assert.throws(() => resolveResource(entry));
});
