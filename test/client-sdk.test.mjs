import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { connectProjects, describeTool, toolCatalog, projectsClient, assertClientContract } from '../lib/client.mjs';
import { startHttpServer } from '../lib/http-transport.mjs';
const manifest=JSON.parse(readFileSync(new URL('../contracts/tools.json',import.meta.url),'utf8'));
const fake=()=>{const calls=[];return {calls,listTools:async()=>({tools:structuredClone(manifest.tools)}),callTool:async req=>{calls.push(req);return {ok:true}},close:async()=>{}}};

test('SDK catalog covers the complete committed tool contract',()=>{
  assert.equal(toolCatalog().length,61);assert.deepEqual(toolCatalog().map(t=>t.name),manifest.tools.map(t=>t.name));
  assert.equal(describeTool('gh_project_list').access,'read');assert.equal(describeTool('gh_project_create').access,'approval-required');
  assert.equal(describeTool('gh_subissue_link').access,'conditional');assert.throws(()=>describeTool('unknown'));
  const t=describeTool('gh_project_list');t.inputSchema.type='changed';assert.equal(describeTool('gh_project_list').inputSchema.type,'object');
});
test('all non-read tools require explicit approval; no mutations are invoked',async()=>{
  const f=fake(), c=projectsClient(f);
  for(const t of toolCatalog().filter(t=>t.access==='approval-required')) {
    const args=t.confirmationRequired?{confirm:true}:{};
    await assert.rejects(c.call(t.name,args),/approval required/);
  }
  assert.equal(f.calls.length,0);
});
test('separate exact-call approval; immutable arguments and no synthetic confirm',async()=>{
  const f=fake(), c=projectsClient(f), args={owner:'org',title:'original'};
  await c.call('gh_project_create',args,{approve:proposal=>{
    assert.equal(proposal.name,'gh_project_create');assert.equal(proposal.arguments.title,'original');
    args.title='changed';assert.throws(()=>{proposal.arguments.title='injected'});return true;
  }});
  assert.deepEqual(f.calls,[{name:'gh_project_create',arguments:{owner:'org',title:'original'}}]);
  await assert.rejects(c.call('gh_pr_merge',{confirm:false},{approve:()=>true}),/confirm:true/);
  await assert.rejects(c.call('gh_project_create',{}, {approve:()=> 'yes'}),/approval required/);
});
test('native link conditional preview never requires approval, apply does; malformed apply denied',async()=>{
  const f=fake(), c=projectsClient(f), pair={parentNodeId:'P',childNodeId:'C'};
  await c.call('gh_subissue_link',pair);
  await c.call('gh_subissue_link',{...pair,apply:false});
  await assert.rejects(c.call('gh_subissue_link',{...pair,apply:'true'},{approve:()=>true}),/conditional/);
  await assert.rejects(c.call('gh_subissue_link',{...pair,apply:true}),/approval required/);
  await assert.rejects(c.call('gh_subissue_link',{apply:true},{approve:()=>true}),/bound IDs/);
  await c.call('gh_subissue_link',{...pair,apply:true},{approve:p=>p.arguments.parentNodeId==='P'&&p.arguments.childNodeId==='C'});
  assert.equal(f.calls.length,3);
});
test('refuses incomplete, duplicate, drifted and malformed contracts before calling',async()=>{
  for(const mutate of [tools=>tools.pop(),tools=>tools[0]=tools[1],tools=>tools[0].inputSchema.type='string',tools=>tools[0].description='drift']){
    const f=fake(), list=f.listTools; f.listTools=async()=>{const page=await list();mutate(page.tools);return page};
    await assert.rejects(projectsClient(f).call('gh_project_list',{}),/contract/);assert.equal(f.calls.length,0);
  }
  const f=fake();f.listTools=async()=>({tools:[],nextCursor:'same'});await assert.rejects(assertClientContract(f),/cursor/);
});
test('actual stdio SDK reaches all 61 tools and invokes offline formatter',async()=>{
  const c=await connectProjects({env:{...process.env,GH_PROJECTS_BACKEND:'api',GH_PROJECTS_TOKEN:'offline-placeholder'}});
  try {assert.equal((await c.list()).length,61);const r=await c.call('gh_resource_links',{resources:[{kind:'repo',owner:'EMBLEM-NLP',repo:'gh-projects-mcp'}]});assert.equal(r.isError,undefined);assert.match(r.content[0].text,/github.com\/EMBLEM-NLP\/gh-projects-mcp/);} finally {await c.close()}
});
test('actual loopback HTTP SDK verifies the same contract without contacting GitHub',async()=>{
  const server=await startHttpServer({host:'127.0.0.1',port:0,log:()=>{},makeBackend:()=>({kind:'api'})});
  let c;try {c=await connectProjects({url:`http://127.0.0.1:${server.address().port}/mcp`,token:'test-only'});assert.equal((await c.list()).length,61);const r=await c.call('gh_resource_links',{resources:[{kind:'repo',owner:'EMBLEM-NLP',repo:'gh-projects-mcp'}]});assert.notEqual(r.isError,true);} finally {if(c)await c.close();await new Promise(resolve=>server.close(resolve));}
});
test('remote transport rejects insecure or credential-bearing endpoints before connection',async()=>{
  for(const url of ['http://example.com/mcp','https://user:secret@example.com/mcp','https://example.com/mcp?token=secret','https://example.com/mcp#x']) await assert.rejects(connectProjects({url,token:'fake'}),/URL/);
  await assert.rejects(connectProjects({url:'https://example.com/mcp',token:''}),/credential/);
});
test('CLI tools, quote, offline invocation and explicit-denied invocation',()=>{
  const cli=(args,input='')=>spawnSync(process.execPath,['scripts/projects.mjs',...args],{encoding:'utf8',input,env:{...process.env,GH_PROJECTS_BACKEND:'api',GH_PROJECTS_TOKEN:'offline-placeholder'},timeout:15000});
  const t=cli(['tools']);assert.equal(t.status,0);assert.equal(JSON.parse(t.stdout).length,61);
  const q=cli(['quote'],JSON.stringify({planId:'developer',credits:10000}));assert.equal(q.status,0);assert.equal(JSON.parse(q.stdout).firstInvoiceEstimateCents,1900);
  const r=cli(['call','gh_resource_links'],JSON.stringify({resources:[{kind:'repo',owner:'EMBLEM-NLP',repo:'gh-projects-mcp'}]}));assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/github.com/);
  const d=cli(['call','gh_project_create'],JSON.stringify({owner:'example',title:'blocked'}));assert.equal(d.status,1);assert.equal(d.stdout,'');
});

test('private export stays discoverable but never reaches a permissive backend', async () => {
  const name = 'gh_project_export';
  assert.equal(describeTool(name).access, 'locked');
  assert.equal(toolCatalog().filter(t => t.access === 'read').length, 21);
  for (const coalesceReads of [false, true]) {
    const f = fake();
    const c = projectsClient(f, {coalesceReads});
    assert.equal((await c.list()).length, 61);
    let approvals = 0;
    f.listTools = async () => assert.fail('export must stop before discovery');
    const args = {owner:'FIXTURE',number:1};
    const approve = () => { approvals++; return true; };
    await Promise.all([{}, {approve}, {approve}].map(options =>
      assert.rejects(c.call(name, args, options), /Private export is locked/)));
    assert.equal(approvals, 0);
    assert.equal(f.calls.length, 0);
  }
});
