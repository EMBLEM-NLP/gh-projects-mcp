import test from 'node:test';
import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = realpathSync.native(fileURLToPath(new URL('../', import.meta.url)));
const catalog = JSON.parse(readFileSync(join(root, 'contracts/skill-workflows.json'), 'utf8')).skills;
const names = catalog.map(skill => skill.name).sort();
const discovery = join(root, '.agents/skills');
const manager = 'gh-project-manage';

test('Codex discovers exactly the nine canonical skill directories without copies', () => {
  assert.equal(names.length, 9);
  const plugin = JSON.parse(readFileSync(join(root, ".codex-plugin/plugin.json"), "utf8"));
  assert.equal(plugin.skills, "./skills/");
  assert.equal(new Set(names).size, 9);
  assert.equal(realpathSync.native(discovery), discovery);
  assert.deepEqual(readdirSync(discovery).sort(), names);
  assert.deepEqual(readdirSync(join(root, 'skills')).sort(), names);
  for (const { name, path } of catalog) {
    assert.match(name, /^gh-project-[a-z-]+$/);
    assert.equal(path, 'skills/' + name + '/SKILL.md');
    const link = join(discovery, name);
    assert.ok(lstatSync(link).isSymbolicLink(), name);
    assert.equal(readlinkSync(link), '../../skills/' + name);
    assert.equal(realpathSync.native(link), join(root, 'skills', name));
    const entry = join(link, 'SKILL.md');
    assert.equal(realpathSync.native(entry), join(root, path));
    assert.deepEqual(readFileSync(entry), readFileSync(join(root, path)));
    assert.equal(readFileSync(entry, 'utf8').match(/^---\r?\nname: ([^\r\n]+)/)?.[1], name);
  }
});

test('manager, specialists and checkout-level references resolve through the linked folders', () => {
  for (const name of names) {
    const linked = join(discovery, name);
    const canonical = realpathSync.native(linked);
    const source = readFileSync(join(linked, 'SKILL.md'), 'utf8');
    const refs = [...source.matchAll(/\]\((\.{1,2}\/[^)#]+)(?:#[^)]*)?\)/g)].map(m => m[1]);
    const required = name === manager
      ? [...names.filter(n => n !== manager).map(n => '../' + n + '/SKILL.md'),
        '../../contracts/skill-workflows.json', '../../docs/surface-parity.md']
      : ['../' + manager + '/SKILL.md'];
    for (const ref of required) assert.ok(refs.includes(ref), name + ' missing ' + ref);
    for (const ref of refs) {
      const target = resolve(canonical, ref);
      assert.ok(target.startsWith(root + sep), ref);
      assert.equal(realpathSync.native(target), target);
      // Let the filesystem follow the directory link before interpreting "..".
      const raw = linked + '/' + ref;
      assert.equal(realpathSync.native(raw), target);
      assert.deepEqual(readFileSync(raw), readFileSync(target));
    }
  }
});
