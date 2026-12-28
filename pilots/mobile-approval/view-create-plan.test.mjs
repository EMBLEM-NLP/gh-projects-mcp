import{test}from'node:test';import{assertApprovalDeadline,mintApprovalDeadline}from'../../lib/approval-deadline.mjs';import assert from'node:assert/strict';
import{REPOSITORY_READ_QUERY,DRAFT_READ_QUERY}from'./membership-conversion-reader.mjs';
import{createFixedViewCreateReader,createFixedViewCreatePlan,createFixedViewCreateWriter,viewCreateMutation}from'./view-create-plan.mjs';
import{normalizeView}from'../../lib/view-api.mjs';
import{readProjectItems}from'../../lib/project-reads.mjs';
const target={owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repoOwner:'FIXTURE',repo:'private-canary',repositoryId:'R_PRIVATE',controlViewId:'PVTV_CONTROL',newName:'Disposable New View',visibleFieldIds:['PVTF_TEXT','PVTSSF_STATUS'],dateFieldIds:['PVTF_IMPLEMENTED','PVTF_COMPLETED'],orderedItemIds:['PVTI_DRAFT','PVTI_DRAFT2']};
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}});
const record={id:'I_SOURCE',number:1,title:'Membership canary',body:'source',url:'https://github.com/FIXTURE/private-canary/issues/1',state:'OPEN',repository:{id:'R_PRIVATE'},assignees:page([]),labels:page([]),milestone:null};
const _converted={...record,id:'I_CREATED',number:2,title:'Conversion canary',body:'draft exact',url:'https://github.com/FIXTURE/private-canary/issues/2'};
const draft={id:'DI_SOURCE',title:'Conversion canary',body:'draft exact',__typename:'DraftIssue'};
const field={id:'PVTSSF_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,type:'ProjectV2SingleSelectField',options:[{id:'todo',name:'Todo',color:'GRAY',description:''}]};
const textField={id:'PVTF_TEXT',name:'Notes',dataType:'TEXT',isIssueField:false,type:'ProjectV2Field'};
const value={__typename:'ProjectV2ItemFieldSingleSelectValue',optionId:'todo',name:'Todo',color:'GRAY',field:{id:field.id,name:'Status'}};
const _newFields={[field.id]:{type:value.__typename,optionId:'todo',name:'Todo',color:'GRAY'}};
const draftRow={id:'PVTI_DRAFT',type:'DRAFT_ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:draft,fieldValues:page([value])};
const _nativeRow=r=>({id:'PVTI_'+r.id,type:'ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:{id:r.id,number:r.number,title:r.title,body:r.body,url:r.url,state:r.state,repository:{nameWithOwner:'FIXTURE/private-canary'},__typename:'Issue'},fieldValues:page([value,{__typename:'ProjectV2ItemFieldRepositoryValue'}])});
const clone=structuredClone;
function fixture(){
 const backing={items:[clone(draftRow),{...clone(draftRow),id:'PVTI_DRAFT2',content:{...clone(draft),id:'DI_CONTROL',title:'Control draft'}}],records:[clone(record)],fields:[clone(field),clone(textField),{id:'PVTF_IMPLEMENTED',name:'Implemented',dataType:'DATE',isIssueField:false,type:'ProjectV2Field'},{id:'PVTF_COMPLETED',name:'Completed',dataType:'DATE',isIssueField:false,type:'ProjectV2Field'}],views:[],nativeViews:[],statusUpdates:[{id:'PSU_FIXTURE',body:'control status',status:'ON_TRACK'}],workflows:[],repoId:target.repositoryId,visibility:'PRIVATE',audit:true,external:true,calls:[],draftAssignees:[],changeOnRead:false};
 const raw=(id,name,number)=>({id,name,number,layout:'TABLE_LAYOUT',filter:'status:Todo',createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',configuration:{visibleFields:{nodes:[{id:field.id,name:field.name,dataType:field.dataType,__typename:field.type}],pageInfo:{hasNextPage:false,endCursor:null}}},sortByFields:page([]),groupByFields:page([]),verticalGroupByFields:page([])});
 backing.nativeViews=[raw(target.controlViewId,'Control View',1),raw('PVTV_PEER','Existing peer',2)];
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
 if(document===viewCreateMutation(target)){
   assert.deepEqual(flags,['-f','project='+target.projectId,'-f','title='+target.newName]);backing.mutations=(backing.mutations??0)+1;
   const newView=raw('PVTV_NEW',target.newName,3);newView.filter='';newView.configuration.visibleFields.nodes.unshift({id:textField.id,name:textField.name,dataType:textField.dataType,__typename:textField.type});
   if(backing.reversedFields)newView.configuration.visibleFields.nodes.reverse();
   if(backing.badSort)newView.sortByFields=page([{direction:'ASC',field:newView.configuration.visibleFields.nodes[0]}]);
   if(backing.badFields)newView.configuration.visibleFields.nodes=[];
   if(backing.badGroup)newView.groupByFields=page(newView.configuration.visibleFields.nodes);
   if(backing.badFilter)newView.filter='status:Todo';
   if(backing.badLayout)newView.layout='BOARD_LAYOUT';
   if(backing.badOrder)backing.nativeViews.unshift(newView);else backing.nativeViews.push(newView);
   if(backing.collateral)backing.nativeViews[0].filter='changed';
   if(backing.statusCollateral)backing.statusUpdates[0].body='changed';
   if(backing.dateCollateral){const a=backing.items[0].fieldValues;const date={__typename:'ProjectV2ItemFieldDateValue',date:'2026-01-01',field:{id:'PVTF_COMPLETED',name:'Completed'}};backing.items[0].fieldValues=page([...a.nodes,date]);}
   if(backing.itemOrderCollateral)backing.items.reverse();
   if(backing.incompleteAfterWrite)newView.configuration.visibleFields.pageInfo.hasNextPage=true;
   syncViews();
   if(backing.throwAck)throw Error('lost ACK');
   return {data:{createProjectV2View:{projectV2View:{id:backing.badAck?'PVTV_WRONG':'PVTV_NEW',name:target.newName,number:backing.badNumber?4:3,layout:'TABLE_LAYOUT',filter:null}}}};
 }
 assert.match(document,/^query ProjectViews/);assert.ok(!document.includes('visibleFields(first: 100) { totalCount'));
 const after=flags.find(x=>x.startsWith('after='));const idx=after?Number(after.split('=')[1]):0;
 const list=backing.nativeViews;let node=clone(list[idx]);if(idx===1&&backing.badCursor)node.id=list[0].id;
 return {data:{organization:{projectV2:{id:target.projectId,url:'https://github.com/orgs/FIXTURE/projects/22',updatedAt:'2026-01-01T00:00:00Z',views:{totalCount:list.length,nodes:[node],pageInfo:{hasNextPage:idx+1<list.length,endCursor:idx+1<list.length?String(idx+1):null}}}}}};
 }};
 backend.gqlWithApprovalDeadline=(q,flags,deadline)=>{assertApprovalDeadline(deadline);return backend.gql(q,...flags)};
 const readState=createFixedViewCreateReader({target,callRead,query,verifyIsolation,backend,ownerRoot:()=> 'organization'});
 return {backing,readState,backend,syncViews};
}


import {generateKeyPairSync,createHash,sign,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
import {createApprovalDispatcher} from './approval-dispatcher.mjs';
import {openCanaryJournal} from './canary-journal.mjs';

const op='gh_project_view_create',args={owner:target.owner,number:target.number,views:[{name:target.newName,layout:'table',visibleFieldIds:target.visibleFieldIds}]};
const origin='https://fixture.invalid',rpID='fixture.invalid',principal='fixture-owner',audience='fixture-audience',ctx={principal,audience},sha=b=>createHash('sha256').update(b).digest();
test('exact create refuses filter including empty, reordered fields, pruning, non-table, multiple views, existing name and incomplete cursor',async()=>{
 const f=fixture(),plan=await createFixedViewCreatePlan({target,readState:f.readState});assert.equal((await plan.read()).before,true);
 for(const extra of [{filter:''},{filter:'status:Todo'},{layout:'board'},{visibleFieldIds:['OTHER']},{visibleFieldIds:[...target.visibleFieldIds].reverse()}])assert.throws(()=>plan.validate(op,{...args,views:[{...args.views[0],...extra}]}));
 assert.throws(()=>plan.validate(op,{...args,pruneGhostViews:true}));assert.throws(()=>plan.validate(op,{...args,views:[...args.views,...args.views]}));
 await assert.rejects(createFixedViewCreatePlan({target:{...target,newName:'control view'},readState:f.readState}));
 f.backing.badCursor=true;await assert.rejects(plan.read());f.backing.badCursor=false;
 f.backing.audit=false;await assert.rejects(plan.read());assert.equal(f.backing.mutations??0,0);
});
for(const mode of ['verified','badAck','badNumber','throwAck','badFields','reversedFields','badSort','badGroup','badFilter','badLayout','badOrder','collateral','statusCollateral','dateCollateral','itemOrderCollateral','incompleteAfterWrite','expired-during-read'])test('actual signed WebAuthn exact create, native receipt + independent state: '+mode,async t=>{
 const f=fixture(),plan=await createFixedViewCreatePlan({target,readState:f.readState}),directory=mkdtempSync(join(tmpdir(),'view-create-signed-'));
 let journal=openCanaryJournal(directory),counter=0,now=1000;
 t.after(()=>{journal.close();rmSync(directory,{recursive:true,force:true});});
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url'),publicKey=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
 function signed(v){const clientData=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:v.options.challenge,origin,crossOrigin:false}));const c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([sha(rpID),Buffer.from([5]),c]);return{id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:clientData.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,sha(clientData)]),key.privateKey).toString('base64url')}};}
 const writerPlan={...plan,read:async()=>{const proof=await plan.read();if(mode==='expired-during-read')now+=3000;return proof;}};
 function create(){const bridge=createPlannedApprovalBridge({origin,rpID,principal,audience,plan,journal,now:()=>now,ttlMs:3000,
  authenticateCaller:async v=>v==='caller'?ctx:null,authenticateOperator:async v=>v==='owner'?ctx:null,
  getCredential:async()=>({id,publicKey,counter}),commitCounter:async(_ctx,k,old,next)=>{if(k!==id||old!==counter)return false;counter=next;return true;},
  generateAuthenticationOptions,verifyAuthenticationResponse,writeOnce:createFixedViewCreateWriter({plan:writerPlan,target,backend:f.backend,journal,delay:async()=>{}})});
  return createApprovalDispatcher({entries:[{operation:op,validate:plan.validate,bridge}],origin,now:()=>now,maxPending:1});
 }
 const disp=create();let r=await disp.request('caller',op,args);assert.equal(r.mutated,false);
 assert.equal((await disp.decide('owner',r.id,{decision:'deny'})).status,'denied');assert.equal(await journal.state(plan.intentKey),null);
 r=await disp.request('caller',op,args);let review=await disp.review('owner',r.id),expired=signed(review);now+=3000;
 await assert.rejects(disp.decide('owner',r.id,{decision:'approve',assertion:expired}));assert.equal(await journal.state(plan.intentKey),null);assert.equal(f.backing.mutations??0,0);
 r=await disp.request('caller',op,args);review=await disp.review('owner',r.id);const valid=signed(review);
 if(mode!=='verified'&&mode!=='expired-during-read')f.backing[mode]=true;
 const result=await disp.decide('owner',r.id,{decision:'approve',assertion:valid});assert.equal(result.status,mode==='verified'?'executed':'uncertain');
 assert.equal(f.backing.mutations??0,mode==='expired-during-read'?0:1);
 if(mode==='verified'){const proof=await plan.read();assert.equal(proof.after,true);assert.equal(proof.viewId,'PVTV_NEW');assert.deepEqual(f.backing.nativeViews.map(v=>v.id),['PVTV_CONTROL','PVTV_PEER','PVTV_NEW']);}
 if(mode==='expired-during-read')assert.equal((await plan.read()).before,true);
 assert.equal(await journal.state(plan.intentKey),mode==='verified'?'verified':'uncertain');await assert.rejects(disp.request('caller',op,args));
 journal.close();journal=openCanaryJournal(directory);await assert.rejects(create().request('caller',op,args));assert.equal(f.backing.mutations??0,mode==='expired-during-read'?0:1);
});

