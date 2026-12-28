import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ReadOnlyMcpServer } from '../lib/shipped-read-policy.mjs';
import { createMcpServer } from '../lib/server-factory.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root,path),'utf8');
const contract = JSON.parse(read('contracts/tools.json'));
const names = contract.tools.map(t => t.name);
const matrix = JSON.parse(read('docs/acceptance/qualification-matrix-38869f5.json'));
const allowed = matrix.tools.filter(t=>t.category==='protected-read').map(t=>t.name);
const decode = r => JSON.parse(r.content[0].text);

test('both registration APIs discard every excluded handler regardless of hints or caller flags', async t => {
  assert.equal(allowed.length,21);
  for (const method of ['tool','registerTool']) {
    const server = new ReadOnlyMcpServer({name:'synthetic',version:'1'});
    t.after(()=>server.close());
    const calls = [];
    for (const name of names) {
      const handler = () => { calls.push(name); return {content:[]}; };
      if (method === 'tool') server.tool(name,'fixture',{},handler);
      else server.registerTool(name,{inputSchema:{},annotations:{readOnlyHint:true}},handler);
    }
    server.sealCatalog();
    assert.deepEqual(server.dispatchPolicy,{mode:'read-only',allowed:21,denied:40,writes:false});
    const denied = names.filter(n=>!allowed.includes(n));
    assert.equal(denied.length,40);
    assert.deepEqual(server.deniedOperations,denied.slice().sort());
    const locked=server._registeredTools.gh_project_export;
    assert.throws(()=>locked.update({callback:()=>calls.push('changed')}),TypeError);
    assert.throws(()=>locked.update({name:'gh_unknown'}),TypeError);
    for (const name of denied) {
      const r = await server._registeredTools[name].handler(
        {confirm:true,apply:true,approved:true},{authInfo:{clientId:'fixture'}});
      assert.equal(r.isError,true,name);
      assert.equal(decode(r).code,'OPERATION_DENIED');
    }
    assert.deepEqual(calls,[]);
    for (const name of allowed) await server._registeredTools[name].handler({});
    assert.deepEqual(calls,allowed);
    assert.throws(()=>server.tool('gh_future',()=>{}),/closed/);
    assert.throws(()=>server.registerTool('gh_future',{},()=>{}),/closed/);
  }
});

test('unknown or incomplete registration locks even a normally allowed name',async t=>{
  const server = new ReadOnlyMcpServer({name:'fixture',version:'1'});
  t.after(()=>server.close());
  let calls=0;
  for (const name of names) server.tool(name==='gh_project_export'?'gh_future':name,{},()=>calls++);
  server.sealCatalog();
  for (const name of ['gh_future','gh_project_list']) {
    assert.equal(decode(await server._registeredTools[name].handler({})).code,'POLICY_UNAVAILABLE');
  }
  assert.equal(calls,0);
});

test('real SDK rejects unknown read variants before stripped arguments can reach the backend',async t=>{
  const calls=[];
  const server=createMcpServer({listProjects:owner=>{calls.push(owner);return {projects:[]};}});
  const client=new Client({name:'fixture',version:'1'});
  const [a,b]=InMemoryTransport.createLinkedPair();
  t.after(async()=>{await client.close();await server.close();});
  await server.connect(b);
  await client.connect(a);
  for (const arg of ['apply','confirm','approval','futureMode']) {
    const r=await client.callTool({name:'gh_project_list',arguments:{owner:'fixture',[arg]:true}});
    assert.equal(r.isError,true);
  }
  assert.deepEqual(calls,[]);
  const result=await client.callTool({name:'gh_project_list',arguments:{owner:'fixture'}});
  assert.deepEqual(decode(result),{projects:[]});
  assert.deepEqual(calls,['fixture']);
  assert.equal(decode(await client.callTool({name:'gh_preflight',arguments:{}})).projectsWrite,'unavailable');
});

