import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {contract,fixtureArgs,policy,sampleArgs,embedSchema,fixtureRevision,catalogHash} from '../src/fixture61.mjs';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const stable=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(stable).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';
const hash=v=>createHash('sha256').update(stable(v)).digest('hex');
const checkoutCommit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const checkoutTree=execFileSync('git',['rev-parse','HEAD^{tree}'],{encoding:'utf8'}).trim();
const event=process.env.GITHUB_EVENT_PATH?JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8')):null;
const sourceHead=event?.pull_request?.head?.sha??checkoutCommit;
assert.match(sourceHead,/^[a-f0-9]{40}$/);
const contractFileSha256=createHash('sha256').update(readFileSync(new URL('../src/tools.json',import.meta.url))).digest('hex');
const trackedCheckoutClean=execFileSync('git',['status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim()==='';
if(process.env.GITHUB_ACTIONS==='true')assert.equal(trackedCheckoutClean,true,'CI checkout must match reported source');
const receiptRows=[];
// Independent golden payload values, not imports from the provider's data map.
const project={owner:'fixture-org',number:22,id:'PVT_SYNTHETIC',title:'Synthetic Projects fixture'};
const issue={number:1,title:'Fixture issue',state:'OPEN'};
const field={id:'PVTSSF_SYNTHETIC',name:'Status',options:[{id:'TODO',name:'Todo'},{id:'IN_PROGRESS',name:'In Progress'}]};
const item={id:'PVTI_SYNTHETIC',title:'Fixture A',status:'Todo'};
const view={id:'PVTV_SYNTHETIC',name:'Fixture board',layout:'BOARD_LAYOUT'};
const workflow={id:'PVTW_SYNTHETIC',number:1,name:'Fixture workflow'};
const expectedReads={
 gh_auth_status:{authenticated:true,identity:'fixture-only'},gh_deployment_drift:{state:'synthetic',fixtureRevision},
 gh_issue_inspect:{issue,dependencyStatus:'complete',blockedBy:[],blocking:[]},gh_issue_list:{issues:[issue]},gh_pr_list:{pullRequests:[]},
 gh_preflight:{runtime:'synthetic-only',liveGitHub:false,browserUi:'unavailable'},gh_project_access:{project,visibility:'PRIVATE'},
 gh_project_field_list:{fields:[field]},gh_project_issue_fields:{fields:[]},gh_project_item_list:{items:[item],totalCount:1,hasNextPage:false},
 gh_project_item_scope:{projectId:project.id,itemId:item.id,fieldId:field.id,inScope:true},gh_project_list:{projects:[project],totalCount:1},
 gh_project_snapshot:{project,fields:[field],items:[item],views:[view]},gh_project_view:{project,views:[view]},gh_project_views_list:{views:[view]},
 gh_project_workflow_list:{workflows:[workflow],hasNextPage:false},gh_project_workflow_view:{workflow},gh_resource_links:{links:[]},
 gh_runtime_version:{version:contract.serverVersion,fixtureRevision,transport:'synthetic-code-mode-fixture'},
 gh_status_update_list:{nodes:[],hasNextPage:false},gh_tool_inventory:{registered:61,read:21,proposal:7,locked:33,catalogHash}
};
const assertRead=(name,data)=>assert.deepEqual(data,expectedReads[name]);
const endpoint=new URL(process.env.FIXTURE_MCP_URL??'http://127.0.0.1:8798/mcp');
assert(['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname));
const client=new Client({name:'fixture61-smoke',version:'0.2.0'});
await client.connect(new StreamableHTTPClientTransport(endpoint));
const invoke=async(name,code)=>{const r=await client.callTool({name,arguments:{code}});assert(!r.isError,JSON.stringify(r));return r.structuredContent??JSON.parse(r.content[0].text)};
const call=(name,body)=>invoke('execute',`async () => codemode.request(${JSON.stringify({method:'POST',path:'/ops/'+name,body})})`);
const typed=(r,name,code)=>{
 assert.equal(r.synthetic,true);assert.equal(r.operation,name);assert.equal(r.mutationCount,0);assert.equal(r.code,code);
 assert.equal(r.ok,code==='fixture_read');
 if(code!=='proposal_required')assert.equal(r.proposal,undefined);
};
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
 const result=await call(name,args);
 const code=policy[name]==='read'?'fixture_read':policy[name]==='proposal'?'proposal_required':name==='gh_project_workflow_autoadd_configure'?'capability_unavailable':'blocked';
 typed(result,name,code);
 if(code==='fixture_read')assertRead(name,result.data);
 if(code==='proposal_required'){
  assert.deepEqual(result.proposal,{digest:hash({name,args,revision:fixtureRevision}),operation:name,arguments:args,inert:true,approvalRecorded:false});
  const changed=structuredClone(args);const key=['projectId','itemId','owner'].find(k=>Object.hasOwn(changed,k));changed[key]='OTHER';
  typed(await call(name,changed),name,'scope_denied');
  typed(await call(name,{...args,approvalRecorded:true}),name,'invalid_input');
  assert.deepEqual(await call(name,args),result);
  const unchanged=await call('gh_project_snapshot',fixtureArgs.gh_project_snapshot);typed(unchanged,'gh_project_snapshot','fixture_read');assertRead('gh_project_snapshot',unchanged.data);
 }
 if(code==='capability_unavailable')assert.equal(result.capability,'browser-ui');
 receiptRows.push({operation:name,schemaSha256:hash(t.inputSchema),policy:policy[name],code,synthetic:true,mutationCount:0,responseSha256:hash(result),approvalRecorded:code==='proposal_required'?false:null,controls:code==='proposal_required'?['altered-scope-denied','approval-injection-denied','repeat-identical-inert','snapshot-unchanged']:[]});
 }
 // Optional roadmap date-axis capability is not a synthetic proposal nor a native read.
 const axisRead={owner:'fixture-org',number:22,roadmapDateFieldsViewId:'PVTV_SYNTHETIC'};
 const axisWrite={owner:'fixture-org',number:22,viewName:'Fixture board',viewId:'PVTV_SYNTHETIC',roadmapDateFields:{expected:{startFieldId:'PVTF_A',targetFieldId:null},requested:{startFieldId:'PVTF_A',targetFieldId:'PVTF_B'}}};
 for(const [operation,body] of [['gh_project_view',axisRead],['gh_project_views_list',axisRead],['gh_project_view_edit',axisWrite]]){
  const r=await invoke('execute',`async () => codemode.request(${JSON.stringify({method:'POST',path:'/ops/'+operation,body})})`);
  assert.equal(r.code,'capability_unavailable');assert.equal(r.capability,'browser-ui:roadmapDateFields');assert.equal(r.mutationCount,0);assert.equal(r.proposal,undefined);
 }
 // Real Worker/provider envelope rejections; all requests confined to loopback.
 const base={method:'POST',path:'/ops/gh_tool_inventory',body:{}};
 for(const changes of [{method:'GET'},{path:'/bad'},{headers:{Authorization:'fixture-token'}},{query:{owner:'fixture-org'}},{rawBody:'{}'}]){
  const r=await invoke('execute',`async () => codemode.request(${JSON.stringify({...base,...changes})})`);typed(r,null,'invalid_envelope');
 }
 const unknown=await call('gh_unknown',{});typed(unknown,null,'unknown_operation');
 const remoteOrigin=await fetch(endpoint,{method:'POST',headers:{origin:'https://example.invalid'},body:'{}'});assert.equal(remoteOrigin.status,403);
 const wrongPath=await fetch(new URL('/bad',endpoint));assert.equal(wrongPath.status,404);
 const malformed=await fetch(endpoint,{method:'POST',body:'not-json'});assert.equal(malformed.status,400);
 const oversized=await fetch(endpoint,{method:'POST',body:'x'.repeat(13*1024)});assert.equal(oversized.status,413);
 const oversizedCode=await client.callTool({name:'execute',arguments:{code:'x'.repeat(4097)}});assert.equal(oversizedCode.isError,true);
 const oversizedOutput=await client.callTool({name:'execute',arguments:{code:'async () => "x".repeat(9000)'}});assert.equal(oversizedOutput.isError,true);
 const escape=await invoke('execute','async () => {try {await fetch("http://127.0.0.1:8798/mcp");return false;}catch{return true;}}');assert.equal(escape,true);
 const quota=await invoke('execute','async () => {let r;for(let i=0;i<9;i++){r=await codemode.request({method:"POST",path:"/ops/gh_tool_inventory",body:{}})}return r}');assert.equal(quota.code,'quota_exceeded');
 const independent=await invoke('execute','async () => codemode.request({method:"POST",path:"/ops/gh_tool_inventory",body:{}})');typed(independent,'gh_tool_inventory','fixture_read');assertRead('gh_tool_inventory',independent.data);
 const counts=receiptRows.reduce((a,r)=>(a[r.code]=(a[r.code]??0)+1,a),{});
 assert.deepEqual(counts,{fixture_read:21,proposal_required:7,blocked:32,capability_unavailable:1});
 const summary={outcome:'passed',discovery:61,readReceipts:21,inertProposalReceipts:7,blockedReceipts:33,ordinaryBlockedReceipts:32,browserUnavailableLockedReceipts:1,egressBlocked:true,quotaEnforced:true,browserAxisUnavailable:true};
 const evidence={schemaVersion:'1.0.0',synthetic:true,sourceHead,checkoutCommit,checkoutTree,trackedCheckoutClean,fixtureRevision,contractFileSha256,catalogHash,summary,receipts:receiptRows,scope:'actual loopback Worker, mock backend only; no approval execution or live GitHub',controls:['three-roadmap-axis-capability-unavailable','invalid-provider-envelope','unknown-operation','wrong-origin','wrong-path','malformed-json','body-limit','code-limit','output-limit','network-egress-blocked','per-request-quota-reset']};
 // CI saves ordered, redacted receipts, never source values or approval material.
 if(process.env.FIXTURE_RECEIPT_PATH)writeFileSync(process.env.FIXTURE_RECEIPT_PATH,JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify(summary));
}finally{await client.close()}

