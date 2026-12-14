import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

test('commit hook checks staged reports, including nested paths with spaces, independently of the working tree', t => {
  const cwd = mkdtempSync(join(tmpdir(),'report-hook-'));
  t.after(() => rmSync(cwd,{recursive:true,force:true}));
  const env = {...process.env};
  for (const k of Object.keys(env)) if (k.startsWith('GIT_')) delete env[k];
  const git = (...args) => execFileSync('git',args,{cwd,env});
  git('init','-q');
  const report = 'reports/new folder/status.md';
  mkdirSync(join(cwd,'reports/new folder'),{recursive:true});
  const write = text => writeFileSync(join(cwd,report),text);
  const check = command => spawnSync(process.execPath,[resolve('scripts/resource-links.mjs'),command,'--repo','owner/repo'],{cwd,env,encoding:'utf8'});
  write('Resolve #12');
  git('add',report);
  write('[#12 — Fix sorting](https://github.com/owner/repo/issues/12)');
  assert.equal(check('staged').status,1);
  assert.match(check('staged').stderr,/status.md:1:/);
  assert.equal(check('tracked').status,0);
  git('add',report);
  write('Resolve #12');
  assert.equal(check('staged').status,0);
  assert.equal(check('tracked').status,1);
});
