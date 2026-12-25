import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
export function skillCatalog() {
  return JSON.parse(read('contracts/skill-workflows.json'));
}
export function skillSource(name) {
  const entry = skillCatalog().skills.find(skill => skill.name === name);
  if (!entry) throw Error('Unknown skill');
  if (entry.path !== 'skills/' + entry.name + '/SKILL.md' || !/^gh-project-[a-z-]+$/.test(entry.name)) throw Error('Invalid skill catalog entry');
  return read(entry.path);
}
export function hookCatalog() {
  const catalog = JSON.parse(read('contracts/events-hooks.proposal.json'));
  if (catalog.subscriptionsEnabled !== false || catalog.mutationAuthority !== 'none') throw Error('Unsafe hook catalog');
  return catalog;
}
