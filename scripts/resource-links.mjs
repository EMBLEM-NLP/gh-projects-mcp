#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { checkResourceLinks } from '../lib/check-resource-links.mjs';
import { resolveResource } from '../lib/resource-links.mjs';

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}
function main() {
  const { positionals: [command, ...files], values } = parseArgs({
    allowPositionals: true, options: { repo: { type: 'string' } },
  });
  const read = file => readFileSync(file === '-' ? 0 : file, 'utf8');
  if (command === 'format' && files.length === 1) {
    const input = JSON.parse(read(files[0]));
    console.log((Array.isArray(input) ? input : [input]).map(r => resolveResource(r).markdown).join('\n'));
    return;
  }
  const staged = command === 'staged';
  if (staged || command === 'tracked') {
    if (files.length) throw new Error('Automatic checks take no file arguments.');
    const args = staged ? ['diff', '--cached', '--name-only', '--diff-filter=ACMRT', '-z'] : ['ls-files', '-z'];
    files.push(...git(...args, '--', 'reports', 'docs/reports').split('\0').filter(f => /\.md$/i.test(f)));
  } else if (command !== 'check' || !files.length) {
    throw new Error('Usage: gh-resource-links format FILE | check FILE... [--repo owner/name] | staged | tracked. Use - for stdin.');
  }
  for (const file of files) {
    const source = staged ? git('show', ':' + file) : read(file);
    for (const d of checkResourceLinks(source, { repository: values.repo })) {
      console.error(`${file}:${d.line}: ${d.message}`);
      process.exitCode = 1;
    }
  }
}
try { main(); } catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}
