#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { connectProjects, describeTool, toolCatalog, verifySurface } from '../lib/client.mjs';
import { skillCatalog, skillSource, hookCatalog } from '../lib/skill-workflow-catalog.mjs';
import { CATALOG_VERSION, PLANS, quote, recommend, revenueScenario } from '../commercial/pricing.mjs';
const usage = `gh-projects tools | describe TOOL | call TOOL [--approve-write] | verify-surface\n  call reads a JSON argument object from stdin; explicit approve-write is for this exact invocation only.\n  verify-surface reads an independent tools/list, preflight and runtime receipt from stdin; offline diagnostic only.\n  skills | skill NAME | hooks (offline catalog and disabled proposal; no network)\n  pricing | quote | recommend | revenue (last three read JSON from stdin)\n  Default: local stdio. Remote: GH_PROJECTS_MCP_URL and GH_PROJECTS_MCP_TOKEN environment variables.\n  Never put tokens on the command line. Commercial estimates do not authorize operations.`;
let client;
const output = x => process.stdout.write(JSON.stringify(x,null,2)+'\n');
const input = () => JSON.parse(readFileSync(0,'utf8'));
try {
  const [command, name, flag, ...rest] = process.argv.slice(2);
  if (rest.length) throw Error('Unexpected arguments');
  if (!command || command === '--help' || command === 'help') { if(name||flag) throw Error('Unexpected arguments'); process.stdout.write(usage+'\n'); }
  else if (command === 'tools' && !name && !flag) output(toolCatalog());
  else if (command === 'skills' && !name && !flag) output(skillCatalog());
  else if (command === 'skill' && name && !flag) process.stdout.write(skillSource(name));
  else if (command === 'hooks' && !name && !flag) output(hookCatalog());
  else if (command === 'describe' && name && !flag) output(describeTool(name));
  else if (command === 'verify-surface' && !name && !flag) { const result = verifySurface(input()); output(result); if (result.reviewRequired) process.exitCode=1; }
  else if (command === 'pricing' && !name && !flag) output({catalogVersion:CATALOG_VERSION,currency:'USD',status:'proposal',plans:PLANS});
  else if (command === 'quote' && !name && !flag) output(quote(input()));
  else if (command === 'recommend' && !name && !flag) output(recommend(input()));
  else if (command === 'revenue' && !name && !flag) output(revenueScenario(input()));
  else if (command === 'call' && name && (!flag || flag === '--approve-write')) {
    if (describeTool(name).access === 'locked') throw new Error('Private export is locked');
    const args = input();
    client = await connectProjects({url:process.env.GH_PROJECTS_MCP_URL,token:process.env.GH_PROJECTS_MCP_TOKEN});
    const result = await client.call(name,args,{approve:()=>flag==='--approve-write'});
    output(result); if (result.isError) process.exitCode=1;
  } else throw Error('Invalid command. See --help.');
} catch(error) {
  // Do not echo arbitrary transport error messages/headers that may hold secrets.
  const msg = error instanceof SyntaxError ? 'Invalid JSON input' : 'Command failed or denied; inspect the tool schema, configuration and approval requirements.';
  process.stderr.write(msg+'\n'); process.exitCode=1;
} finally { if(client) await client.close(); }
