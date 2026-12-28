import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync,existsSync} from 'node:fs';
import {contract,policy,spec,fixtureArgs,createRequest,valid,embedSchema,sampleArgs} from '../src/fixture61.mjs';

const call=(request,name,body)=>request({method:'POST',path:'/ops/'+name,body});
test('root contract equality when integrated into repository',()=>{
 const rootManifest=new URL('../../../contracts/tools.json',import.meta.url);
 if(existsSync(rootManifest)) assert.deepEqual(JSON.parse(readFileSync(rootManifest,'utf8')),contract);
 else assert.equal(contract.toolCount,61); // Scratch fixture compares pin via exact copied source; root CI compares repository source.
});
test('61 exact route names, full metadata, and embedded validation schemas match the contract',()=>{
 assert.equal(contract.toolCount,61);
 assert.equal(Object.keys(spec.paths).length,61);
 assert.deepEqual(Object.keys(spec.paths).map(p=>p.slice(5)).sort(),contract.tools.map(t=>t.name).sort());
 for(const t of contract.tools){
  const op=spec.paths['/ops/'+t.name].post;
  assert.equal(op.operationId,t.name);
  assert.deepEqual(JSON.parse(op['x-mcp-tool-json']),t);
  assert.deepEqual(op['x-mcp-tool'],{...t,inputSchema:embedSchema(t.inputSchema)});
  assert.deepEqual(op.requestBody.content['application/json'].schema,embedSchema(t.inputSchema));
  assert.equal(op['x-fixture-policy'],policy[t.name]);
 }
 assert.deepEqual(Object.values(policy).reduce((m,x)=>(m[x]=(m[x]??0)+1,m),{}),{read:21,proposal:7,locked:33});
});
for(const t of contract.tools)test('fixture '+t.name,async()=>{
 const args=fixtureArgs[t.name]??sampleArgs(t.inputSchema);
 assert.ok(valid(t.inputSchema,args),'generated fixture input must match schema');
 const result=await call(createRequest(),t.name,args);
 assert.equal(result.synthetic,true);assert.equal(result.mutationCount,0);
 const expectation=policy[t.name]==='read'?'fixture_read':policy[t.name]==='proposal'?'proposal_required':t.name==='gh_project_workflow_autoadd_configure'?'capability_unavailable':'blocked';
 assert.equal(result.code,expectation);
 if(expectation==='proposal_required'){assert.equal(result.ok,false);assert.equal(result.proposal.approvalRecorded,false);assert.equal(result.proposal.inert,true);assert.match(result.proposal.digest,/^[a-f0-9]{64}$/);}
});
test('malformed args, unknown routes and altered scopes have typed failures',async()=>{
 const call1=await call(createRequest(),'gh_project_access',{owner:'fixture-org'});assert.equal(call1.code,'invalid_input');
 assert.equal((await call(createRequest(),'gh_project_access',{owner:'other-org',number:22})).code,'scope_denied');
 assert.equal((await call(createRequest(),'gh_project_item_edit',{...fixtureArgs.gh_project_item_edit,itemId:'OTHER'})).code,'scope_denied');
 assert.equal((await call(createRequest(),'gh_unknown',{})).code,'unknown_operation');
 assert.equal((await call(createRequest(),'gh_project_item_create',{...fixtureArgs.gh_project_item_create,confirm:true})).code,'invalid_input');
 assert.equal((await call(createRequest(),'gh_project_view_edit',{...fixtureArgs.gh_project_view_edit,groupBy:'Status'})).code,'capability_unavailable');
});
test('bad method, path, headers, query or raw body fail before dispatch',async()=>{
 const base={method:'POST',path:'/ops/gh_tool_inventory',body:{}};
 for(const changes of [{method:'GET'},{path:'https://example.invalid'},{headers:{Authorization:'fake-token'}},{query:{owner:'x'}},{rawBody:'{}'}])assert.equal((await createRequest()({...base,...changes})).code,'invalid_envelope');
});
test('quota, deterministic inert proposal and no mutation readback',async()=>{
 const a=createRequest(3),b=fixtureArgs.gh_project_item_create;
 const first=await call(a,'gh_project_item_create',b);
 const second=await call(a,'gh_project_item_create',b);
 assert.equal(first.proposal.digest,second.proposal.digest);
 assert.equal(first.mutationCount,0);assert.equal(second.mutationCount,0);
 let read=await call(a,'gh_project_item_list',fixtureArgs.gh_project_item_list);assert.equal(read.data.totalCount,1);
 assert.equal((await call(a,'gh_project_item_list',fixtureArgs.gh_project_item_list)).code,'quota_exceeded');
 assert.equal((await call(createRequest(),'gh_project_item_list',fixtureArgs.gh_project_item_list)).data.totalCount,1);
});


test('axis capability is explicitly unavailable in the synthetic API fixture, never a proposal',async()=>{
 const args={owner:'fixture-org',number:22,roadmapDateFieldsViewId:'PVTV_SYNTHETIC'};
 for(const name of ['gh_project_view','gh_project_views_list']){
  const r=await call(createRequest(),name,args);
  assert.equal(r.code,'capability_unavailable');assert.equal(r.capability,'browser-ui:roadmapDateFields');assert.equal(r.mutationCount,0);
 }
 const set={owner:'fixture-org',number:22,viewName:'Fixture board',viewId:'PVTV_SYNTHETIC',roadmapDateFields:{expected:{startFieldId:'PVTSSF_A',targetFieldId:null},requested:{startFieldId:'PVTSSF_A',targetFieldId:'PVTSSF_B'}}};
 const r=await call(createRequest(),'gh_project_view_edit',set);
 assert.equal(r.code,'capability_unavailable');assert.equal(r.capability,'browser-ui:roadmapDateFields');assert.equal(r.mutationCount,0);assert.equal(r.proposal,undefined);
});

test('every proposal rejects altered target and injected approval while retaining unchanged fixture state', async()=>{
 for(const [name,kind] of Object.entries(policy)) if(kind==='proposal'){
  const args=fixtureArgs[name], altered=structuredClone(args);
  const key=['projectId','itemId','owner'].find(k=>Object.hasOwn(altered,k));
  altered[key]='OTHER';
  assert.equal((await call(createRequest(),name,altered)).code,'scope_denied');
  const injected=await call(createRequest(),name,{...args,approvalRecorded:true});
  assert.equal(injected.code,'invalid_input');
  const a=await call(createRequest(),name,args),b=await call(createRequest(),name,args);
  assert.deepEqual(a,b);
  assert.equal(a.proposal.inert,true);assert.equal(a.proposal.approvalRecorded,false);
  assert.equal((await call(createRequest(),'gh_project_snapshot',fixtureArgs.gh_project_snapshot)).data.items[0].status,'Todo');
 }
});
