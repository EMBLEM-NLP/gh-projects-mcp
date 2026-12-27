import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { projectsHttpFetch, retryAfterMs } from '../lib/client-http-retry.mjs';
import { connectProjects } from '../lib/client.mjs';

const protocol = '2025-11-25';
const inventory = JSON.parse(readFileSync(new URL('../contracts/tools.json', import.meta.url), 'utf8')).tools;
const json = (method, params) => ({method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
async function fixture(run, inject = () => false) {
  const hits = [];
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST') return res.writeHead(405).end();
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const q = JSON.parse(raw);
    const hit = {name:q.params?.name, args:q.params?.arguments, method:q.method, at:performance.now(), scope:req.headers.authorization};
    hits.push(hit);
    if (inject({q,req,res,hit,hits})) return;
    if (q.method === 'notifications/initialized') return res.writeHead(202).end();
    const result = q.method === 'initialize' ? {protocolVersion:protocol,capabilities:{tools:{}},serverInfo:{name:'test-http',version:'1'}} :
      q.method === 'tools/list' ? {tools:inventory} : {content:[{type:'text',text:'test read'}]};
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:q.id,result}));
  });
  await new Promise((resolve,reject) => {server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const clients = [];
  const connect = async (token='test-only') => {
    const c = await connectProjects({url:`http://127.0.0.1:${server.address().port}/mcp`,token});
    clients.push(c);
    return c;
  };
  try { await run(connect,hits,`http://127.0.0.1:${server.address().port}/mcp`); }
  finally {
    await Promise.all(clients.map(c=>c.close()));
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
}
const read = () => ({resources:[{kind:'repo',owner:'EMBLEM-NLP',repo:'gh-projects-mcp'}]});
const called = (hits,name) => hits.filter(h=>h.name===name);
const allowed = n => n === 'gh_resource_links';
const rate = (res, after) => {
  res.writeHead(429,{'Retry-After':after,'Content-Type':'text/plain'}).end('temporary local test rate limit');
  return true;
};

test('SDK replays only a bounded read after a real HTTP Retry-After response', async () => {
  await fixture(async (connect,hits) => {
    const c = await connect();
    assert.equal((await c.call('gh_resource_links',read())).content[0].text,'test read');
    const rows = called(hits,'gh_resource_links');
    assert.equal(rows.length,2);
    assert.ok(rows[1].at - rows[0].at >= 980);
    assert.deepEqual(rows[0].args,rows[1].args);
  }, ({q,res,hits}) => q.params?.name==='gh_resource_links' && called(hits,'gh_resource_links').length===1 && rate(res,'1'));
});

test('SDK coalesces identical reads per connection only, with no stale cache', async () => {
  await fixture(async (connect,hits) => {
    const a = await connect('principal-a');
    const b = await connect('principal-b');
    const alt = {resources:[{repo:'gh-projects-mcp',owner:'EMBLEM-NLP',kind:'repo'}]};
    const results = await Promise.all([a.call('gh_resource_links',read()),a.call('gh_resource_links',alt),b.call('gh_resource_links',read())]);
    assert.equal(called(hits,'gh_resource_links').length,2);
    assert.notEqual(results[0],results[1]);
    await a.call('gh_resource_links',read());
    assert.equal(called(hits,'gh_resource_links').length,3);
    assert.deepEqual(called(hits,'gh_resource_links').map(r=>r.scope).sort(),['Bearer principal-a','Bearer principal-a','Bearer principal-b']);
  });
});

test('SDK never replays approved writes, even on 429 or lost response; conditional preview also not retried', async () => {
  await fixture(async (connect,hits) => {
    const c = await connect();
    await assert.rejects(c.call('gh_project_create',{owner:'example',title:'rate'},{approve:()=>true}),{code:429});
    await assert.rejects(c.call('gh_project_create',{owner:'example',title:'loss'},{approve:()=>true}));
    await assert.rejects(c.call('gh_subissue_link',{parentNodeId:'P',childNodeId:'C',apply:false}),{code:429});
    assert.deepEqual(called(hits,'gh_project_create').map(x=>x.args.title),['rate','loss']);
    assert.equal(called(hits,'gh_subissue_link').length,1);
  }, ({q,req,res}) => {
    if (q.params?.name==='gh_project_create' && q.params.arguments.title==='loss') {req.socket.destroy();return true;}
    if (['gh_project_create','gh_subissue_link'].includes(q.params?.name))return rate(res,'0');
    return false;
  });
});

test('HTTP-date and oversized cooldown respect elapsed budgets deterministically', async () => {
  const wall = Date.parse('Fri, 11 Dec 2026 12:00:00 GMT');
  let time = 0;
  const calls = [];
  const f = projectsHttpFetch(allowed,{
    clock:()=>time, wall:()=>wall+time, maxElapsed:3000,
    sleep:async ms=>{time+=ms;},
    fetcher:async()=>{calls.push(time);return calls.length===1?new Response(null,{status:429,headers:{'Retry-After':'Fri, 11 Dec 2026 12:00:02 GMT'}}):new Response('ok');},
  });
  assert.equal(await (await f('unused',json('tools/list',{}))).text(),'ok');
  assert.deepEqual(calls,[0,2000]);
  let excessive = 0;
  const g = projectsHttpFetch(allowed,{maxElapsed:100,
    sleep:async()=>assert.fail('Budget must not be exceeded'),
    fetcher:async()=>{excessive++;return new Response(null,{status:429,headers:{'Retry-After':'900'}});},
  });
  assert.equal((await g('unused',json('tools/call',{name:'gh_resource_links'}))).status,429);
  assert.equal((await g('unused',json('tools/list',{cursor:'different'}))).status,429);
  assert.equal(excessive,1);
  assert.equal(retryAfterMs('bogus',wall),null);
});

test('custom fetch excludes setup, session streaming, batches, and unknown payloads', async () => {
  let calls=0;
  const f = projectsHttpFetch(allowed,{fetcher:async()=>{calls++;return new Response(null,{status:429});},sleep:async()=>assert.fail('Unexpected retry')});
  const inputs=[json('initialize',{}),{method:'GET'},{method:'POST',body:'['+json('tools/list',{}).body+']'},
    json('tools/call',{name:'not-a-read'}),{method:'POST',body:'not-json'}];
  for (const init of inputs) assert.equal((await f('unused',init)).status,429);
  assert.equal(calls,inputs.length);
});

test('legacy HTTP server receives no private export, including concurrent approved calls', async () => {
  await fixture(async (connect, hits) => {
    const client = await connect();
    const before = hits.length;
    const run = () => client.call('gh_project_export', {owner:'FIXTURE',number:1}, {approve:()=>true});
    await Promise.all([assert.rejects(run(), /Private export is locked/),
      assert.rejects(run(), /Private export is locked/)]);
    assert.equal(hits.length, before);
    assert.ok(!hits.some(hit => hit.name === 'gh_project_export'));
    await client.call('gh_resource_links', read());
    assert.equal(hits.filter(h => h.method === 'tools/call').length, 1);
  });
});

test('CLI refuses export before connecting, even with --approve-write', async () => {
  await fixture(async (_connect, hits, url) => {
    for (const flags of [[], ['--approve-write']]) {
      const child = spawn(process.execPath, ['scripts/projects.mjs','call','gh_project_export',...flags], {
        env: {GH_PROJECTS_MCP_URL:url, GH_PROJECTS_MCP_TOKEN:'fixture-only'}, timeout:5000,
      });
      const closed = once(child, 'close');
      let output = '';
      child.stdout.on('data', data => { output += data; });
      child.stdin.end(JSON.stringify({owner:'FIXTURE',number:1}));
      assert.equal((await closed)[0], 1);
      assert.equal(output, '');
    }
    assert.equal(hits.length, 0);
  });
});
