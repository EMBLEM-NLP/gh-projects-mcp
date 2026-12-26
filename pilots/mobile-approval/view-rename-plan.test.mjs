import{test}from'node:test';import assert from'node:assert/strict';
import{REPOSITORY_READ_QUERY,DRAFT_READ_QUERY}from'./membership-conversion-reader.mjs';
import{createFixedViewRenameReader,createFixedViewRenamePlan,createFixedViewRenameWriter,VIEW_RENAME_MUTATION}from'./view-rename-plan.mjs';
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

import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
import {createApprovalDispatcher} from './approval-dispatcher.mjs';
import {openCanaryJournal} from './canary-journal.mjs';
const origin='https://fixture.invalid',rpID='fixture.invalid',principal='fixture-owner',audience='fixture-audience';
const context={principal,audience},operation='gh_project_view_edit',args={owner:target.owner,number:target.number,viewName:target.oldName,name:target.newName};
for(const mode of ['positive','wrong ack','lost ack','collateral'])test('actual dispatcher + signed fixture + durable journal: '+mode,async()=>{
 const f=fixture(),plan=await createFixedViewRenamePlan({target,readState:f.readState});
 assert.equal((await plan.read()).before,true);assert.throws(()=>plan.validate(operation,{...args,groupBy:'Status'}));
 const directory=mkdtempSync(join(tmpdir(),'view-rename-'));let journal=openCanaryJournal(directory),counter=0;
 const key=generateKeyPairSync('ed25519');
 const writer=createFixedViewRenameWriter({plan,target,backend:f.backend,delay:async()=>{}});
 const config={origin,rpID,principal,audience,now:()=>1000,ttlMs:180000,
  authenticateCaller:async x=>x==='caller'?context:null,authenticateOperator:async x=>x==='operator'?context:null,
  getCredential:async()=>({id:'fixture-credential',publicKey:key.publicKey,counter}),
  commitCounter:async(c,id,old,next)=>{if(old!==counter||next!==counter+1)return false;counter=next;return true;},
  generateAuthenticationOptions:async({challenge})=>({challenge:challenge.toString('base64url')}),
  verifyAuthenticationResponse:async({response,expectedChallenge,expectedOrigin,expectedRPID,credential})=>{
   const verified=response.challenge===expectedChallenge&&response.origin===expectedOrigin&&response.rpID===expectedRPID&&verify(null,Buffer.from(JSON.stringify([response.challenge,response.origin,response.rpID,response.counter])),credential.publicKey,Buffer.from(response.signature,'base64url'));
   return {verified,authenticationInfo:{userVerified:verified,newCounter:response.counter}};
  }};
 const create=()=>createApprovalDispatcher({origin,now:config.now,entries:[{operation,validate:plan.validate,bridge:createPlannedApprovalBridge({...config,journal,plan,writeOnce:writer})}]});
 const d=create();
 async function assertion(id){const {options}=await d.review('operator',id);const c=counter+1;return {id:'fixture-credential',type:'public-key',challenge:options.challenge,origin,rpID,counter:c,signature:sign(null,Buffer.from(JSON.stringify([options.challenge,origin,rpID,c])),key.privateKey).toString('base64url')}}
 try{
  await assert.rejects(d.request('unknown',operation,args));await assert.rejects(d.request('caller',operation,{...args,name:'wrong'}));
  let p=await d.request('caller',operation,args);
  assert.equal((await d.decide('operator',p.id,{decision:'deny'})).status,'denied');assert.equal(await journal.state(plan.intentKey),null);assert.equal(f.backing.mutations??0,0);
  p=await d.request('caller',operation,args);const bad=await assertion(p.id);bad.signature='broken';await assert.rejects(d.decide('operator',p.id,{decision:'approve',assertion:bad}));assert.equal(f.backing.mutations??0,0);
  p=await d.request('caller',operation,args);let sig=await assertion(p.id);f.backing.badCursor=true;await assert.rejects(d.decide('operator',p.id,{decision:'approve',assertion:sig}));f.backing.badCursor=false;assert.equal(f.backing.mutations??0,0);
  if(mode==='wrong ack')f.backing.badAck=true;if(mode==='lost ack')f.backing.throwAck=true;if(mode==='collateral')f.backing.collateral=true;
  p=await d.request('caller',operation,args);sig=await assertion(p.id);
  const result=await d.decide('operator',p.id,{decision:'approve',assertion:sig});
  assert.equal(result.status,mode==='positive'?'executed':'uncertain');assert.equal(f.backing.mutations,1);assert.equal(await journal.state(plan.intentKey),mode==='positive'?'verified':'uncertain');
  assert.equal((await plan.read()).after,mode!=='collateral');
  await assert.rejects(d.decide('operator',p.id,{decision:'approve',assertion:sig}));await assert.rejects(d.request('caller',operation,args));
  journal.close();journal=openCanaryJournal(directory);const restarted=create();await assert.rejects(restarted.request('caller',operation,args));assert.equal(f.backing.mutations,1);
 }finally{journal.close();rmSync(directory,{recursive:true,force:true});}
});
test('native reader rejects incomplete nested visible field, duplicate cursor/node and unmatched native catalog',async()=>{
 const f=fixture();assert.equal((await f.readState()).views.length,2);
 f.backing.nativeViews[1].configuration.visibleFields.pageInfo.hasNextPage=true;f.syncViews();await assert.rejects(f.readState(),/incomplete|unsupported/);
 f.backing.nativeViews[1].configuration.visibleFields.pageInfo.hasNextPage=false;f.syncViews();f.backing.badCursor=true;await assert.rejects(f.readState(),/duplicate/);
 f.backing.badCursor=false;f.backing.nativeViews[1].name='unexpected native-only change';await assert.rejects(f.readState(),/differs/);
});

test('status-update pages complete, preserve controls, reject duplicate update and collateral status edit',async()=>{
 const f=fixture();f.backing.statusPages=true;f.backing.statusUpdates.push({id:'PSU_PEER',body:'peer',status:'ON_TRACK'});
 assert.equal((await f.readState()).statusUpdates.length,2);
 const p=await createFixedViewRenamePlan({target,readState:f.readState});
 f.backing.nativeViews[1].name=target.newName;
 f.syncViews();assert.equal((await p.read()).after,true);
 f.backing.statusUpdates[0].body='unapproved edit';assert.equal((await p.read()).after,false);
 f.backing.statusUpdates[1].id=f.backing.statusUpdates[0].id;await assert.rejects(f.readState(),/duplicate status update/);
});

