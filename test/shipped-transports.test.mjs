// Exercise the actual entrypoints in disposable processes. Only the harness
// initiates connections, and only to the ephemeral IPv4 loopback listener.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const contract = JSON.parse(readFileSync(new URL('contracts/tools.json', root), 'utf8'));
const names = contract.tools.map(t => t.name).sort();
const loopback = '127.0.0.1';
const marker = 'FIXTURE_FORBIDDEN_SEND';
const ready = 'FIXTURE_SPY_READY';
const protocolVersion = '2025-03-26';

// Preload before the shipped modules. Cover the CLI backend and HTTP's
// request-scoped API instances. Even a caught backend error must fail the test.
// No dispatch policy, tool registration, parser or tool handler is mocked.
const preload = `
  import { writeSync } from 'node:fs';
  import { Socket } from 'node:net';
  import child from 'node:child_process';
  import { syncBuiltinESMExports } from 'node:module';
  const forbidden = () => {
    writeSync(2, '${marker}\\n');
    process.exit(91);
  };
  Socket.prototype.connect = forbidden;
  globalThis.fetch = forbidden;
  for (const k of ['spawn','spawnSync','exec','execSync','execFile','fork']) child[k] = forbidden;
  child.execFileSync = (cmd) => {
    if (cmd === 'git') throw Error('No checkout metadata in synthetic process');
    return forbidden();
  };
  syncBuiltinESMExports();
  const { GitHubApiBackend, GhCliBackend } = await import(${JSON.stringify(new URL('lib/github-backend.mjs', root).href)});
  for (const backend of [GitHubApiBackend, GhCliBackend]) {
    for (const method of ['gh','gql','graphql','rest']) backend.prototype[method] = forbidden;
  }
  writeSync(2, '${ready}\\n');
`;

function localPost(port, message) {
  return new Promise((resolve,reject) => {
    const req = request({ host:loopback, port, path:'/mcp', method:'POST', agent:false,
      headers:{ authorization:'Bearer synthetic-fixture-only', 'content-type':'application/json',
        accept:'application/json, text/event-stream', 'mcp-protocol-version':protocolVersion }
    }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('error', reject);
      res.on('end', () => {
        try {
          if (!Object.hasOwn(message,'id')) {
            assert.equal(res.statusCode,202);
            return resolve();
          }
          assert.equal(res.statusCode,200);
          const data = body.split(/\r?\n/).filter(line => line.startsWith('data:'));
          assert.ok(data.length <= 1);
          resolve(JSON.parse(data.length ? data[0].slice(5) : body));
        } catch (error) { reject(error); }
      });
    });
    req.on('error', reject);
    req.setTimeout(5000, () => req.destroy(Error('Local HTTP timeout')));
    req.end(JSON.stringify(message));
  });
}

function policy(value) {
  assert.equal(value?.mode,'read-only');
  assert.equal(value.allowed,21);
  assert.equal(value.denied,40);
}

async function exercise(transport,send) {
  let id = 0;
  async function rpc(method,params) {
    const response = await send({ jsonrpc:'2.0', id:++id, method, params });
    assert.equal(response.jsonrpc,'2.0');
    assert.equal(response.id,id);
    assert.equal(response.error,undefined);
    return response.result;
  }
  const init = await rpc('initialize',{protocolVersion,capabilities:{},
    clientInfo:{name:'isolated-transport-fixture',version:'1.0.0'}});
  assert.equal(init.protocolVersion,protocolVersion);
  await send({jsonrpc:'2.0',method:'notifications/initialized'});
  const list = await rpc('tools/list',{});
  assert.equal(list.tools.length,61);
  assert.deepEqual(list.tools.map(t=>t.name).sort(),names);
  async function call(name,args={},denied=false) {
    const result = await rpc('tools/call',{name,arguments:args});
    assert.equal(result.isError ?? false,denied,name);
    assert.equal(result.content.length,1);
    return JSON.parse(result.content[0].text);
  }
  const runtime = await call('gh_runtime_version');
  assert.equal(runtime.transport,transport);
  policy(runtime.dispatchPolicy);
  const inventory = await call('gh_tool_inventory');
  assert.deepEqual(inventory.registered,names);
  assert.deepEqual(inventory.exposed,names);
  assert.equal(inventory.deniedOperations.length,40);
  assert.ok(inventory.deniedOperations.includes('gh_project_export'));
  assert.ok(inventory.deniedOperations.includes('gh_subissue_link'));
  const preflight = await call('gh_preflight',{live:false});
  assert.equal(preflight.transport,transport);
  assert.equal(preflight.projectsWrite,'unavailable');
  assert.equal(preflight.dispatchPolicy.writes,false);
  for (const report of [inventory,preflight]) assert.deepEqual(report.dispatchPolicy,runtime.dispatchPolicy);
  const links = await call('gh_resource_links',{resources:[{kind:'repo',owner:'FIXTURE',repo:'offline'}]});
  assert.equal(links.links[0].url,'https://github.com/FIXTURE/offline');

  const pair = {parentNodeId:'I_PARENT',childNodeId:'I_CHILD'};
  for (const [name,args] of [
    ['gh_subissue_link',pair],
    ['gh_subissue_link',{...pair,apply:true}],
    ['gh_project_export',{owner:'FIXTURE',number:1,archive:'all',pageSize:1,format:'json'}],
    ['gh_project_create',{owner:'FIXTURE',title:'Synthetic only'}],
  ]) {
    const denial = await call(name,args,true);
    assert.equal(denial.code,'OPERATION_DENIED');
    assert.deepEqual(denial.dispatchPolicy,runtime.dispatchPolicy);
  }
}

for (const transport of ['stdio','http']) {
  test('shipped '+transport+' reports and enforces read-only dispatch before backend access',
    {timeout:25000}, async () => {
      const http = transport === 'http';
      const child = spawn(process.execPath,[
        '--import','data:text/javascript;base64,'+Buffer.from(preload).toString('base64'),
        http ? 'server-http.mjs' : 'server.mjs'
      ],{cwd:fileURLToPath(root),stdio:'pipe',timeout:18000,killSignal:'SIGKILL',
        env:{ PATH:'', GH_PROJECTS_BACKEND:'gh-cli',
          GH_PROJECTS_HTTP_HOST:loopback, GH_PROJECTS_HTTP_PORT:'0', GH_PROJECTS_HTTP_REQUIRE_AUTH:'true' }});
      const closed = once(child,'close');
      const log = createInterface({input:child.stderr});
      const lines = log[Symbol.asyncIterator]();
      let sends = 0;
      log.on('line', line => { if (line === marker) sends++; });
      const output = createInterface({input:child.stdout});
      const replies = output[Symbol.asyncIterator]();
      try {
        assert.equal((await lines.next()).value,ready);
        if (http) {
          const startup = await lines.next();
          const match = /^gh-projects-mcp HTTP transport listening on http:\/\/127\.0\.0\.1:(\d+)\/mcp /.exec(startup.value);
          assert.ok(match);
          const port = Number(match[1]);
          assert.ok(port > 0 && port <= 65535);
          await exercise(transport, message => localPost(port,message));
        } else {
          await exercise(transport, async message => {
            child.stdin.write(JSON.stringify(message)+'\n');
            if (Object.hasOwn(message,'id')) return JSON.parse((await replies.next()).value);
          });
        }
      } finally {
        child.kill('SIGTERM');
        const [code] = await closed;
        assert.notEqual(code,91);
        assert.equal(sends,0);
      }
    });
}
