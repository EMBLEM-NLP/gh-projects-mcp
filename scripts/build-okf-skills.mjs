#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { buildOkfSkillBundle } from '../lib/okf-skill-bundle.mjs';

try {
  const [revision, target, ...rest] = process.argv.slice(2);
  if (!revision || !target || rest.length || !/^[a-f0-9]{40}$/.test(revision)) throw Error('Usage: node scripts/build-okf-skills.mjs FULL_COMMIT_SHA NEW_OUTPUT_DIRECTORY');
  // Read only tracked content at the exact pinned revision, not mutable worktree files.
  const files = buildOkfSkillBundle(path => execFileSync('git',['show',revision+':'+path],{encoding:'utf8',maxBuffer:4*1024*1024}),revision);
  const out = resolve(target);
  mkdirSync(out); // Never overwrite an existing directory.
  for (const [path, content] of Object.entries(files)) {
    const dest = join(out,path);
    mkdirSync(dirname(dest),{recursive:true});
    writeFileSync(dest,content,{flag:'wx'});
  }
  const manifest = JSON.parse(files['manifest.json']);
  process.stdout.write(JSON.stringify({sourceRevision:revision,concepts:manifest.conceptCount,files:Object.keys(files).length,consumerAcceptance:'not-run'},null,2)+'\n');
} catch {
  process.stderr.write('Bundle generation failed. Require a verified full Git SHA, readable tracked sources and new output directory.\n');
  process.exitCode=1;
}
