// Mounted read-only by the hosted smoke job. Never imported by the server.
// Run the image's HTTP entrypoint in a child with no inherited credentials.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const [mode, expectedPolicy] = process.argv.slice(2);
assert.ok(['valid','missing','invalid'].includes(mode));
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
assert.equal(hash('lib/shipped-read-policy.mjs'), expectedPolicy);
const asset = 'contracts/tools.json';
const contractHash = 'fc80addf095b7bbaeb64d7e8eecdd01dd53e0f87520ecd57ace8fdebc5c77ca3';
if (mode === 'missing') assert.equal(existsSync(asset),false);
else assert.equal(hash(asset) === contractHash, mode === 'valid');

const reads = new Set([
  'gh_auth_status','gh_deployment_drift','gh_issue_inspect','gh_issue_list',
  'gh_pr_list','gh_preflight','gh_project_access','gh_project_field_list',
  'gh_project_issue_fields','gh_project_item_list','gh_project_item_scope',
  'gh_project_list','gh_project_snapshot','gh_project_view','gh_project_views_list',
  'gh_project_workflow_list','gh_project_workflow_view','gh_resource_links',
  'gh_runtime_version','gh_status_update_list','gh_tool_inventory'
]);
const fakeRead = {owner:'FIXTURE',repo:'offline',limit:1};
const expectedArgs = ['issue','list','--repo','FIXTURE/offline','--state','open',
  '--limit','1','--json','id,number,title,url,state,labels'];
const backend = pathToFileURL(resolve('lib/github-backend.mjs')).href;
const preload = `
  import { writeSync } from 'node:fs';
  import { Socket } from 'node:net';
  import child from 'node:child_process';
  import { syncBuiltinESMExports } from 'node:module';
  const stop = () => { writeSync(2,'FORBIDDEN_SEND\\n'); process.exit(91); };
  Socket.prototype.connect = stop;
  globalThis.fetch = stop;
  for (const key of ['spawn','spawnSync','exec','execSync','execFile','fork']) child[key] = stop;
  child.execFileSync = cmd => {
    if (cmd === 'git') throw Error('No checkout in image');
    return stop();
  };
  syncBuiltinESMExports();
  const { GitHubApiBackend, GhCliBackend } = await import(${JSON.stringify(backend)});
  for (const type of [GitHubApiBackend, GhCliBackend]) {
    for (const method of ['gh','gql','rest','graphql']) type.prototype[method] = stop;
  }
  // The child imports from the image only, after all send guards are installed.
  // Missing/invalid policy must still let the held HTTP server report its denial.
  if (${mode === 'valid'}) {
    const { default: assert } = await import('node:assert/strict');
    const { readdirSync, lstatSync } = await import('node:fs');
    const allowed = [
      'audited-date-field-create.mjs',
      'audited-disposable-issue-lifecycle.mjs',
      'audited-draft-conversion-host.mjs',
      'audited-label-assignment.mjs',
      'audited-label-host.mjs',
      'audited-membership-host.mjs',
      'audited-subissue-link.mjs',
      'membership-conversion-plan.mjs',
      'membership-conversion-reader.mjs',
      'membership-conversion-writer.mjs',
    ];
    assert.ok(lstatSync('pilots').isDirectory());
    assert.deepEqual(readdirSync('pilots'), ['mobile-approval']);
    assert.ok(lstatSync('pilots/mobile-approval').isDirectory());
    assert.deepEqual(readdirSync('pilots/mobile-approval').sort(), allowed);
    for (const name of allowed) assert.ok(lstatSync('pilots/mobile-approval/' + name).isFile());
    const { createExactWriteGate } = await import(${JSON.stringify(pathToFileURL(resolve('lib/exact-write-gate.mjs')).href)});
    const { createOperatorDecisionVerifier } = await import(${JSON.stringify(pathToFileURL(resolve('lib/operator-decision-verifier.mjs')).href)});
    assert.throws(() => createExactWriteGate(), /trusted host integration missing/);
    assert.throws(() => createOperatorDecisionVerifier(), /Trusted operator keys required/);
  }
  let observed = false;
  GitHubApiBackend.prototype.gh = function(...args) {
    if (${mode!=='valid'} || observed || this.token !== 'offline-fixture' ||
        JSON.stringify(args) !== JSON.stringify(${JSON.stringify(expectedArgs)})) stop();
    observed = true;
    writeSync(2,'FAKE_READ\\n');
    return {stdout:'[{"number":1}]',status:0,stderr:''};
  };
  writeSync(2,'SPY_READY\\n');
`;

