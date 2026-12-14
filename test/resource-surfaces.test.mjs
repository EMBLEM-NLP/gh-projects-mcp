import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startHttpServer, DEFAULT_HTTP_PATH } from '../lib/http-transport.mjs';
import { resolveResource } from '../lib/resource-links.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const repository = 'acme/demo';
const repo = { owner: 'acme', repo: 'demo' };
const resources = [
  { kind: 'repo', ...repo },
  { kind: 'project', ownerType: 'user', owner: 'acme', number: 1 },
  { kind: 'run', ...repo, number: 314 },
  { kind: 'commit', ...repo, ref: 'a'.repeat(40) },
  { kind: 'branch', ...repo, ref: 'feat/links' },
  { kind: 'file', ...repo, ref: 'main', path: 'docs/report (final).md' },
  { kind: 'external', url: 'https://example.org/docs', title: 'Reference docs' },
  { kind: 'issue', owner: 'acme', repo: 'demo', number: 42, title: 'Inspect metadata' },
  { kind: 'pr', owner: 'acme', repo: 'other', number: 42, title: 'Fix metadata' },
  { kind: 'view', ownerType: 'org', owner: 'acme', projectNumber: 1, number: 8, title: 'Delivery' },
];
const links = resources.map(resolveResource);
const markdown = links.map(link => link.markdown).join('\n');
const mismatched = markdown.replace('/demo/issues/42', '/other/issues/42');

function cli(args, input) {
  return spawnSync(process.execPath, ['scripts/resource-links.mjs', ...args], {
    cwd: root, input, encoding: 'utf8', timeout: 10000,
  });
}

test('CLI renders SDK links and rejects a switched repository in an otherwise valid report', () => {
  const result = cli(['format', '-'], JSON.stringify(resources));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trimEnd(), markdown);
  const check = ['check', '-', '--repo', repository];
  const valid = cli(check, result.stdout);
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(cli(check, mismatched).status, 1);
});

async function checkTransport(transport) {
  const client = new Client({ name: 'resource-links-test', version: '1.0.0' });
  try {
    await client.connect(transport);
    const call = args => client.callTool({ name: 'gh_resource_links', arguments: args });
    const formatted = await call({ resources });
    assert.ok(!formatted.isError, formatted.content[0].text);
    assert.deepEqual(JSON.parse(formatted.content[0].text).links, links);
    for (const [input, expected] of [[markdown, true], [mismatched, false]]) {
      const result = await call({ markdown: input, repository });
      assert.equal(Boolean(result.isError), !expected, result.content[0].text);
      const report = JSON.parse(result.content[0].text);
      assert.equal(report.valid, expected);
      assert.equal(report.diagnostics.length, expected ? 0 : 1);
    }
  } finally {
    await client.close();
  }
}

test('stdio MCP formats and checks the same resources as the SDK', async () => {
  await checkTransport(new StdioClientTransport({ command: process.execPath, args: ['server.mjs'], cwd: root }));
});

test('loopback HTTP MCP formats and checks the same resources as the SDK', async () => {
  const server = await startHttpServer({ host: '127.0.0.1', port: 0 });
  try {
    const url = new URL(`http://127.0.0.1:${server.address().port}${DEFAULT_HTTP_PATH}`);
    await checkTransport(new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { Authorization: 'Bearer local-fixture' } },
    }));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
