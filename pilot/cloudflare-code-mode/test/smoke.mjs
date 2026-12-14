import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createRequest, fixtureTarget, fixturePaths, spec } from '../src/fixture.mjs';

const endpoint=new URL(process.env.FIXTURE_MCP_URL ?? 'http://127.0.0.1:8798/mcp');
assert(['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname));
const client=new Client({name:'gh-projects-code-mode-fixture-smoke',version:'0.1.0'});
const t=()=>performance.now();
const timed=async fn=>{const before=t();const value=await fn();return [value,t()-before]};
const bytes=x=>Buffer.byteLength(JSON.stringify(x));
const methods=await timed(()=>client.connect(new StreamableHTTPClientTransport(endpoint)));
const successful=r=>{
 assert(!r.isError,JSON.stringify(r));
 if (r.structuredContent) return r.structuredContent;
 assert.equal(r.content.length,1);
 try { return JSON.parse(r.content[0].text); } catch { return r.content[0].text; }
};
const call=(name,code)=>client.callTool({name,arguments:{code}});
const target=JSON.stringify(fixtureTarget);
const req=(route,query=target)=>`codemode.request({method:"GET",path:"${route}",query:${query}})`;
const PAGE={...fixtureTarget,status:'Todo',limit:1};
const source=`async () => {
 const board=await ${req('/projects/board')};
 const fields=await ${req('/projects/fields')};
 const views=await ${req('/projects/views')};
 const page=await ${req('/projects/items',JSON.stringify(PAGE))};
 return {...board,...fields,...views,...page};
}`;
async function baseline() {
 const handler=createRequest();
 const results=[];
 for(const path of fixturePaths)results.push(await handler({method:'GET',path,query:path.endsWith('/items')?PAGE:fixtureTarget}));
 return results;
}
const fail=async (code,expected)=>{
 const r=await call('execute',code);
 assert.equal(r.isError,true,JSON.stringify(r));
 if(expected) assert.match(JSON.stringify(r),expected);
};
try {
 const [manifest,discoveryMs]=await timed(()=>client.listTools());
 assert.deepEqual(manifest.tools.map(x=>x.name).sort(),['execute','search']);
 const [search,searchMs]=await timed(()=>call('search','async () => Object.keys((await codemode.spec()).paths)'));
 const searchValue=successful(search);
 assert.deepEqual(searchValue,fixturePaths);
 const direct=await baseline();
 const expected=Object.assign({},...direct);
 const [whole,executeMs]=await timed(()=>call('execute',source));
 assert.deepEqual(successful(whole),expected);
 await fail('async () => codemode.request({method:"POST",path:"/projects/board",query:{owner:"fixture-org",number:1}})');
 await fail('async () => codemode.request({method:"GET",path:"/projects/board",query:{owner:"other-org",number:1}})');
 await fail('async () => codemode.request({method:"GET",path:"/projects/items",query:{owner:"fixture-org",number:1,limit:999}})');
 await fail('async () => codemode.request({method:"GET",path:"/not-allowlisted",query:{owner:"fixture-org",number:1}})');
 await fail(`async () => { for(let i=0;i<9;i++) await ${req('/projects/board')};return true; }`);
 await fail('async () => "x".repeat(9000)',/output limit/);
 await fail('async () => "a";'+'/*'+'a'.repeat(4100)+'*/',/code limit/);
 const [,elapsedDeadline]=await timed(()=>fail('async () => {await new Promise(resolve=>setTimeout(resolve,9000));return true;}'));
 assert(elapsedDeadline>=3500 && elapsedDeadline<8000,`Unexpected sandbox deadline: ${elapsedDeadline} ms`);
 const logs=await call('execute','async () => {console.log("fixture-secret-marker");return "ok";}');
 assert.equal(successful(logs),'ok');assert(!JSON.stringify(logs).includes('fixture-secret-marker'));
 const noEgress=await call('execute',`async () => {
   try {await fetch(${JSON.stringify(endpoint.origin+'/isolate-egress-probe')}); return false;} catch {return true;}
 }`);
 assert.equal(successful(noEgress),true,'Isolated Worker could make an outbound fetch');
 const origin=await fetch(endpoint,{headers:{Origin:'https://example.invalid'}});
 assert.equal(origin.status,403);
 const tooBig=await fetch(endpoint,{method:'POST',body:'x'.repeat(13000)});
 assert.equal(tooBig.status,413);
 const invalid=await fetch(endpoint,{method:'POST',body:'[]'});
 assert.equal(invalid.status,400);
 const warm=[];
 for(let i=0;i<10;i++){
  const [value,ms]=await timed(()=>call('execute',source));
  assert.deepEqual(successful(value),expected);
  warm.push(ms);
 }
 warm.sort((a,b)=>a-b);const stat=p=>Number(warm[Math.ceil(p*warm.length)-1].toFixed(2));
 console.log(JSON.stringify({
  outcome:'passed',sandboxDeadlineObservedMs:elapsedDeadline,tools:manifest.tools.map(x=>x.name),initMs:methods[1],discoveryMs,
  searchMs,firstExecuteMs:executeMs,warmExecuteMs:{n:warm.length,p50:stat(.5),p95:stat(.95)},
  comparableTask:{
   directFixture:{logicalToolCalls:4,payloadBytes:direct.reduce((n,x)=>n+bytes(x),0)},
   snapshotEquivalentFixture:{logicalToolCalls:1,payloadBytes:bytes(expected)},
   codeMode:{logicalToolCalls:2,warmLogicalToolCallsIfDiscoveryReused:1,searchPayloadBytes:bytes(searchValue),resultPayloadBytes:bytes(successful(whole))},
  },
  fullMcpToolManifestBytes:bytes(manifest.tools),fixtureOpenApiBytes:bytes(spec),
  negativeTests:'write, foreign owner, oversized page, disallowed path, call quota, output cap, source cap, execution deadline, log redaction, no outbound, forbidden Origin, oversized request, invalid JSON shape'
 },null,2));
} finally { await client.close(); }