// Only supply schema-valid fixture values, so validation errors cannot pass
// for policy refusals. The read inventory is checked before any negative case.
function example(schema,key) {
  if (schema.enum) return schema.enum[0];
  if (schema.type === 'object') return Object.fromEntries((schema.required ?? [])
    .map(k=>[k,example(schema.properties[k].$ref === '#/properties/projectId' ? schema.properties.projectId : schema.properties[k],k)]));
  if (schema.type === 'array') return [example(schema.items)];
  if (schema.type === 'boolean') return true;
  if (['integer','number'].includes(schema.type)) return 1;
  assert.equal(schema.type,'string',key);
  if (key === 'startDate') return '2030-01-01';
  if (key === 'color') return '123456';
  return 'FIXTURE_'+key;
}
const server = spawn(process.execPath,[
  '--import','data:text/javascript;base64,'+Buffer.from(preload).toString('base64'),
  'server-http.mjs'
],{env:{PATH:'',GH_PROJECTS_HTTP_HOST:'127.0.0.1',GH_PROJECTS_HTTP_PORT:'0',
  GH_PROJECTS_DISABLE_BROWSER_UI:'1',GH_PROJECTS_HTTP_REQUIRE_AUTH:'true'},
  stdio:['ignore','ignore','pipe'],timeout:60000,killSignal:'SIGKILL'});
const closed = once(server,'close');
const log = createInterface({input:server.stderr});
const lines = log[Symbol.asyncIterator]();
let observed=0, prohibited=0;
log.on('line',line=>{
  if (line==='FAKE_READ') observed++;
  if (line==='FORBIDDEN_SEND') prohibited++;
});
const client = new Client({name:'image-fixture',version:'1'});
try {
  assert.equal((await lines.next()).value,'SPY_READY');
  const match = /^gh-projects-mcp HTTP transport listening on http:\/\/127\.0\.0\.1:(\d+)\/mcp /.exec((await lines.next()).value);
  assert.ok(match && Number(match[1])>0 && Number(match[1])<=65535);
  const url = new URL('http://127.0.0.1:'+match[1]+'/mcp');
  const transport = new StreamableHTTPClientTransport(url,{
    requestInit:{headers:{Authorization:'Bearer offline-fixture'}},
    fetch:(input,init)=>{
      assert.equal(new URL(input.url ?? input).origin,url.origin);
      return fetch(input,{...init,redirect:'error',signal:AbortSignal.timeout(5000)});
    }
  });
  await client.connect(transport);
  const {tools,nextCursor} = await client.listTools();
  assert.equal(nextCursor,undefined);
  assert.equal(tools.length,61);
  assert.equal(new Set(tools.map(t=>t.name)).size,61);
  async function call(name,args,code) {
    const r = await client.callTool({name,arguments:args});
    assert.equal(r.isError ?? false,Boolean(code),name);
    const value = JSON.parse(r.content[0].text);
    if (code) assert.equal(value.code,code,name);
    return value;
  }
  if (mode === 'valid') {
    const names = tools.map(t=>t.name).sort();
    assert.deepEqual(names,JSON.parse(readFileSync(asset,'utf8')).tools.map(t=>t.name).sort());
    const blocked = tools.filter(t=>!reads.has(t.name));
    assert.equal(blocked.length,40);
    const inventory = await call('gh_tool_inventory',{});
    assert.deepEqual(inventory.dispatchPolicy,{mode:'read-only',allowed:21,denied:40,writes:false});
    assert.deepEqual(inventory.deniedOperations,blocked.map(t=>t.name).sort());
    assert.deepEqual(await call('gh_issue_list',fakeRead),[{number:1}]);
    for (const t of blocked) {
      const args = example(t.inputSchema);
      if (t.name==='gh_subissue_link') args.apply=true;
      const denied = await call(t.name,args,'OPERATION_DENIED');
      assert.deepEqual(denied.dispatchPolicy,inventory.dispatchPolicy);
    }
  } else {
    const denied = await call('gh_issue_list',fakeRead,'POLICY_UNAVAILABLE');
    assert.deepEqual(denied.dispatchPolicy,{mode:'unavailable',allowed:0,denied:61,writes:false});
  }
} finally {
  try { await client.close(); } finally {
    server.kill('SIGTERM');
    const [code,signal] = await closed;
    assert.equal(prohibited,0);
    assert.ok(code===0 || signal==='SIGTERM');
    assert.equal(observed,Number(mode==='valid'));
  }
}
console.log(mode,'61 discovered,',observed,'bounded fake reads,',mode==='valid'?40:61,'locked, zero prohibited sends');
