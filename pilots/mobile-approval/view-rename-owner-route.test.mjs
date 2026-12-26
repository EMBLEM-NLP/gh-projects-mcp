import{test}from'node:test';import assert from'node:assert/strict';
import{REPOSITORY_READ_QUERY,DRAFT_READ_QUERY}from'./membership-conversion-reader.mjs';
import{createFixedViewRenameReader,createFixedViewRenamePlan,VIEW_RENAME_MUTATION}from'./view-rename-plan.mjs';
import{normalizeView}from'../../lib/view-api.mjs';
import{readProjectItems}from'../../lib/project-reads.mjs';
const target={owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repoOwner:'FIXTURE',repo:'private-canary',repositoryId:'R_PRIVATE',viewId:'PVTV_TARGET',controlViewId:'PVTV_CONTROL',viewNumber:2,oldName:'Disposable View',newName:'Renamed Disposable View'};
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}});
const record={id:'I_SOURCE',number:1,title:'Membership canary',body:'source',url:'https://github.com/FIXTURE/private-canary/issues/1',state:'OPEN',repository:{id:'R_PRIVATE'},assignees:page([]),labels:page([]),milestone:null};
const _converted={...record,id:'I_CREATED',number:2,title:'Conversion canary',body:'draft exact',url:'https://github.com/FIXTURE/private-canary/issues/2'};
const draft={id:'DI_SOURCE',title:'Conversion canary',body:'draft exact',__typename:'DraftIssue'};
const field={id:'PVTSSF_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,type:'ProjectV2SingleSelectField',options:[{id:'todo',name:'Todo',color:'GRAY',description:''}]};
const value={__typename:'ProjectV2ItemFieldSingleSelectValue',optionId:'todo',name:'Todo',color:'GRAY',field:{id:field.id,name:'Status'}};
const _newFields={[field.id]:{type:value.__typename,optionId:'todo',name:'Todo',color:'GRAY'}};
const draftRow={id:'PVTI_DRAFT',type:'DRAFT_ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:draft,fieldValues:page([value])};
const _nativeRow=r=>({id:'PVTI_'+r.id,type:'ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:{id:r.id,number:r.number,title:r.title,body:r.body,url:r.url,state:r.state,repository:{nameWithOwner:'FIXTURE/private-canary'},__typename:'Issue'},fieldValues:page([value,{__typename:'ProjectV2ItemFieldRepositoryValue'}])});
const clone=structuredClone;
function fixture(){
 const backing={items:[clone(draftRow)],records:[clone(record)],fields:[clone(field)],views:[],nativeViews:[],statusUpdates:[{id:'PSU_FIXTURE',body:'control status',status:'ON_TRACK'}],workflows:[],repoId:target.repositoryId,visibility:'PRIVATE',audit:true,external:true,calls:[],draftAssignees:[],changeOnRead:false};
 const raw=(id,name,number)=>({id,name,number,layout:'TABLE_LAYOUT',filter:'status:Todo',createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',configuration:{visibleFields:{nodes:[{id:field.id,name:field.name,dataType:field.dataType,__typename:field.type}],pageInfo:{hasNextPage:false,endCursor:null}}},sortByFields:page([]),groupByFields:page([]),verticalGroupByFields:page([])});
 backing.nativeViews=[raw(target.controlViewId,'Control View',1),raw(target.viewId,target.oldName,target.viewNumber)];
 const syncViews=()=>{backing.views=backing.nativeViews.map(normalizeView)};
 syncViews();
 const response=v=>({content:[{type:'text',text:JSON.stringify(v)}]});
 const query=async(q,args)=>{
   backing.calls.push(q===REPOSITORY_READ_QUERY?'repository':q===DRAFT_READ_QUERY?'draft':'unexpected');
   assert.match(q,/^query /); // never invoke a mutation in read adapter
   if(q===REPOSITORY_READ_QUERY){assert.deepEqual(args,{owner:target.repoOwner,repo:target.repo});return{data:{repository:{id:backing.repoId,name:target.repo,owner:{login:target.repoOwner},visibility:backing.visibility,isArchived:false,hasIssuesEnabled:true,issues:{...page(backing.records),...(backing.truncated?{pageInfo:{hasNextPage:true}}:{})},pullRequests:page([])}}};}
   assert.equal(q,DRAFT_READ_QUERY);const row=backing.items.find(x=>x.id===args.itemId);return{data:{node:{id:args.itemId,project:{id:target.projectId},isArchived:false,type:row.type,content:{...row.content,assignees:page(backing.draftAssignees)}}}};
 };
 const callRead=async(n,args)=>{
   backing.calls.push(n);
   if(n==='gh_project_snapshot'){
    return response({project:{id:target.projectId,owner:target.owner,number:target.number,visibility:'PRIVATE',closed:false,title:'Disposable',updatedAt:'2026-01-01T00:00:00Z'},items:{nodes:backing.items.map(i=>({id:i.id,type:i.type,archived:i.isArchived,content:{id:i.content.id,title:i.content.title,...(i.type!=='DRAFT_ISSUE'?{number:i.content.number,url:i.content.url,state:i.content.state}:{})},status:{optionId:'todo',name:'Todo'}})),returnedCount:backing.items.length,githubConnectionTotalCount:backing.items.length,query:null,nextCursor:null,hasNextPage:false},fields:{nodes:backing.fields,totalCount:backing.fields.length,truncated:false},views:{nodes:backing.views,totalCount:backing.views.length,truncated:false}});
   }
   if(n==='gh_project_item_list'){
    assert.equal(args.archive,'all');
    // Run actual pinned repo readProjectItems normalizer, same one registered by server-factory.
    const value=readProjectItems('organization',()=>({data:{organization:{projectV2:{id:target.projectId,updatedAt:'2026-01-01T00:00:00Z',items:page(backing.items)}}}}),{owner:target.owner,number:target.number,limit:args.pageSize,archive:args.archive});
    if(backing.badPage)value.complete=false;
    return response(value);
   }
   if(n==='gh_project_field_list')return response(backing.fields);
   if(n==='gh_project_views_list')return response(backing.views);
   if(n==='gh_status_update_list'){
    if(backing.statusPages){const index=args.cursor?1:0;return response({nodes:[backing.statusUpdates[index]],totalCount:2,hasNextPage:index===0,nextCursor:index===0?'S_NEXT':null});}
    return response({nodes:backing.statusUpdates,totalCount:backing.statusUpdates.length,hasNextPage:false,nextCursor:null});
   }
   if(n==='gh_project_workflow_list')return response({nodes:backing.workflows,totalCount:backing.workflows.length,hasNextPage:false,nextCursor:null});
   throw Error('unexpected read');
 };
 const verifyIsolation=async audit=>({verified:backing.audit,projectId:target.projectId,repositoryId:target.repositoryId,scopeFingerprint:audit.scopeFingerprint,auditId:'fixture-only',externalSideEffectsExcluded:backing.external,workflowTriggersVerified:backing.audit});
 const backend={gql(document,...flags){
 if(document===VIEW_RENAME_MUTATION){
   assert.deepEqual(flags,['-f','view='+target.viewId,'-f','title='+target.newName]);backing.mutations=(backing.mutations??0)+1;
   backing.nativeViews[1].name=target.newName;backing.nativeViews[1].updatedAt='2026-01-02T00:00:00Z';
   if(backing.collateral)backing.nativeViews[0].filter='changed';
   if(backing.incompleteAfterWrite)backing.nativeViews[1].configuration.visibleFields.pageInfo.hasNextPage=true;
   syncViews();
   if(backing.throwAck)throw Error('lost ACK');
   return {data:{updateProjectV2View:{projectV2View:{id:backing.badAck?'PVTV_WRONG':target.viewId,name:target.newName}}}};
 }
 assert.match(document,/^query ProjectViews/);assert.ok(!document.includes('visibleFields(first: 100) { totalCount'));
 const after=flags.find(x=>x.startsWith('after='));const idx=after?1:0;let node=clone(backing.nativeViews[idx]);if(idx===1&&backing.badCursor)node.id=backing.nativeViews[0].id;
 return {data:{organization:{projectV2:{id:target.projectId,url:'https://github.com/orgs/FIXTURE/projects/22',updatedAt:'2026-01-01T00:00:00Z',views:{totalCount:2,nodes:[node],pageInfo:{hasNextPage:idx===0,endCursor:idx===0?'NEXT':null}}}}}};
 }};
 const readState=createFixedViewRenameReader({target,callRead,query,verifyIsolation,backend,ownerRoot:()=> 'organization'});
 return {backing,readState,backend,syncViews};
}



import {readFileSync} from 'node:fs';
import {createOwnerCanaryHost} from './owner-canary-host.mjs';
import {createApprovalProposalSurface} from '../../lib/approval-proposal-surface.mjs';
const origin='https://fixture.example.ts.net:8444',connectorHost='127.0.0.1:8771',ownerLogin='owner@example.test',operation='gh_project_view_edit';
const tools=JSON.parse(readFileSync(new URL('../../contracts/tools.json',import.meta.url),'utf8')).tools;
const args={owner:target.owner,number:target.number,viewName:target.oldName,name:target.newName};
test('structurally valid but unaudited native view plan cannot create owner host',async()=>{
 const f=fixture(),plan=await createFixedViewRenamePlan({target,readState:f.readState});
 assert.equal((await plan.read()).before,true);
 const cfg={origin,ownerLogin,principal:'fixture-connector',audience:'fixture-view',connectorHost,connectorSecret:'X'.repeat(43),grant:'Y'.repeat(32),credentialStore:{getCredential:()=>null,commitCounter:()=>true,storeCredential:()=>false},journal:{claim:()=>true,state:()=>null,finish:()=>true},viewRenamePlan:plan,viewRenameTarget:target,viewRenameBackend:f.backend};
 assert.throws(()=>createOwnerCanaryHost(cfg),/exclusive fixed nondefault title-only/);
 assert.throws(()=>createOwnerCanaryHost({...cfg,viewRenamePlan:{...plan}}),/exclusive fixed nondefault title-only/);
 assert.equal(f.backing.mutations??0,0);
});
test('view proposal surface is explicit exclusive title shape and returns proposal only; no decision or backend registration',async()=>{
 let requests=0;const transport={};const config={protectedTools:tools,protectedRead:async()=>({content:[{type:'text',text:'read'}]}),authenticatedSession:async c=>c===transport?transport:null,bridge:{request:async(session,n,a)=>{assert.equal(session,transport);assert.equal(n,operation);assert.deepEqual(a,args);requests++;return {status:'awaiting-operator-review',approvalUrl:origin+'/approval/fixture-only',mutated:false,expiresAt:Date.now()+1000};}}};
 assert.throws(()=>createApprovalProposalSurface({...config,proposalOperation:operation}),/exclusive/);
 assert.throws(()=>createApprovalProposalSurface({...config,enableViewRename:true}),/exclusive/);
 assert.throws(()=>createApprovalProposalSurface({...config,proposalOperations:[operation,'gh_project_item_edit'],enableViewRename:true}),/exclusive/);
 assert.throws(()=>createApprovalProposalSurface({...config,proposalOperations:[operation,'gh_project_item_add'],enableViewRename:true,enableMembershipAdd:true}),/exclusive/);
 const surface=createApprovalProposalSurface({...config,proposalOperation:operation,enableViewRename:true});
 assert.equal(surface.listTools().tools.length,61);assert.match(surface.listTools().tools.find(x=>x.name===operation).description,/title-only/);
 await assert.rejects(surface.call({name:operation,arguments:args},{}));
 for(const extra of [{layout:'board'},{filter:'is:issue'},{groupBy:'Status'},{visibleFieldIds:['wrong']},{showHierarchy:true},{confirm:true}])await assert.rejects(surface.call({name:operation,arguments:{...args,...extra}},transport),/title-only/);
 for(const name of ['gh_project_item_add','gh_project_draft_edit','gh_project_item_create','gh_project_item_edit','gh_project_draft_convert','gh_project_view_create','gh_project_view_create_ordered','gh_project_view_delete','gh_project_export'])await assert.rejects(surface.call({name,arguments:{}},transport),/locked/);
 assert.equal(requests,0);
 const value=JSON.parse((await surface.call({name:operation,arguments:args},transport)).content[0].text);assert.equal(value.mutated,false);assert.equal(value.requiresIndependentOwnerApproval,true);assert.equal(requests,1);assert.equal(Object.hasOwn(surface,'decide'),false);
});
