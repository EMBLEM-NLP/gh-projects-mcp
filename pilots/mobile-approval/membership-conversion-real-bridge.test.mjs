import{test}from'node:test';import assert from'node:assert/strict';
import{createMembershipConversionReader,REPOSITORY_READ_QUERY,DRAFT_READ_QUERY}from'./membership-conversion-reader.mjs';
import{createMembershipAddPlan,createDraftConversionPlan}from'./membership-conversion-plan.mjs';
import{readProjectItems}from'../../lib/project-reads.mjs';
const target={owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repoOwner:'FIXTURE',repo:'private-canary',repositoryId:'R_PRIVATE'};
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}});
const record={id:'I_SOURCE',number:1,title:'Membership canary',body:'source',url:'https://github.com/FIXTURE/private-canary/issues/1',state:'OPEN',repository:{id:'R_PRIVATE'},assignees:page([]),labels:page([]),milestone:null};
const converted={...record,id:'I_CREATED',number:2,title:'Conversion canary',body:'draft exact',url:'https://github.com/FIXTURE/private-canary/issues/2'};
const draft={id:'DI_SOURCE',title:'Conversion canary',body:'draft exact',__typename:'DraftIssue'};
const field={id:'PVTSSF_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,type:'ProjectV2SingleSelectField',options:[{id:'todo',name:'Todo',color:'GRAY',description:''}]};
const value={__typename:'ProjectV2ItemFieldSingleSelectValue',optionId:'todo',name:'Todo',color:'GRAY',field:{id:field.id,name:'Status'}};
const newFields={[field.id]:{type:value.__typename,optionId:'todo',name:'Todo',color:'GRAY'}};
const draftRow={id:'PVTI_DRAFT',type:'DRAFT_ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:draft,fieldValues:page([value])};
const nativeRow=r=>({id:'PVTI_'+r.id,type:'ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:{id:r.id,number:r.number,title:r.title,body:r.body,url:r.url,state:r.state,repository:{nameWithOwner:'FIXTURE/private-canary'},__typename:'Issue'},fieldValues:page([value,{__typename:'ProjectV2ItemFieldRepositoryValue'}])});
const clone=structuredClone;
function fixture(){
 const backing={items:[clone(draftRow)],records:[clone(record)],fields:[clone(field)],views:[],workflows:[],repoId:target.repositoryId,visibility:'PRIVATE',audit:true,external:true,calls:[],draftAssignees:[],changeOnRead:false};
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
   if(n==='gh_project_workflow_list')return response({nodes:backing.workflows,totalCount:backing.workflows.length,hasNextPage:false,nextCursor:null});
   throw Error('unexpected read');
 };
 const verifyIsolation=async audit=>({verified:backing.audit,projectId:target.projectId,repositoryId:target.repositoryId,scopeFingerprint:audit.scopeFingerprint,auditId:'fixture-only',externalSideEffectsExcluded:backing.external,workflowTriggersVerified:backing.audit});
 const readState=createMembershipConversionReader({target,callRead,query,verifyIsolation});
 return {backing,readState};
}
const add=f=>createMembershipAddPlan({target:{...target,contentId:record.id,kind:'ISSUE',contentNumber:1,expectedProjectFieldValues:newFields},readState:f.readState});
const conv=f=>createDraftConversionPlan({target:{...target,itemId:draftRow.id,draftId:draft.id,title:draft.title,body:draft.body},readState:f.readState});
const _encode=v=>({content:[{type:'text',text:JSON.stringify(v)}]});

import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
import {createApprovalDispatcher} from './approval-dispatcher.mjs';
import {openCanaryJournal} from './canary-journal.mjs';
import {createFixedMembershipConversionWriter,MEMBERSHIP_MUTATION,CONVERSION_MUTATION} from './membership-conversion-writer.mjs';
const origin='https://fixture.invalid',rpID='fixture.invalid',principal='fixture-owner',audience='fixture-audience';
const context={principal,audience};
for(const kind of ['membership','conversion','lost-conversion-ack'])test('read-only fixture composition via actual dispatcher and durable claim: '+kind,async()=>{
 const f=fixture(),isAdd=kind==='membership',plan=await (isAdd?add(f):conv(f));
 const fixedTarget=isAdd?{...target,contentId:record.id}:{...target,itemId:draftRow.id};
 const args=isAdd?{owner:target.owner,number:target.number,url:record.url}:{itemId:draftRow.id,repoOwner:target.repoOwner,repo:target.repo};
 const directory=mkdtempSync(join(tmpdir(),'membership-signed-fixture-'));let journal=openCanaryJournal(directory),counter=0,calls=0;
 const key=generateKeyPairSync('ed25519');
 const backend={gql:async(q,...flags)=>{
  assert.equal(await journal.state(plan.intentKey),'claimed','backend must never run before durable claim');
  calls++;
  if(isAdd){assert.equal(q,MEMBERSHIP_MUTATION);assert.deepEqual(flags,['-f','project='+target.projectId,'-f','content='+record.id]);f.backing.items.push(nativeRow(record));return {data:{addProjectV2ItemById:{item:{id:'PVTI_I_SOURCE'}}}};}
  assert.equal(q,CONVERSION_MUTATION);assert.deepEqual(flags,['-f','item='+draftRow.id,'-f','repository='+target.repositoryId]);f.backing.items[0]={...nativeRow(converted),id:draftRow.id};f.backing.records.push(converted);
  if(kind==='lost-conversion-ack')throw Error('fixture transport acknowledgement lost after one mutation');
  return {data:{convertProjectV2DraftIssueItemToIssue:{item:{id:draftRow.id,content:{number:2,url:converted.url}}}}};
 }};
 function create(){
  const bridge=createPlannedApprovalBridge({origin,rpID,principal,audience,plan,journal,enableOfflineConversion:!isAdd,now:()=>1000,
   authenticateCaller:async x=>x==='caller'?context:null,authenticateOperator:async x=>x==='operator'?context:null,
   getCredential:async()=>({id:'fixture-credential',publicKey:key.publicKey,counter}),
   commitCounter:async(c,id,old,next)=>{if(id!=='fixture-credential'||old!==counter||next!==counter+1)return false;counter=next;return true;},
   generateAuthenticationOptions:async({challenge})=>({challenge:challenge.toString('base64url')}),
   // Fixture signature proof exercises real bridge/gate. Not native iPhone attestation.
   verifyAuthenticationResponse:async({response,expectedChallenge,expectedOrigin,expectedRPID,credential})=>{
    const verified=response.challenge===expectedChallenge&&response.origin===expectedOrigin&&response.rpID===expectedRPID&&verify(null,Buffer.from(JSON.stringify([response.challenge,response.origin,response.rpID,response.counter])),credential.publicKey,Buffer.from(response.signature,'base64url'));
    return{verified,authenticationInfo:{userVerified:verified,newCounter:response.counter}};
   },
   writeOnce:createFixedMembershipConversionWriter({plan,target:fixedTarget,backend})});
  return createApprovalDispatcher({entries:[{operation:plan.operation,validate:plan.validate,bridge}],origin,now:()=>1000});
 }
 async function assertion(dispatcher,id){const {options}=await dispatcher.review('operator',id),c=counter+1;
  return {id:'fixture-credential',type:'public-key',challenge:options.challenge,origin,rpID,counter:c,signature:sign(null,Buffer.from(JSON.stringify([options.challenge,origin,rpID,c])),key.privateKey).toString('base64url')};
 }
 try{
  const dispatcher=create(),r=await dispatcher.request('caller',plan.operation,args);
  assert.equal(r.mutated,false);assert.equal(calls,0);
  assert.equal((await dispatcher.decide('operator',r.id,{decision:'deny'})).status,'denied');assert.equal(await journal.state(plan.intentKey),null);
  assert.equal(calls,0);assert.equal((await plan.read()).before,true);
  await assert.rejects(dispatcher.request('caller',plan.operation,{...args,unexpected:true}));
  await assert.rejects(dispatcher.request('stranger',plan.operation,args));
  const approve=await dispatcher.request('caller',plan.operation,args),sig=await assertion(dispatcher,approve.id);
  assert.equal((await dispatcher.decide('operator',approve.id,{decision:'approve',assertion:sig})).status,kind==='lost-conversion-ack'?'uncertain':'executed');
  assert.equal(calls,1);assert.equal((await plan.read()).after,true);
  assert.equal(await journal.state(plan.intentKey),kind==='lost-conversion-ack'?'uncertain':'verified');
  await assert.rejects(dispatcher.decide('operator',approve.id,{decision:'approve',assertion:sig}));
  await assert.rejects(dispatcher.request('caller',plan.operation,args));assert.equal(calls,1);
  journal.close();journal=openCanaryJournal(directory);
  const restarted=create();await assert.rejects(restarted.request('caller',plan.operation,args));assert.equal(calls,1);
 }finally{journal.close();rmSync(directory,{recursive:true,force:true});}
});