test('exact DATE identities, blank values and reviewed item ordering required before plan',async()=>{
 const f=fixture(),base=await f.readState();
 for(const [label,mutate] of [
  ['missing Implemented',x=>x.fields=x.fields.filter(f=>f.id!=='PVTF_IMPLEMENTED')],
  ['wrong Completed ID',x=>x.fields.find(f=>f.id==='PVTF_COMPLETED').id='PVTF_OTHER'],
  ['wrong DATE type',x=>x.fields.find(f=>f.id==='PVTF_COMPLETED').dataType='TEXT'],
  ['duplicate DATE name',x=>x.fields.push({...x.fields.find(f=>f.id==='PVTF_COMPLETED'),id:'PVTF_OTHER'})],
  ['populated DATE',x=>x.items[0].projectFieldValues.PVTF_COMPLETED={type:'ProjectV2ItemFieldDateValue',date:'2026-01-01'}],
  ['null-valued DATE node',x=>x.items[0].projectFieldValues.PVTF_IMPLEMENTED=null],
  ['reordered project items',x=>x.items.reverse()]
 ]){const state=clone(base);mutate(state);await assert.rejects(createFixedViewCreatePlan({target,readState:async()=>state}),undefined,label);}
});
test('writer has no generic mutation fallback and rejects late ACK or lost claim',async()=>{
 for(const mode of ['generic-only','late-ack','lost-claim']){
  const f=fixture(),plan=await createFixedViewCreatePlan({target,readState:f.readState});
  let now=1000,claimed='claimed',calls=0;
  const journal={state:async()=>claimed},deadline=mintApprovalDeadline(4000,()=>now);
  const backend={gql:f.backend.gql};
  if(mode!=='generic-only')backend.gqlWithApprovalDeadline=async(...argv)=>{
   calls++;const result=await f.backend.gqlWithApprovalDeadline(...argv);
   if(mode==='late-ack')now=4000;
   if(mode==='lost-claim')claimed='uncertain';
   return result;
  };
  if(mode==='generic-only')assert.throws(()=>createFixedViewCreateWriter({plan,target,backend,journal}),/native backend/);
  else await assert.rejects(createFixedViewCreateWriter({plan,target,backend,journal,delay:async()=>{}})(op,args,deadline));
  assert.equal(calls,mode==='generic-only'?0:1);
 }
});
