import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { skillCatalog, skillSource, hookCatalog } from '../lib/skill-workflow-catalog.mjs';

const json = path => JSON.parse(readFileSync(new URL('../'+path, import.meta.url), 'utf8'));
const names = new Set(json('contracts/tools.json').tools.map(tool => tool.name));
const catalog = skillCatalog();
const hook = hookCatalog();

test('nine skills share the exact 61 tool catalog and refer to registered tools', () => {
  assert.equal(names.size, 61);
  assert.equal(catalog.skills.length, 9);
  assert.equal(new Set(catalog.skills.map(x => x.name)).size, 9);
  assert.deepEqual(new Set(catalog.skills.flatMap(x => x.tools)), names);
  for (const entry of catalog.skills) {
    const source = skillSource(entry.name);
    assert.ok(source.startsWith('---\nname: '+entry.name+'\n'));
    for (const name of source.match(/gh_[a-z_]+/g) || []) assert.ok(names.has(name), name);
    for (const name of entry.tools) assert.ok(names.has(name), name);
    if (entry.name !== 'gh-project-manage') assert.ok(source.includes('../gh-project-manage/SKILL.md'));
  }
});
test('specialist package discovery points to the same canonical skill sources', () => {
  assert.deepEqual(json('.claude-plugin/plugin.json').skills, catalog.skills.map(x => '../'+x.path));
  assert.equal(json('.codex-plugin/plugin.json').skills, './skills/');
  for (const x of catalog.skills) {
    const shim = readFileSync(new URL('../.claude/skills/'+x.name+'/SKILL.md', import.meta.url), 'utf8');
    assert.ok(shim.includes('../../../'+x.path));
  }
});
test('hook catalog is disabled, no mutations, unique read-only routes to known skills', () => {
  assert.equal(hook.subscriptionsEnabled, false);
  assert.equal(hook.mutationAuthority, 'none');
  assert.equal(hook.eventKinds.length, 8);
  assert.equal(new Set(hook.eventKinds.map(x => x.kind)).size, 8);
  assert.ok(hook.approvalSeparation.hookMustNot.includes('invoke any native mutation'));
  for (const x of hook.eventKinds) {
    assert.ok(x.skills.length>0);
    for (const name of x.skills) assert.ok(catalog.skills.some(skill => skill.name===name));
    for (const source of x.sources) assert.ok(hook.sourceVerification[source]);
  }
});
test('unknown or traversal skill is refused', () => {
  for (const name of ['../../contracts/tools.json','gh-project-unknown','']) assert.throws(()=>skillSource(name), /Unknown skill/);
});
test('actual shared CLI catalogs work off-network; invalid skill refuses', () => {
  const call = (...args) => spawnSync(process.execPath, ['scripts/projects.mjs',...args], { encoding:'utf8', env:{...process.env,GH_PROJECTS_MCP_URL:'http://127.0.0.1:1',GH_PROJECTS_MCP_TOKEN:''} });
  let r = call('skills'); assert.equal(r.status,0,r.stderr); assert.deepEqual(JSON.parse(r.stdout),catalog);
  r = call('skill','gh-project-exact-write'); assert.equal(r.status,0,r.stderr); assert.equal(r.stdout,skillSource('gh-project-exact-write'));
  r = call('hooks'); assert.equal(r.status,0,r.stderr); assert.deepEqual(JSON.parse(r.stdout),hook);
  r = call('skill','../unknown'); assert.equal(r.status,1); assert.equal(r.stdout,'');
});
