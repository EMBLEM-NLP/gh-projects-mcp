/** Read-only synthetic parity checks via the real CLI, SDK and MCP transports.
 * No GitHub requests: the fixture binds to 127.0.0.1 on an ephemeral port.
 * The GitHub CLI backend is exercised separately through an isolated fake gh.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, chmod, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, delimiter } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { connectProjects } from '../lib/client.mjs';
import { startHttpServer } from '../lib/http-transport.mjs';
import { GitHubApiBackend } from '../lib/github-backend.mjs';

const owner = 'fixture-owner', repo = 'fixture-repo';
const names = { 1:'nonempty-paginated', 2:'empty', 3:'forbidden-and-inaccessible', 4:'partial', 5:'bounded-cap', 6:'malformed', 7:'pull-request' };
const empty = { nodes:[], totalCount:0, pageInfo:{hasNextPage:false,endCursor:null} };
const issue = n => ({number:n,id:n,node_id:`I_${n}`,title:`Fixture ${n}`,
  html_url:`https://github.com/fixture-owner/fixture-repo/issues/${n}`, state:'open',
  state_reason:null, labels:[],assignees:[],type:null,milestone:null, ...(n===7?{pull_request:{}}:{})});
const related = id => ({id, node_id:`I_edge_${id}`,number:id,title:`Edge ${id}`,
  html_url:`https://github.com/fixture-other/fixture-repo/issues/${id}`,state:id===400?'closed':'open'});
const hierarchy = {data:{node:{parent:{id:'I_parent',number:90,title:'Fixture parent',url:'https://github.com/fixture-owner/fixture-repo/issues/90',state:'OPEN'},subIssuesSummary:{completed:0,total:0,percentCompleted:0},subIssues:empty}}};
const success = body => ({status:200,body});
const failure = status => ({status,body:{message:`Synthetic HTTP ${status}`}});
function fixture(method, path, body) {
  if(method==='POST' && path==='/graphql') {
    if(typeof body?.query!=='string' || !body.query.includes('subIssues') || /mutation|blockedBy|blocking/.test(body.query))
      return failure(400);
    return success(hierarchy);
  }
  if(method!=='GET') return failure(405);
  const url = new URL(path,'http://fixture.invalid');
  const m = /^\/repos\/fixture-owner\/fixture-repo\/issues\/(\d+)(?:\/dependencies\/(blocked_by|blocking))?$/.exec(url.pathname);
  if(!m) return failure(404);
  const n=Number(m[1]), dir=m[2];
  if(!dir) return success(issue(n));
  const page = Number(url.searchParams.get('page'));
  if(url.searchParams.get('per_page')!=='100' || !Number.isSafeInteger(page) || page<1) return failure(400);
  const rows = start => Array.from({length:100},(_,i)=>related(start+i));
  if(n===1) return success(dir==='blocking'?[related(400)]:page===1?rows(100):[related(199),related(200)]);
  if(n===3) return failure(dir==='blocked_by'?403:404);
  if(n===4 && dir==='blocked_by') return page===1?success(rows(100)):failure(404);
  if(n===5 && dir==='blocked_by') return success(rows(page*100));
  if(n===6 && dir==='blocked_by') return success([{id:8,number:8}]);
  if(n===7) throw Error('Pull request dependency read must never be attempted');
  return success([]);
}
const args = n => ({owner,repo,number:n});
function unwrap(result) {
  if (result.isError) return { error:true };
  return JSON.parse(result.content[0].text);
}
function check(n, result) {
  if(n===7) {assert.deepEqual(result,{error:true});return}
  assert.equal(result.parent.id,'I_parent');
  assert.deepEqual(result.subIssues,empty);
  if(n===1) {
    assert.equal(result.blockedBy.totalCount,101);
    assert.equal(result.blockedBy.nodes.at(-1).id,'I_edge_200');
    assert.equal(result.blockedBy.nodes.at(-1).databaseId,200);
    assert.equal(result.blocking.nodes[0].state,'CLOSED');
    assert.equal(result.blocking.nodes[0].url,'https://github.com/fixture-other/fixture-repo/issues/400');
    assert.deepEqual(result.dependencyStatus,{blockedBy:{availability:'complete',pagesRead:2},blocking:{availability:'complete',pagesRead:1}});
  } else if(n===2) {
    assert.deepEqual(result.blockedBy,empty);assert.deepEqual(result.blocking,empty);
  } else if(n===3) {
    assert.equal(result.blockedBy,undefined); assert.equal(result.blocking,undefined);
    assert.ok(result.unavailable.includes('blockedBy'));assert.ok(result.unavailable.includes('blocking'));
    assert.deepEqual(result.dependencyStatus,{blockedBy:{availability:'unavailable',reason:'forbidden',httpStatus:403,pagesRead:0},
      blocking:{availability:'unavailable',reason:'not-found-or-inaccessible',httpStatus:404,pagesRead:0}});
  } else if(n===4) {
    assert.equal(result.blockedBy.nodes.length,100);assert.equal(result.blockedBy.totalCount,null);
    assert.equal(result.blockedBy.pageInfo.nextPage,2);
    assert.deepEqual(result.dependencyStatus.blockedBy,{availability:'partial',reason:'not-found-or-inaccessible',httpStatus:404,pagesRead:1});
    assert.deepEqual(result.blocking,empty);
  } else if(n===5) {
    assert.equal(result.blockedBy.nodes.length,500);assert.equal(result.blockedBy.totalCount,null);
    assert.equal(result.blockedBy.pageInfo.nextPage,6);assert.equal(result.dependencyStatus.blockedBy.reason,'page-limit');
  } else if(n===6) {
    assert.equal(result.blockedBy,undefined);assert.equal(result.dependencyStatus.blockedBy.availability,'unavailable');
    assert.equal(result.dependencyStatus.blockedBy.reason,'request-failed');assert.equal(result.dependencyStatus.blockedBy.httpStatus,null);
    assert.deepEqual(result.blocking,empty);
  }
}
const run = (argv,env,input) => new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,argv,{env,stdio:['pipe','pipe','pipe']});
  let out='',err='';const timer=setTimeout(()=>{child.kill();reject(Error('CLI fixture deadline exceeded'))},15000);
  child.stdout.setEncoding('utf8').on('data',s=>out+=s);child.stderr.setEncoding('utf8').on('data',s=>err+=s);
  child.on('error',e=>{clearTimeout(timer);reject(e)});
  child.on('close',status=>{clearTimeout(timer);try{resolve({status,response:JSON.parse(out)})}catch{reject(Error('CLI fixture did not return JSON: '+err.slice(0,120)))}});child.stdin.end(JSON.stringify(input));
});
test('native issue dependencies: actual stdio, SDK, CLI and loopback HTTP agree for seven read-only scenarios', {timeout:120000}, async t=>{
  const dir=await mkdtemp(join(tmpdir(),'gh-blocker-parity-'));
  const traffic=[];
  const api=createServer(async(req,res)=>{
    try {
      const chunks=[];for await(const c of req) chunks.push(c);
      const b=chunks.length?JSON.parse(Buffer.concat(chunks)):undefined;
      traffic.push([req.method,req.url]);
      assert.equal(req.headers.authorization,'Bearer fixture-only');
      const f=fixture(req.method,req.url,b);
      res.writeHead(f.status,{'Content-Type':'application/json'});res.end(JSON.stringify(f.body));
    }catch(e){res.writeHead(500);res.end(JSON.stringify({message:e.message}))}
  });
  await new Promise((resolve,reject)=>{api.once('error',reject);api.listen(0,'127.0.0.1',resolve)});
  let raw,sdk,httpSdk,mcpHttp,ghSdk;
  try {
    const origin=`http://127.0.0.1:${api.address().port}`;
    const isolatedEnv={HOME:dir,USERPROFILE:dir,TMPDIR:dir,TEMP:dir,TMP:dir,PATH:dirname(process.execPath),
      ...(process.platform==='win32'&&process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{}),
      ...(process.platform==='win32'&&process.env.windir?{windir:process.env.windir}:{})};
    const env={...isolatedEnv,GH_PROJECTS_BACKEND:'api',GH_PROJECTS_TOKEN:'fixture-only',
      GH_PROJECTS_API_URL:origin,GH_PROJECTS_GRAPHQL_URL:`${origin}/graphql`};
    raw=new Client({name:'native-blocker-fixture',version:'1.0.0'});
    await raw.connect(new StdioClientTransport({command:process.execPath,args:['server.mjs'],env,stderr:'pipe'}));
    sdk=await connectProjects({env});assert.equal((await sdk.list()).length,61);
    assert.equal((await raw.listTools()).tools.length,61);
    mcpHttp=await startHttpServer({host:'127.0.0.1',port:0,requireAuth:true,log:()=>{},makeBackend:token=>{
      assert.equal(token,'fixture-only');return new GitHubApiBackend({token,request:({method,url,body})=>{
        const u=new URL(url);const f=fixture(method,u.pathname+u.search,body);
        if(f.status!==200)throw new Error(`GitHub API ${f.status} fixture`);
        return f.body;
      }});
    }});
    httpSdk=await connectProjects({url:`http://127.0.0.1:${mcpHttp.address().port}/mcp`,token:'fixture-only'});
    assert.equal((await httpSdk.list()).length,61);
    // Fake gh implements only the explicitly reviewed read endpoints. No fallback.
    // POSIX shell executable fixtures also exercise the real GhCliBackend.
    // Windows requires a native gh.exe; use the existing injected-backend unit
    // tests there and retain all four transport/consumer acceptance checks.
    if(process.platform!=='win32') {
      const fake=join(dir,'gh');
      const fakeSource=`#!/usr/bin/env node
const fixture=${fixture.toString()};
const issue=${issue.toString()},related=${related.toString()},empty=${JSON.stringify(empty)},hierarchy=${JSON.stringify(hierarchy)},success=${success.toString()},failure=${failure.toString()};
const a=process.argv.slice(2);let f;
if(a[0]!=='api'){console.error('Fixture rejects non-api');process.exit(2);}
if(a[1]==='graphql'){const q=a.find(x=>x.startsWith('query='));f=fixture('POST','/graphql',{query:q?.slice(6)})}
else {f=fixture('GET',a[1]);}
if(f.status!==200){console.error('gh: Fixture (HTTP '+f.status+')');process.exit(1);}
console.log(JSON.stringify(f.body));`;
      await writeFile(fake,fakeSource);await chmod(fake,0o700);
      ghSdk=await connectProjects({env:{...isolatedEnv,PATH:[dir,dirname(process.execPath),'/usr/bin','/bin'].join(delimiter),GH_PROJECTS_BACKEND:'gh-cli'}});
      assert.equal((await ghSdk.list()).length,61);
    } else t.diagnostic('POSIX fake gh skipped on Windows; four transport/consumer entry points still tested');
    for(const [key,name] of Object.entries(names)) {
      const n=Number(key);
      const rawResult=unwrap(await raw.callTool({name:'gh_issue_inspect',arguments:args(n)}));
      const sdkResult=unwrap(await sdk.call('gh_issue_inspect',args(n)));
      const command=await run(['scripts/projects.mjs','call','gh_issue_inspect'],env,args(n));
      const cliResult=unwrap(command.response);
      const httpResult=unwrap(await httpSdk.call('gh_issue_inspect',args(n)));
      const others=[sdkResult,cliResult,httpResult];
      if(ghSdk)others.push(unwrap(await ghSdk.call('gh_issue_inspect',args(n))));
      assert.equal(command.status,n===7?1:0,name);
      for(const result of [rawResult,...others])check(n,result);
      for(const result of others)assert.deepEqual(result,rawResult,name);
      t.diagnostic(name+': '+(others.length+1)+'/'+(others.length+1)+' surfaces agree');
    }
    assert.ok(traffic.length>0);
    assert.ok(traffic.every(([method,path])=>method==='GET'||(method==='POST'&&path==='/graphql')));
    assert.ok(!traffic.some(([,path])=>path.includes('/issues/7/dependencies/')));
    t.diagnostic('All outbound fixture HTTP traffic was GET or GraphQL query; no mutation.');
  } finally {
    for(const c of [ghSdk,httpSdk,sdk,raw])if(c)await c.close().catch(()=>{});
    if(mcpHttp)await new Promise(resolve=>mcpHttp.close(resolve));
    await new Promise(resolve=>api.close(resolve));
    await rm(dir,{recursive:true,force:true});
  }
});
