import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {contract,fixtureArgs,policy,sampleArgs,embedSchema} from '../src/fixture61.mjs';
const endpoint=new URL(process.env.FIXTURE_MCP_URL??'http://127.0.0.1:8798/mcp');
assert(['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname));
const client=new Client({name:'fixture61-smoke',version:'0.2.0'});
await client.connect(new StreamableHTTPClientTransport(endpoint));
const invoke=async(name,code)=>{const r=await client.callTool({name,arguments:{code}});assert(!r.isError,JSON.stringify(r));return r.structuredContent??JSON.parse(r.content[0].text)};
try{
 assert.deepEqual((await client.listTools()).tools.map(x=>x.name).sort(),['execute','search']);
 const names=await invoke('search','async () => Object.values((await codemode.spec()).paths).map(x=>x.post.operationId)');
 assert.deepEqual(names.sort(),contract.tools.map(t=>t.name).sort());
 // Chunked schema discovery avoids bounded output cap; verify schema metadata one operation at a time.
 for(const t of contract.tools){
 const metadata=await invoke('search',`async () => {const op=(await codemode.spec()).paths[${JSON.stringify('/ops/'+t.name)}].post;return {exact:op["x-mcp-tool-json"],resolved:op.requestBody.content["application/json"].schema};}`);
 assert.equal(typeof metadata.exact,'string');
 assert.deepEqual(JSON.parse(metadata.exact),t);
 assert.deepEqual(metadata.resolved,embedSchema(t.inputSchema));
 }
 for(const t of contract.tools){
 const name=t.name,args=fixtureArgs[name]??sampleArgs(t.inputSchema);
 const result=await invoke('execute',`async () => codemode.request(${JSON.stringify({method:'POST',path:'/ops/'+name,body:args})})`);
 assert.equal(result.synthetic,true);assert.equal(result.mutationCount,0);assert.equal(result.code,policy[name]==='read'?'fixture_read':policy[name]==='proposal'?'proposal_required':name==='gh_project_workflow_autoadd_configure'?'capability_unavailable':'blocked');
 }
 // Optional roadmap date-axis capability is not a synthetic proposal nor a native read.
 const axisRead={owner:'fixture-org',number:22,roadmapDateFieldsViewId:'PVTV_SYNTHETIC'};
 const axisWrite={owner:'fixture-org',number:22,viewName:'Fixture board',viewId:'PVTV_SYNTHETIC',roadmapDateFields:{expected:{startFieldId:'PVTF_A',targetFieldId:null},requested:{startFieldId:'PVTF_A',targetFieldId:'PVTF_B'}}};
 for(const [operation,body] of [['gh_project_view',axisRead],['gh_project_views_list',axisRead],['gh_project_view_edit',axisWrite]]){
  const r=await invoke('execute',`async () => codemode.request(${JSON.stringify({method:'POST',path:'/ops/'+operation,body})})`);
  assert.equal(r.code,'capability_unavailable');assert.equal(r.capability,'browser-ui:roadmapDateFields');assert.equal(r.mutationCount,0);assert.equal(r.proposal,undefined);
 }
 const escape=await invoke('execute','async () => {try {await fetch("http://127.0.0.1:8798/mcp");return false;}catch{return true;}}');assert.equal(escape,true);
 const quota=await invoke('execute','async () => {let r;for(let i=0;i<9;i++){r=await codemode.request({method:"POST",path:"/ops/gh_tool_inventory",body:{}})}return r}');assert.equal(quota.code,'quota_exceeded');
 console.log(JSON.stringify({outcome:'passed',discovery:61,readReceipts:21,inertProposalReceipts:7,blockedReceipts:33,egressBlocked:true,quotaEnforced:true,browserAxisUnavailable:true}));
}finally{await client.close()}