// Reconstruct the source COPY set without a Docker daemon. The temporary
// directory inherits only module resolution from the checkout's dependencies.
test('HTTP image source layout needs only the pinned contract and locks on absent or changed assets',async t=>{
  const docker=read('Dockerfile').replaceAll('\r\n','\n');
  for(const copy of ['COPY lib/ ./lib/','COPY server-http.mjs ./','COPY contracts/tools.json ./contracts/tools.json'])
    assert.ok(docker.split('\n').includes(copy));
  assert.match(read('.dockerignore').replaceAll('\r\n','\n'),/^contracts\/\*\n!contracts\/tools\.json$/m);
  const dir=mkdtempSync(join(root,'.fixture-image-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for (const path of ['lib','server-http.mjs','package.json','package-lock.json'])
    cpSync(join(root,path),join(dir,path),{recursive:true});
  mkdirSync(join(dir,'contracts'));
  const asset=join(dir,'contracts/tools.json');
  await import(pathToFileURL(join(dir,'lib/http-transport.mjs')));
  const factory=await import(pathToFileURL(join(dir,'lib/server-factory.mjs')));
  let calls=0;
  for (const source of [null,'{',JSON.stringify({...contract,toolCount:60}),read('contracts/tools.json')]) {
    if (source!==null) writeFileSync(asset,source);
    const server=factory.createMcpServer({transport:'http',listProjects:()=>{calls++;return {projects:[]};}});
    try {
      assert.equal(Object.keys(server._registeredTools).length,61);
      const r=await server._registeredTools.gh_project_list.handler({owner:'fixture'});
      if(source===read('contracts/tools.json')) {
        assert.deepEqual(decode(r),{projects:[]});
        assert.equal(calls,1);
      } else {
        assert.equal(r.isError,true);
        assert.equal(decode(r).code,'POLICY_UNAVAILABLE');
        assert.equal(decode(r).dispatchPolicy.allowed,0);
        assert.equal(calls,0);
      }
    } finally { await server.close(); }
  }
});

test('native Zod 4 objects reject undeclared keys across the catalog and nested specs', async t => {
  const server = createMcpServer();
  t.after(() => server.close());
  const tools = server._registeredTools;
  assert.deepEqual(Object.keys(tools).sort(), names.slice().sort());
  for (const { name, description, inputSchema } of contract.tools) {
    const tool = tools[name];
    assert.equal(tool.description, description, name);
    assert.deepEqual(Object.keys(tool.inputSchema.shape).sort(), Object.keys(inputSchema.properties).sort(), name);
    const result = tool.inputSchema.safeParse({ unexpectedFixtureKey: true });
    assert.equal(result.success, false, name);
    assert.ok(result.error.issues.some(i => i.code === 'unrecognized_keys'), name);
  }
  const view = tools.gh_project_view_create.inputSchema;
  const sort = { fieldId: 'field', direction: 'asc' };
  const args = { owner: 'fixture', number: 1, views: [{ name: 'Test', sortBy: [sort] }] };
  assert.equal(view.safeParse(args).success, true);
  sort.extra = true;
  assert.equal(view.safeParse(args).success, false);
  delete sort.extra;
  args.views[0].extra = true;
  assert.equal(view.safeParse(args).success, false);
});

test('native inputs preserve defaults, explicit null, required fields and finite integer bounds', async t => {
  const server = createMcpServer();
  t.after(() => server.close());
  const tools = server._registeredTools;
  const project = { owner: 'fixture', number: 1 };
  const snapshot = tools.gh_project_snapshot.inputSchema;
  assert.deepEqual(snapshot.parse(project), { ...project, limit: 20, statusField: 'Status' });
  assert.deepEqual(tools.gh_project_export.inputSchema.parse(project),
    { ...project, archive: 'active', pageSize: 50, statusField: 'Status', format: 'json' });
  for (const limit of [0, 51, 1.5, Infinity, NaN, null, '1']) {
    assert.equal(snapshot.safeParse({ ...project, limit }).success, false);
  }
  const edit = tools.gh_issue_edit.inputSchema;
  const issue = { ...project, repo: 'demo', milestoneNumber: null, issueType: null };
  assert.deepEqual(edit.parse(issue), issue);
  assert.equal(edit.safeParse(project).success, false);
  for (const number of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(edit.safeParse({ ...issue, number }).success, false);
  }
  assert.equal(edit.safeParse({ ...issue, milestoneNumber: 0 }).success, false);
  assert.equal(edit.safeParse({ ...issue, issueType: '  ' }).success, false);
  assert.equal(server.deniedOperations.length, 40);
});
