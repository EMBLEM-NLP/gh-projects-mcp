import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { buildOkfSkillBundle } from '../lib/okf-skill-bundle.mjs';
const hash = text => createHash('sha256').update(text).digest('hex');
const read = path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const revision='a'.repeat(40);

test('deterministic 71-concept bundle has complete manifest, native source links and valid internal links', () => {
  const files = buildOkfSkillBundle(read,revision);
  assert.deepEqual(files,buildOkfSkillBundle(read,revision));
  const m = JSON.parse(files['manifest.json']);
  assert.deepEqual([m.toolCount,m.skillCount,m.agentCount,m.conceptCount],[61,9,1,71]);
  assert.equal(m.evidenceTier,'source-documentation-only');
  assert.equal(m.files.length,72);
  assert.match(files['skills/gh-project-exact-write.md'], /## Canonical instructions[\s\S]*durably claim/);
  assert.match(files['tools/gh_project_item_edit.md'], /## Tool contract/);
  assert.match(files['skills/gh-project-read-audit.md'], /\]\(gh-project-manage\.md\)/);
  assert.equal(Object.keys(files).length,73);
  for(const record of m.files) {
    assert.equal(hash(files[record.path]),record.sha256);
    if(record.path==='index.md') continue;
    const b=files[record.path];
    assert.match(b,/^---\ntype: "[^"]+"\n/);
    assert.ok(b.includes(revision));
    assert.doesNotMatch(b,/^verified:/m);
    for(const [,href] of b.matchAll(/\]\((\.\.\/[^)]+\.md)\)/g)){
      assert.ok(files[href.replace(/^\.\.\//,'')],href);
    }
  }
});
test('invalid revision and tampered catalog fail closed', () => {
  assert.throws(()=>buildOkfSkillBundle(read,'main'));
  assert.throws(()=>buildOkfSkillBundle(path=>{
    if(path!=='contracts/skill-workflows.json')return read(path);
    const c=JSON.parse(read(path)); c.skills[0].path='../../secret'; return JSON.stringify(c);
  },revision));
});
test('actual CLI bundles exact committed content, rejects existing output', t => {
  const root=mkdtempSync(join(tmpdir(),'okf-skill-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',env:{...process.env,GIT_CONFIG_NOSYSTEM:'1'}});
  git('init','-q'); git('config','user.name','Synthetic Test'); git('config','user.email','fixture@example.invalid');
  const paths=['contracts/tools.json','contracts/skill-workflows.json','.claude/agents/gh-project-manager.md',...JSON.parse(read('contracts/skill-workflows.json')).skills.map(x=>x.path)];
  for(const path of paths){mkdirSync(dirname(join(root,path)),{recursive:true});writeFileSync(join(root,path),read(path));}
  git('add','.');git('commit','-qm','Synthetic source fixture');const sha=git('rev-parse','HEAD').trim();
  writeFileSync(join(root,'contracts/tools.json'),'uncommitted invalid data');
  const out=join(root,'out');const script=resolve('scripts/build-okf-skills.mjs');
  const invoke=()=>spawnSync(process.execPath,[script,sha,out],{cwd:root,encoding:'utf8'});
  let r=invoke();assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout).concepts,71);
  assert.equal(JSON.parse(readFileSync(join(out,'manifest.json'),'utf8')).sourceRevision,sha);
  r=invoke();assert.equal(r.status,1);
});
