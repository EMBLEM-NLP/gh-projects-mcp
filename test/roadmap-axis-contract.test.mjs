import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createMcpServer} from '../lib/server-factory.mjs';
import {connectProjects,describeTool,projectsClient} from '../lib/client.mjs';
import {startHttpServer} from '../lib/http-transport.mjs';
import {makeViewEditHandler} from '../lib/tools-views-graphql.mjs';
import {prepareProjectOperation} from '../lib/project-operation-policy.mjs';
import {validateRoadmapAxisEdit,readRoadmapDateFields} from '../lib/roadmap-axis-contract.mjs';
const read={owner:'fixture',number:1,roadmapDateFieldsViewId:'PVTV_FIXTURE'};
const write={owner:'fixture',number:1,viewName:'Fixture Roadmap',viewId:'PVTV_FIXTURE',roadmapDateFields:{expected:{startFieldId:'PVTF_START',targetFieldId:null},requested:{startFieldId:'PVTF_START',targetFieldId:'PVTF_END'}}};
function denied(r){assert.equal(r.isError,true);assert.equal(JSON.parse(r.content[0].text).code,'OPERATION_DENIED');}
function unavailable(r){assert.equal(r.isError,true);const v=JSON.parse(r.content[0].text);assert.equal(v.code,'capability_unavailable');assert.equal(v.capability,'browser-ui:roadmapDateFields');assert.notEqual(v.ok,true);}
test('exact exclusive schema accepts one axis only; generic policy denies browser axis',()=>{
 assert.deepEqual(validateRoadmapAxisEdit(write),write);
 for(const bad of [{...write,name:'other'},{...write,groupBy:'Status'},{...write,viewId:''},{...write,roadmapDateFields:{expected:write.roadmapDateFields.expected,requested:write.roadmapDateFields.expected}},{...write,roadmapDateFields:{expected:write.roadmapDateFields.expected,requested:{startFieldId:null,targetFieldId:'PVTF_END'}}}]){
  assert.throws(()=>validateRoadmapAxisEdit(bad));
 }
 assert.throws(()=>prepareProjectOperation('gh_project_view_edit',write),/browser-backed/);
});
test('generic view handler refuses axis write before API or browser invocation',async()=>{
 let touches=0;const bump=()=>{touches++;throw Error('unexpected native/browser call');};
 const handle=makeViewEditHandler({api:{readProject:bump,updateView:bump},preflightGroupBy:bump,applyGroupBy:bump});
 unavailable(await handle(write));assert.equal(touches,0);
 const mixed=await handle({...write,layout:'table'});assert.equal(mixed.isError,true);assert.equal(touches,0);
});
test('explicit read without trusted observer fails typed before API call',async()=>{
 let touches=0; unavailable(await readRoadmapDateFields({owner:read.owner,number:read.number,viewId:read.roadmapDateFieldsViewId,api:{readProject(){touches++;}}}));assert.equal(touches,0);
});
test('raw MCP and SDK exact schema refuse browser-only axes without approved host',async()=>{
 const server=createMcpServer(),client=new Client({name:'fixture',version:'1'}),[a,b]=InMemoryTransport.createLinkedPair();
 await server.connect(b);await client.connect(a);
 try{
  const sdk=projectsClient(client);
  for(const name of ['gh_project_view','gh_project_views_list'])unavailable(await sdk.call(name,read));
  await assert.rejects(sdk.call('gh_project_view_edit',write),/approval/i);
  denied(await sdk.call('gh_project_view_edit',write,{approve:p=>p.arguments.roadmapDateFields.requested.targetFieldId==='PVTF_END'}));
  assert.equal((await sdk.list()).length,61);
 } finally {await client.close();await server.close();}
});
test('actual stdio API-backend SDK and loopback HTTP SDK share capability refusal',async()=>{
 const stdio=await connectProjects({env:{...process.env,GH_PROJECTS_BACKEND:'api',GH_PROJECTS_TOKEN:'fixture-placeholder'}});
 try{unavailable(await stdio.call('gh_project_view',read));denied(await stdio.call('gh_project_view_edit',write,{approve:()=>true}));}finally{await stdio.close();}
 const server=await startHttpServer({host:'127.0.0.1',port:0,log:()=>{},makeBackend:()=>({kind:'api'})});
 let c;try{c=await connectProjects({url:`http://127.0.0.1:${server.address().port}/mcp`,token:'fixture-only'});unavailable(await c.call('gh_project_views_list',read));denied(await c.call('gh_project_view_edit',write,{approve:()=>true}));}finally{if(c)await c.close();await new Promise(resolve=>server.close(resolve));}
});
test('actual CLI uses same schema and cannot bypass browser gate with approve flag',()=>{
 const opts={encoding:'utf8',env:{...process.env,GH_PROJECTS_BACKEND:'api',GH_PROJECTS_TOKEN:'fixture-placeholder'},timeout:15000};
 const d=spawnSync(process.execPath,['scripts/projects.mjs','describe','gh_project_view_edit'],opts);assert.equal(d.status,0);
 assert.deepEqual(JSON.parse(d.stdout),describeTool('gh_project_view_edit'));
 const r=spawnSync(process.execPath,['scripts/projects.mjs','call','gh_project_view'],{...opts,input:JSON.stringify(read)});
 assert.equal(r.status,1);unavailable(JSON.parse(r.stdout));
 const w=spawnSync(process.execPath,['scripts/projects.mjs','call','gh_project_view_edit','--approve-write'],{...opts,input:JSON.stringify(write)});
 assert.equal(w.status,1);denied(JSON.parse(w.stdout));
});

test('trusted observer receipt is exact scoped and wrapped without guessing unsupported dates',async()=>{
 const api={readProject:()=>({id:'PVT_FIXTURE',views:[{id:'PVTV_FIXTURE',name:'Fixture Roadmap',layout:'ROADMAP_LAYOUT'}]})};
 const args={owner:'fixture',number:1,viewId:'PVTV_FIXTURE',api};
 const good={ok:true,source:'documented-github-ui',viewId:'PVTV_FIXTURE',layout:'roadmap',roadmapDateFields:{startFieldId:'PVTF_START',targetFieldId:null},labels:{start:'Implemented',target:'No target date'}};
 let seen;const r=await readRoadmapDateFields({...args,observer:async a=>{seen=a;return good;}});
 assert.deepEqual(seen,{owner:'fixture',number:1,viewId:'PVTV_FIXTURE',viewName:'Fixture Roadmap'});
 const out=JSON.parse(r.content[0].text);assert.equal(out.projectId,'PVT_FIXTURE');assert.deepEqual(out.roadmapDateFields,good.roadmapDateFields);assert.equal(out.mutated,false);
 unavailable(await readRoadmapDateFields({...args,observer:async()=>({ok:false,code:'BROWSER_CAPABILITY_UNAVAILABLE'})}));
 for(const bad of [{...good,viewId:'PVTV_WRONG'},{...good,source:'api'}, {...good,roadmapDateFields:null},{...good,roadmapDateFields:{startFieldId:'PVTF_START',targetFieldId:'PVTF_START'}}]){
  await assert.rejects(readRoadmapDateFields({...args,observer:async()=>bad}));
 }
 let dispatched=false;await assert.rejects(readRoadmapDateFields({...args,viewId:'PVTV_WRONG',observer:async()=>{dispatched=true;return good;}}));assert.equal(dispatched,false);
});
