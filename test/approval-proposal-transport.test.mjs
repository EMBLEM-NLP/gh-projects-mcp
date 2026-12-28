import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {CallToolRequestSchema,ListToolsRequestSchema} from '@modelcontextprotocol/sdk/types.js';
import {createApprovalProposalSurface} from '../lib/approval-proposal-surface.mjs';
const tools=JSON.parse(readFileSync(new URL('../contracts/tools.json',import.meta.url),'utf8')).tools;
const args={projectId:'P',itemId:'I',fieldId:'F',valueType:'single_select',value:'B'};
async function fixture(t,authorized){
 const session={},calls=[];const bridge={request:async(s,n,a)=>{assert.equal(s,session);assert.equal(n,'gh_project_item_edit');assert.deepEqual(a,args);calls.push('proposal');return {status:'awaiting-operator-review',approvalUrl:'https://approval.example.test/approval/fixture',expiresAt:123,mutated:false};}};
 const surface=createApprovalProposalSurface({protectedTools:tools,protectedRead:async(n,_a)=>{calls.push(n);return{content:[{type:'text',text:'protected read'}]};},authenticatedSession:async()=>authorized?session:null,bridge});
 const srv=new Server({name:'approval-fixture',version:'1.0.0'},{capabilities:{tools:{}}}),client=new Client({name:'test-client',version:'1.0.0'});const [a,b]=InMemoryTransport.createLinkedPair();
 srv.setRequestHandler(ListToolsRequestSchema,()=>surface.listTools());srv.setRequestHandler(CallToolRequestSchema,({params},extra)=>surface.call(params,extra));await srv.connect(a);await client.connect(b);t.after(async()=>{await client.close();await srv.close();});return{client,calls};
}
test('actual MCP client discovers 61 tools; reads remain protected and proposal returns review only',async t=>{const f=await fixture(t,true);const d=await f.client.listTools();assert.equal(d.tools.length,61);assert.equal(d.tools.find(x=>x.name==='gh_project_item_edit').annotations.readOnlyHint,false);await f.client.callTool({name:'gh_project_list',arguments:{owner:'fixture'}});const r=await f.client.callTool({name:'gh_project_item_edit',arguments:args});const v=JSON.parse(r.content[0].text);assert.equal(v.mutated,false);assert.equal(v.requiresIndependentOwnerApproval,true);assert.equal(v.status,'awaiting-operator-review');assert.deepEqual(f.calls,['gh_project_list','proposal']);await assert.rejects(f.client.callTool({name:'gh_project_view_edit',arguments:{}}));assert.deepEqual(f.calls,['gh_project_list','proposal']);});
test('unverified transport cannot establish a proposal using client arguments or approval flags',async t=>{const f=await fixture(t,false);await assert.rejects(f.client.callTool({name:'gh_project_item_edit',arguments:{...args,principal:'owner',approval:true}}));assert.deepEqual(f.calls,[]);await f.client.callTool({name:'gh_project_list',arguments:{owner:'fixture'}});assert.deepEqual(f.calls,['gh_project_list']);});

test('fixed draft creation mode exposes only proposals and retains status lock',async()=>{
 const exact={owner:'fixture',number:22,title:'Draft',body:'Body'},calls=[];
 const s=createApprovalProposalSurface({protectedTools:tools,protectedRead:async()=>({}),authenticatedSession:async()=>({}),proposalOperation:'gh_project_item_create',bridge:{request:async(_session,name,a)=>{calls.push(name);assert.deepEqual(a,exact);return{status:'awaiting-operator-review',approvalUrl:'https://approval.example.test/approval/create',expiresAt:123,mutated:false};}}});
 assert.equal(s.listTools().tools.length,61);assert.equal(s.listTools().tools.find(x=>x.name==='gh_project_item_create').annotations.readOnlyHint,false);
 await assert.rejects(s.call({name:'gh_project_item_edit',arguments:args},{}));
 const r=await s.call({name:'gh_project_item_create',arguments:exact},{});assert.equal(JSON.parse(r.content[0].text).mutated,false);assert.deepEqual(calls,['gh_project_item_create']);
 assert.throws(()=>createApprovalProposalSurface({protectedTools:tools,protectedRead:async()=>({}),authenticatedSession:async()=>({}),proposalOperation:'gh_project_delete',bridge:{request:async()=>({})}}));
});

test('two fixed proposal operations remain proposal-only with every other write locked',async()=>{const calls=[];const surface=createApprovalProposalSurface({protectedTools:tools,protectedRead:async()=>({}),authenticatedSession:async()=>({}),proposalOperations:['gh_project_item_edit','gh_project_item_create'],bridge:{request:async(_s,name)=>{calls.push(name);return{status:'awaiting-operator-review',approvalUrl:'https://approval.example.test/approval/fixture',expiresAt:123,mutated:false};}}});for(const name of ['gh_project_item_edit','gh_project_item_create']){const r=await surface.call({name,arguments:{}},{});assert.equal(JSON.parse(r.content[0].text).mutated,false);}await assert.rejects(surface.call({name:'gh_project_draft_convert',arguments:{}},{}));assert.deepEqual(calls,['gh_project_item_edit','gh_project_item_create']);assert.throws(()=>createApprovalProposalSurface({protectedTools:tools,protectedRead:async()=>({}),authenticatedSession:async()=>({}),proposalOperations:['gh_project_item_edit','gh_project_item_edit'],bridge:{request:async()=>({})}}));});
