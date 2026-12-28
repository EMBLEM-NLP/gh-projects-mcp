import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (path) => JSON.parse(readFileSync(join(repoRoot, path), 'utf8'));

const pkg = json('package.json');
const claude = json('.claude-plugin/plugin.json');
const codex = json('.codex-plugin/plugin.json');
const mcp = json('.mcp.json');
const contract = json('contracts/tools.json');
const workflows = json('contracts/skill-workflows.json');
const skill = readFileSync(join(repoRoot, 'skills/gh-project-manage/SKILL.md'), 'utf8');

function skillVersion(markdown) {
  const frontmatter = markdown.match(/^---\n([\s\S]*?)\n---/);
  return frontmatter?.[1].match(/^metadata:\n {2}version:\s*([^\s]+)\s*$/m)?.[1];
}

test('package, Claude, Codex, canonical skill, and tool contract versions stay aligned', () => {
  assert.equal(claude.version, pkg.version);
  assert.equal(codex.version, pkg.version);
  assert.equal(skillVersion(skill), pkg.version);
  assert.equal(contract.serverVersion, pkg.version);
});

test('Claude and Codex packages discover the same canonical and specialist skills', () => {
  const actualDirectories = readdirSync(join(repoRoot, 'skills'), {withFileTypes:true})
    .filter(entry=>entry.isDirectory()).map(entry=>entry.name).sort();
  const declared = workflows.skills.map(entry=>entry.name).sort();
  assert.equal(declared.length,9);
  assert.deepEqual(declared,actualDirectories);
  assert.deepEqual(claude.skills, workflows.skills.map(entry=>'../'+entry.path));
  assert.equal(codex.skills, './skills/');
  assert.equal(workflows.skills[0].name,'gh-project-manage');
  assert.match(skill, /canonical, client-neutral skill/);
  for (const entry of workflows.skills) {
    const markdown = readFileSync(join(repoRoot, entry.path),'utf8');
    assert.ok(markdown.startsWith('---\nname: '+entry.name+'\n'));
    assert.ok(skillVersion(markdown), 'missing metadata version: '+entry.name);
  }
});

test('Codex plugin launches the same server.mjs over stdio from plugin root', () => {
  assert.equal(codex.mcpServers, './.mcp.json');
  const server = mcp.mcpServers?.['gh-projects'];
  assert.ok(server, 'expected gh-projects entry in .mcp.json');
  assert.equal(server.command, 'node');
  assert.deepEqual(server.args, ['server.mjs']);
  assert.equal(server.cwd, '.');
});

test('Codex MCP explicitly permits both backend selection and GitHub credential env vars', () => {
  const vars = new Set(mcp.mcpServers['gh-projects'].env_vars ?? []);
  for (const name of [
    'GH_PROJECTS_BACKEND',
    'GH_PROJECTS_LIST_BACKEND',
    'GH_PROJECTS_TOKEN',
    'GITHUB_TOKEN',
    'GH_PROJECTS_API_URL',
    'GH_PROJECTS_GRAPHQL_URL',
    'GH_PROJECTS_DISABLE_BROWSER_UI',
    'NODE_USE_ENV_PROXY',
  ]) {
    assert.ok(vars.has(name), `missing ${name} from Codex MCP env_vars`);
  }
});

test('Codex plugin metadata identifies the same plugin and declares interactive read/write capability', () => {
  assert.equal(codex.name, pkg.name);
  assert.equal(codex.interface.displayName, 'GitHub Projects Manager');
  const capabilities = new Set(codex.interface.capabilities ?? []);
  for (const capability of ['Interactive', 'Read', 'Write']) {
    assert.ok(capabilities.has(capability), `missing Codex capability ${capability}`);
  }
});
