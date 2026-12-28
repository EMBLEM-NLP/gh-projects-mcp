import test from 'node:test';import assert from 'node:assert/strict';
import {generateKeyPairSync,createPublicKey,sign,verify,createHash,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';import vm from 'node:vm';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Readable} from 'node:stream';import {encodeCBOR} from '@levischuck/tiny-cbor';import {createOwnerCanaryHost} from './owner-canary-host.mjs';
import {readProjectItemFieldValues,readProjectItems} from '../../lib/project-reads.mjs';
import {GhCliBackend,GitHubApiBackend} from '../../lib/github-backend.mjs';
import {createAuditedDatePlan,createDateReadback,validGregorianDate,DATE_MUTATION} from './audited-date-plan.mjs';
import {createExclusiveDateOwnerEntry} from './date-owner-mode.mjs';import {createFixedOwnerPlanRegistry} from './fixed-owner-plan-registry.mjs';import {createStatusApprovalBridge} from './bridge-canary.mjs';import {createApprovalDispatcher} from './approval-dispatcher.mjs';
import {openCanaryJournal} from './canary-journal.mjs';import {openCredentialStore} from './credential-store.mjs';
const t={owner:'FIXTURE',number:22,projectId:'PVT_DATE',itemId:'PVTI_TARGET',itemType:'ISSUE',contentId:'I_TARGET',title:'Completed canary',controlItemId:'PVTI_CONTROL',controlType:'ISSUE',controlContentId:'I_CONTROL',controlTitle:'Control issue',dateFieldId:'PVTF_IMPLEMENTED',dateFieldName:'Implemented',controlDateFieldId:'PVTF_COMPLETED',controlDateFieldName:'Completed',statusFieldId:'PVTF_STATUS',doneOptionId:'option-done',date:'2026-12-25'};
const args={owner:t.owner,number:t.number,projectId:t.projectId,itemId:t.itemId,fieldId:t.dateFieldId,valueType:'date',value:t.date};
const context={principal:'fixture-owner',audience:'date-fixture'},origin='https://fixture.invalid',rpID='fixture.invalid',credentialId='Zml4dHVyZQ';
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}}),clone=structuredClone;
const makeCatalog=t=>[{id:t.dateFieldId,name:t.dateFieldName,dataType:'DATE',isIssueField:false,type:'ProjectV2Field'},{id:t.controlDateFieldId,name:t.controlDateFieldName,dataType:'DATE',isIssueField:false,type:'ProjectV2Field'},{id:t.statusFieldId,name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,type:'ProjectV2SingleSelectField',options:[{id:t.doneOptionId,name:'Done',color:'GREEN',description:''},{id:'todo',name:'Todo',color:'GRAY',description:''}]},{id:'PVTF_TITLE',name:'Title',dataType:'TITLE',isIssueField:false,type:'ProjectV2Field'}];
const date=(fieldId,name,value)=>({__typename:'ProjectV2ItemFieldDateValue',date:value,field:{id:fieldId,name}});
const title=v=>({__typename:'ProjectV2ItemFieldTextValue',text:v,field:{id:'PVTF_TITLE',name:'Title'}});
const views=[{id:'PVTV_DEFAULT',name:'View 1',layout:'TABLE_LAYOUT',visibleFields:[]}];
const metaR=(id,number,title)=>({id,number,title,url:'https://github.com/FIXTURE/repo/issues/'+number,state:'closed',stateReason:'completed',labels:[],assignees:[],type:null,milestone:null,parent:null,subIssuesSummary:{total:0},subIssues:page([]),blockedBy:page([]),blocking:page([]),dependencyStatus:{blockedBy:{availability:'complete'},blocking:{availability:'complete'}},unavailable:[]});
const makeRow=(id,contentId,number,name,values)=>({id,type:'ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:{__typename:'Issue',id:contentId,number,title:name,body:'Exact body '+number,url:'https://github.com/FIXTURE/repo/issues/'+number,state:'CLOSED',repository:{nameWithOwner:'FIXTURE/repo'}},fieldValues:page(values)});
function fixture(target=t){
 const t=target,catalog=makeCatalog(t);const status=(optionId,name,color)=>({__typename:'ProjectV2ItemFieldSingleSelectValue',optionId,name,color,field:{id:t.statusFieldId,name:'Status'}});
 const state={projectUpdatedAt:'2026-01-01T00:00:00Z',catalog:clone(catalog),views:clone(views),issues:[metaR(t.contentId,1,t.title),metaR(t.controlContentId,2,t.controlTitle)],items:[
  makeRow(t.itemId,t.contentId,1,t.title,[title(t.title),status(t.doneOptionId,'Done','GREEN'),date(t.controlDateFieldId,t.controlDateFieldName,'2026-12-24'),{__typename:'ProjectV2ItemFieldRepositoryValue'}]),
  makeRow(t.controlItemId,t.controlContentId,2,t.controlTitle,[title(t.controlTitle),status(t.doneOptionId,'Done','GREEN'),date(t.dateFieldId,t.dateFieldName,'2026-12-20'),date(t.controlDateFieldId,t.controlDateFieldName,'2026-12-21'),{__typename:'ProjectV2ItemFieldRepositoryValue'}])]};
 let writes=0,mode='none',drift='',audit=true,seenContinuations=0;const calls=[];
 const response=v=>({content:[{type:'text',text:JSON.stringify(v)}]});
 const board=()=>({id:t.projectId,updatedAt:state.projectUpdatedAt});
 const callRead=async(n,a)=>{
  calls.push({n,a});
  if(n==='gh_project_snapshot')return response({project:{id:t.projectId,owner:t.owner,number:t.number,visibility:'PRIVATE',closed:false,updatedAt:state.projectUpdatedAt},items:{nodes:state.items.map(i=>({id:i.id,type:i.type,archived:false,content:{id:i.content.id,title:i.content.title},status:{name:'Done',optionId:t.doneOptionId}})),returnedCount:state.items.length,githubConnectionTotalCount:state.items.length,hasNextPage:false,nextCursor:null},fields:{nodes:state.catalog,totalCount:state.catalog.length,truncated:false},views:{nodes:state.views,totalCount:state.views.length,truncated:false}});
  if(n==='gh_project_field_list')return response(state.catalog);
  if(n==='gh_project_views_list')return response(state.views);
  if(n==='gh_project_item_scope')return response({...a,isIssueField:drift==='issuefield'});
  if(n==='gh_issue_inspect')return response(state.issues.find(x=>x.number===a.number));
  if(n==='gh_project_item_list'&&a.itemId){
   if(a.fieldValuesContinuation){seenContinuations++;if(drift==='timestamp')state.items.find(i=>i.id===a.itemId).updatedAt='2026-02-01T00:00:00Z';}
   const actual=readProjectItemFieldValues('organization',(_doc,vars)=>{
    const row=clone(state.items.find(x=>x.id===vars.item)),full=row.fieldValues.nodes,offset=vars.after?Number(vars.after):0,end=Math.min(full.length,offset+vars.first);row.project={id:t.projectId};row.fieldValues={totalCount:full.length,nodes:full.slice(offset,end),pageInfo:{hasNextPage:end<full.length,endCursor:end<full.length?String(end):null}};
    return {data:{organization:{projectV2:board()},node:row}};
   },a);
   if(a.fieldValuesContinuation&&drift==='count')actual.fieldValuesPage.seenCount++;
   if(a.fieldValuesContinuation&&drift==='cursor')actual.fieldValuesPage.continuation=a.fieldValuesContinuation;
   return response(actual);
  }
  if(n==='gh_project_item_list'){
   return response(readProjectItems('organization',()=>({data:{organization:{projectV2:{...board(),items:page(clone(state.items))}}}}),{owner:t.owner,number:t.number,limit:a.pageSize,archive:a.archive}));
  }
  throw Error('unexpected read '+n);
 };
 const backend={gql(doc,...flags){assert.equal(doc,DATE_MUTATION);assert.deepEqual(flags,['-f','project='+t.projectId,'-f','item='+t.itemId,'-f','field='+t.dateFieldId,'-f','date='+t.date]);writes++;
  const row=state.items[0];row.fieldValues.nodes.push(date(t.dateFieldId,t.dateFieldName,t.date));row.fieldValues=page(row.fieldValues.nodes);row.updatedAt='2026-12-25T20:00:00Z';state.projectUpdatedAt=row.updatedAt;
  if(mode==='controlField')row.fieldValues.nodes.find(x=>x.field?.id===t.controlDateFieldId).date='2026-12-19';
  if(mode==='controlItem')state.items[1].fieldValues.nodes.find(x=>x.field?.id===t.dateFieldId).date='2026-12-19';
  if(mode==='controlIssue')state.issues[1].labels.push('unexpected');
  if(mode==='lost')throw Error('fixture lost acknowledgement');
  return {data:{updateProjectV2ItemFieldValue:{projectV2Item:{id:mode==='wrongAck'?t.controlItemId:t.itemId}}}};
 }};
 return {state,backend,callRead,calls,get writes(){return writes},get seenContinuations(){return seenContinuations},set mode(v){mode=v},set drift(v){drift=v},set audit(v){audit=v},verifyIsolation:async({scopeFingerprint})=>({verified:audit,scopeFingerprint,owner:t.owner,number:t.number,projectId:t.projectId,itemId:t.itemId,fieldId:t.dateFieldId,operation:'gh_project_item_edit',value:t.date,workflowTriggersVerified:audit,externalSideEffectsExcluded:audit,auditId:'a'.repeat(64),expiresAt:99999999})};
}
async function setup(testContext,f=fixture(),expiry='none'){
 const dir=mkdtempSync(join(tmpdir(),'date-native-'));const durable=openCanaryJournal(dir),cred=openCredentialStore(dir);let now=1000,claimed=false;
 const journal={state:k=>durable.state(k),claim:async k=>{const ok=await durable.claim(k);if(ok){claimed=true;if(expiry==='atClaim')now+=101;}return ok;},finish:(k,s)=>durable.finish(k,s)};
 const key=generateKeyPairSync('ed25519'),encoded=key.publicKey.export({type:'spki',format:'der'});await cred.storeCredential(context,{id:credentialId,publicKey:new Uint8Array(encoded),counter:0,transports:[]});
 const result=await createAuditedDatePlan({target:t,callRead:async(n,a)=>{if(claimed&&expiry==='duringRead'&&n==='gh_project_snapshot')now=1101;return f.callRead(n,a);},verifyIsolation:f.verifyIsolation,backend:f.backend,journal,now:()=>now,fieldPageSize:2}),plan=result.datePlan;
 const config={datePlan:plan,writeOnce:result.writeOnce,origin,rpID,principal:context.principal,audience:context.audience,journal,authenticateCaller:async x=>x==='caller'?context:null,authenticateOperator:async x=>x==='operator'?context:null,getCredential:cred.getCredential,commitCounter:cred.commitCounter,generateAuthenticationOptions:async({challenge})=>({challenge:challenge.toString('base64url')}),verifyAuthenticationResponse:async({response,expectedChallenge,expectedOrigin,expectedRPID,credential})=>{const verified=response.challenge===expectedChallenge&&response.origin===expectedOrigin&&response.rpID===expectedRPID&&verify(null,Buffer.from(JSON.stringify([response.challenge,response.origin,response.rpID,response.counter])),createPublicKey({key:Buffer.from(credential.publicKey),type:'spki',format:'der'}),Buffer.from(response.signature,'base64url'));return {verified,authenticationInfo:{userVerified:verified,newCounter:response.counter}};},now:()=>now,ttlMs:100};
 const entry=createExclusiveDateOwnerEntry(config),dispatcher=()=>createApprovalDispatcher({entries:[entry],origin,now:()=>now,maxPending:1});
 const bridge=dispatcher();
 async function assertion(b,id){const {options}=await b.review('operator',id);const counter=(await cred.getCredential(context)).counter+1;return{id:credentialId,type:'public-key',challenge:options.challenge,origin,rpID,counter,signature:sign(null,Buffer.from(JSON.stringify([options.challenge,origin,rpID,counter])),key.privateKey).toString('base64url')};}
 testContext.after(()=>{durable.close();cred.close();rmSync(dir,{recursive:true,force:true});});
 return {f,plan,entry,bridge,dispatcher,assertion,journal,config,expire(){now+=101;},dir};
}
test('valid Gregorian dates including leap years, rejects rollover, invalid year/time',()=>{for(const d of ['2024-02-29','2000-02-29','0001-01-01','9999-12-31'])assert.equal(validGregorianDate(d),true);for(const d of ['2026-02-29','1900-02-29','0000-01-01','2026-01-32','2026-13-01','2026-2-04','2026-12-25T00:00:00Z',''])assert.equal(validGregorianDate(d),false);});
test('actual continuation reader, exact branded DATE approval; control field and item preserved, durable replay refusal',async tt=>{
 const x=await setup(tt),{f,bridge}=x;assert.ok(f.seenContinuations>0);const controls=clone(f.state.items[1]),oldDate=clone(f.state.items[0].fieldValues.nodes.find(v=>v.field?.id===t.controlDateFieldId));
 assert.throws(()=>createExclusiveDateOwnerEntry({...x.config,datePlan:{...x.plan}}),/binding/);
 await assert.rejects(bridge.request('caller','gh_project_item_edit',{...args,valueType:'single_select',value:'Todo'}));
 await assert.rejects(bridge.request('caller','gh_project_item_edit',{...args,clear:true}));
 const r=await bridge.request('caller','gh_project_item_edit',args),sig=await x.assertion(bridge,r.id);assert.equal(f.writes,0);
 assert.equal((await bridge.decide('operator',r.id,{decision:'approve',assertion:sig})).status,'executed');assert.equal(f.writes,1);assert.deepEqual(f.state.items[1],controls);assert.deepEqual(f.state.items[0].fieldValues.nodes.find(v=>v.field?.id===t.controlDateFieldId),oldDate);assert.equal(await x.journal.state(x.plan.intentKey),'verified');
 await assert.rejects(bridge.decide('operator',r.id,{decision:'approve',assertion:sig}));await assert.rejects(x.dispatcher().request('caller','gh_project_item_edit',args));assert.equal(f.writes,1);
});
test('denied, expired, wrong caller/args never invoke',async tt=>{const x=await setup(tt);await assert.rejects(x.bridge.request('intruder','gh_project_item_edit',args));await assert.rejects(x.bridge.request('caller','gh_project_item_edit',{...args,value:'2026-12-26'}));const a=await x.bridge.request('caller','gh_project_item_edit',args);assert.equal((await x.bridge.decide('operator',a.id,{decision:'deny'})).status,'denied');const b=await x.bridge.request('caller','gh_project_item_edit',args),s=await x.assertion(x.bridge,b.id);x.expire();await assert.rejects(x.bridge.decide('operator',b.id,{decision:'approve',assertion:s}));assert.equal(x.f.writes,0);});
test('approval expires after journal claim, zero native calls and uncertain durable intent',async tt=>{const x=await setup(tt,fixture(),'atClaim');const r=await x.bridge.request('caller','gh_project_item_edit',args);assert.equal((await x.bridge.decide('operator',r.id,{decision:'approve',assertion:await x.assertion(x.bridge,r.id)})).status,'uncertain');assert.equal(x.f.writes,0);assert.equal(await x.journal.state(x.plan.intentKey),'uncertain');});
for(const mode of ['lost','wrongAck','controlField','controlItem','controlIssue'])test(mode+' is uncertain and never retries',async tt=>{const x=await setup(tt);x.f.mode=mode;const r=await x.bridge.request('caller','gh_project_item_edit',args);assert.equal((await x.bridge.decide('operator',r.id,{decision:'approve',assertion:await x.assertion(x.bridge,r.id)})).status,'uncertain');assert.equal(x.f.writes,1);assert.equal(await x.journal.state(x.plan.intentKey),'uncertain');await assert.rejects(x.dispatcher().request('caller','gh_project_item_edit',args));assert.equal(x.f.writes,1);});
for(const drift of ['timestamp','count','cursor','issuefield'])test(drift+' rejects incomplete or drifted page/scope before proposal',async()=>{const f=fixture();f.drift=drift;await assert.rejects(createDateReadback({target:t,callRead:f.callRead,verifyIsolation:f.verifyIsolation,fieldPageSize:2})());assert.equal(f.writes,0);});
test('audit unavailable, nonblank DATE and non-Done item never qualify',async()=>{const f=fixture(),journal={state:async()=>null,claim:async()=>true,finish:async()=>true};f.audit=false;await assert.rejects(createAuditedDatePlan({target:t,callRead:f.callRead,verifyIsolation:f.verifyIsolation,backend:f.backend,journal,now:()=>1000,fieldPageSize:2}),/audit/);f.audit=true;f.state.items[0].fieldValues.nodes.push(date(t.dateFieldId,t.dateFieldName,'2026-12-24'));f.state.items[0].fieldValues=page(f.state.items[0].fieldValues.nodes);await assert.rejects(createAuditedDatePlan({target:t,callRead:f.callRead,verifyIsolation:f.verifyIsolation,backend:f.backend,journal,now:()=>1000,fieldPageSize:2}),/blank/);f.state.items[0].fieldValues.nodes.find(v=>v.field?.id===t.statusFieldId).optionId='todo';await assert.rejects(createAuditedDatePlan({target:t,callRead:f.callRead,verifyIsolation:f.verifyIsolation,backend:f.backend,journal,now:()=>1000,fieldPageSize:2}),/Done/);assert.equal(f.writes,0);});

test('original approval expires during post-claim independent read, native call never starts',async tt=>{const x=await setup(tt,fixture(),'duringRead');const r=await x.bridge.request('caller','gh_project_item_edit',args);assert.equal((await x.bridge.decide('operator',r.id,{decision:'approve',assertion:await x.assertion(x.bridge,r.id)})).status,'uncertain');assert.equal(x.f.writes,0);assert.equal(await x.journal.state(x.plan.intentKey),'uncertain');});
test('Completed DATE variant validates independently with Implemented control; wrong date name rejects',async()=>{
 const f=fixture(),target={...t,dateFieldId:t.controlDateFieldId,dateFieldName:'Completed',controlDateFieldId:t.dateFieldId,controlDateFieldName:'Implemented'};
 const row=f.state.items[0];row.fieldValues=page([...row.fieldValues.nodes.filter(x=>x.field?.id!==target.dateFieldId),date(target.controlDateFieldId,'Implemented','2026-12-24')]);
 const verifyIsolation=async({scopeFingerprint})=>({verified:true,scopeFingerprint,owner:target.owner,number:target.number,projectId:target.projectId,itemId:target.itemId,fieldId:target.dateFieldId,operation:'gh_project_item_edit',value:target.date,workflowTriggersVerified:true,externalSideEffectsExcluded:true,auditId:'a'.repeat(64),expiresAt:99999999});
 const x=await createAuditedDatePlan({target,callRead:f.callRead,verifyIsolation,backend:{gql:async()=>{throw Error('no write');}},journal:{state:async()=>null,claim:async()=>true,finish:async()=>true},now:()=>1000,fieldPageSize:2});
 assert.equal(x.datePlan.display.dateFieldName,'Completed');assert.equal((await x.datePlan.read()).before,true);
 await assert.rejects(createAuditedDatePlan({target:{...target,dateFieldName:'Other'},callRead:f.callRead,verifyIsolation,backend:f.backend,journal:{state:async()=>null,claim:async()=>true,finish:async()=>true},now:()=>1000,fieldPageSize:2}));
});

for(const backendKind of ['gh-cli','github-api'])test('exact signed DATE plan through actual '+backendKind+' transport using fixture-only request boundary',async tt=>{
 const f=fixture(),native=f.backend.gql;let transportCalls=0;
 const flags=['-f','project='+t.projectId,'-f','item='+t.itemId,'-f','field='+t.dateFieldId,'-f','date='+t.date];
 if(backendKind==='gh-cli'){
  f.backend=new GhCliBackend({spawn:(command,argv)=>{
   assert.equal(command,'gh');assert.deepEqual(argv,['api','graphql','-f','query='+DATE_MUTATION,...flags]);transportCalls++;
   return {status:0,stdout:JSON.stringify(native(DATE_MUTATION,...flags)),stderr:''};
  }});
 }else{
  f.backend=new GitHubApiBackend({token:'synthetic-fixture-only',request:r=>{
   assert.equal(r.method,'POST');assert.equal(r.url,'https://api.github.com/graphql');
   assert.deepEqual(r.body,{query:DATE_MUTATION,variables:{project:t.projectId,item:t.itemId,field:t.dateFieldId,date:t.date}});transportCalls++;
   return native(DATE_MUTATION,...flags);
  }});
 }
 const x=await setup(tt,f),r=await x.bridge.request('caller','gh_project_item_edit',args);
 assert.equal(transportCalls,0);
 const result=await x.bridge.decide('operator',r.id,{decision:'approve',assertion:await x.assertion(x.bridge,r.id)});
 assert.equal(result.status,'executed');assert.equal(transportCalls,1);assert.equal(f.writes,1);
 assert.equal(await x.journal.state(x.plan.intentKey),'verified');
 await assert.rejects(x.dispatcher().request('caller','gh_project_item_edit',args));assert.equal(transportCalls,1);
});

function withSharedStatus(x){
 const target={owner:'FIXTURE',projectId:'PVT_STATUS',itemId:'PVTI_STATUS',fieldId:'PVTF_STATUS',from:'TODO',to:'IN_PROGRESS'};
 const expected={projectId:target.projectId,itemId:target.itemId,fieldId:target.fieldId,valueType:'single_select',value:target.to};
 let current=target.from,writes=0,reads=0;
 const bridge=createStatusApprovalBridge({...x.config,target,readCurrent:async()=>{
  reads++;return {owner:target.owner,projectId:target.projectId,itemId:target.itemId,fieldId:target.fieldId,valueType:'single_select',optionIds:[target.from,target.to],value:current};
 },writeOnce:async(n,a)=>{assert.equal(n,'gh_project_item_edit');assert.deepEqual(a,expected);writes++;current=a.value;return {ok:true,itemId:target.itemId};}});
 const entry=Object.freeze({operation:'gh_project_item_edit',validate(n,a){if(n!=='gh_project_item_edit')throw Error('scope');assert.deepEqual(a,expected);return expected;},bridge});
 const plans=[{entry,expectedArguments:expected},{entry:x.entry,expectedArguments:args}];
 const create=()=>createFixedOwnerPlanRegistry({plans,origin,now:x.config.now,maxTtlMs:100});
 return {expected,entry,plans,create,get current(){return current},get writes(){return writes},get reads(){return reads}};
}
test('same operation registry: real DATE and status bridge, shared durable credential/journal, exactly one pending, independent signed mutations',async tt=>{
 const x=await setup(tt),s=withSharedStatus(x),d=s.create(),op='gh_project_item_edit';
 assert.deepEqual(d.operations,[op]);
 assert.throws(()=>createFixedOwnerPlanRegistry({plans:[...s.plans,s.plans[0]],origin,now:x.config.now,maxTtlMs:100}),/ambiguous/);
 const baselineDateReads=x.f.calls.length;
 await assert.rejects(d.request('caller',op,{...args,fieldId:s.expected.fieldId}),/unregistered/);
 await assert.rejects(d.request('caller',op,{...args,approvalRecorded:true}),/unregistered/);
 assert.equal(x.f.calls.length,baselineDateReads);assert.equal(s.reads,0);
 await assert.rejects(d.request('intruder',op,s.expected));assert.equal(s.writes,0);
 const first=await d.request('caller',op,s.expected);
 assert.equal((await d.review('operator',first.id)).id,first.id);
 await assert.rejects(d.request('caller',op,args),/pending limit/);
 const old=await x.assertion(d,first.id);
 assert.equal((await d.decide('operator',first.id,{decision:'approve',assertion:old})).status,'executed');
 assert.equal(s.writes,1);assert.equal(s.current,'IN_PROGRESS');assert.equal(x.f.writes,0);
 const second=await d.request('caller',op,args);
 await assert.rejects(d.decide('operator',second.id,{decision:'approve',assertion:old}));
 assert.equal(x.f.writes,0);
 const fresh=await d.request('caller',op,args);
 assert.equal((await d.decide('operator',fresh.id,{decision:'approve',assertion:await x.assertion(d,fresh.id)})).status,'executed');
 assert.equal(x.f.writes,1);assert.equal(s.writes,1);assert.equal(await x.journal.state(x.plan.intentKey),'verified');
 assert.equal((await x.config.getCredential(context)).counter,2);
 await assert.rejects(s.create().request('caller',op,s.expected));await assert.rejects(s.create().request('caller',op,args));
 assert.equal(x.f.writes,1);assert.equal(s.writes,1);
});
test('immutable registry snapshots, denied and expired date unblock status, no mutation on invalid auth',async tt=>{
 const x=await setup(tt),s=withSharedStatus(x),op='gh_project_item_edit',fixed=structuredClone(s.expected);
 const configured=[{entry:s.entry,expectedArguments:fixed},{entry:x.entry,expectedArguments:args}];
 const d=createFixedOwnerPlanRegistry({plans:configured,origin,now:x.config.now,maxTtlMs:100});
 fixed.value='OTHER';configured.length=0;
 await assert.rejects(d.request('caller',op,fixed),/unregistered/);
 let dateReview=await d.request('caller',op,args);
 await assert.rejects(d.decide('intruder',dateReview.id,{decision:'deny'}));
 await assert.rejects(d.request('caller',op,s.expected),/pending limit/);
 assert.equal((await d.decide('operator',dateReview.id,{decision:'deny'})).status,'denied');
 dateReview=await d.request('caller',op,args);const stale=await x.assertion(d,dateReview.id);x.expire();
 await assert.rejects(d.decide('operator',dateReview.id,{decision:'approve',assertion:stale}));
 const status=await d.request('caller',op,s.expected);
 assert.equal((await d.decide('operator',status.id,{decision:'approve',assertion:await x.assertion(d,status.id)})).status,'executed');
 assert.equal(x.f.writes,0);assert.equal(s.writes,1);assert.equal(await x.journal.state(x.plan.intentKey),null);
});
test('uncertain DATE receipt never retries, distinct status route remains separate and requires its own signed decision',async tt=>{
 const x=await setup(tt),s=withSharedStatus(x),d=s.create(),op='gh_project_item_edit';x.f.mode='lost';
 const pending=await d.request('caller',op,args);
 assert.equal((await d.decide('operator',pending.id,{decision:'approve',assertion:await x.assertion(d,pending.id)})).status,'uncertain');
 assert.equal(await x.journal.state(x.plan.intentKey),'uncertain');assert.equal(x.f.writes,1);
 await assert.rejects(d.request('caller',op,args));await assert.rejects(s.create().request('caller',op,args));
 const status=await d.request('caller',op,s.expected);assert.equal(s.writes,0);
 assert.equal((await d.decide('operator',status.id,{decision:'approve',assertion:await x.assertion(d,status.id)})).status,'executed');
 assert.equal(x.f.writes,1);assert.equal(s.writes,1);
});
test('fixed registry rejects normalization disagreement or unsafe action object before bridge invocation',()=>{
 let calls=0;const bridge={request:async()=>{calls++;},review:async()=>{},decide:async()=>{}};
 const entry={operation:'gh_project_item_edit',validate:(_n,a)=>({...a,extra:'changed'}),bridge};
 assert.throws(()=>createFixedOwnerPlanRegistry({plans:[{entry,expectedArguments:{a:1}}],origin}),/normalization/);
 const valid={...entry,validate:(_n,a)=>a};
 assert.throws(()=>createFixedOwnerPlanRegistry({plans:[{entry:valid,expectedArguments:JSON.parse('{"__proto__":1}')}],origin}),/invalid JSON keys/);
 assert.throws(()=>createFixedOwnerPlanRegistry({plans:[{entry:valid,expectedArguments:{get a(){throw Error('must not run')}}}],origin}),/invalid JSON property/);
 assert.equal(calls,0);
});

test('concurrent requests for distinct same-name plans never produce two pending reviews',async tt=>{
 const x=await setup(tt),s=withSharedStatus(x),d=s.create(),op='gh_project_item_edit';
 const results=await Promise.allSettled([d.request('caller',op,args),d.request('caller',op,s.expected)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.match(results.find(r=>r.status==='rejected').reason.message,/pending limit/);
 const review=results.find(r=>r.status==='fulfilled').value;
 assert.equal((await d.decide('operator',review.id,{decision:'deny'})).status,'denied');
 assert.equal(x.f.writes,0);assert.equal(s.writes,0);
});

test('unknown proposal receipt or throw quarantines strict session durably, no distinct later action or restart bypass',async tt=>{
 for(const kind of ['malformed','throw']){
  const dir=mkdtempSync(join(tmpdir(),'proposal-quarantine-')),j=openCanaryJournal(dir);
  tt.after(()=>{j.close();rmSync(dir,{recursive:true,force:true});});
  const key='f'.repeat(64),proposalQuarantine={state:async()=>await j.state(key)!==null,mark:async()=>{assert.equal(await j.claim(key),true);}};
  let calls=0;
  const entry={operation:'gh_project_item_edit',validate:(_n,a)=>a,bridge:{request:async()=>{calls++;if(kind==='throw')throw Error('ack lost');return {status:'awaiting-operator-review',id:'orphan',mutated:false};},review:async()=>{},decide:async()=>{}}};
  const make=()=>createFixedOwnerPlanRegistry({plans:[{entry,expectedArguments:{id:'A'}},{entry,expectedArguments:{id:'B'}}],origin,proposalQuarantine});
  const d=make();
  await assert.rejects(d.request('owner',entry.operation,{id:'INVALID'}),/unregistered/);assert.equal(await d.isQuarantined(),false);assert.equal(calls,0);
  await assert.rejects(d.request('owner',entry.operation,{id:'A'}));assert.equal(await d.isQuarantined(),true);assert.equal(await j.state(key),'claimed');
  await assert.rejects(d.request('owner',entry.operation,{id:'B'}),/quarantined/);
  await assert.rejects(make().request('owner',entry.operation,{id:'B'}),/quarantined/);
  assert.equal(calls,1);
 }
});
for(const outcome of ['verified','uncertain'])test('actual owner-local host two branded DATE plans, distinct signed decisions and no connector proposal route: '+outcome,async tt=>{
 const dir=mkdtempSync(join(tmpdir(),'date-owner-local-host-')),journal=openCanaryJournal(dir),credentialStore=openCredentialStore(dir);
 tt.after(()=>{journal.close();credentialStore.close();rmSync(dir,{recursive:true,force:true});});
 let clock=1000;
 const secondTarget={...t,number:23,projectId:'PVT_DATE_SECOND',itemId:'PVTI_SECOND',contentId:'I_SECOND',controlItemId:'PVTI_CONTROL_SECOND',controlContentId:'I_CONTROL_SECOND',dateFieldId:'PVTF_IMPLEMENTED_SECOND',controlDateFieldId:'PVTF_COMPLETED_SECOND',statusFieldId:'PVTF_STATUS_SECOND',title:'Second completed canary',controlTitle:'Second control',date:'2026-12-26'};
 const first=fixture(),second=fixture(secondTarget),plans=[];
 for(const [target,f] of [[t,first],[secondTarget,second]]){
  const r=await createAuditedDatePlan({target,callRead:f.callRead,verifyIsolation:f.verifyIsolation,backend:f.backend,journal,now:()=>clock,fieldPageSize:2});
  plans.push({datePlan:r.datePlan,writeOnce:r.writeOnce});
 }
 const ownerOrigin='https://fixture.invalid.ts.net:8445',hostname='fixture.invalid.ts.net',host=hostname+':8445',key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url');
 const pub=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
 await credentialStore.storeCredential(context,{id,publicKey:pub,counter:0,transports:[]});
 const cfg={origin:ownerOrigin,ownerLogin:'fixture-owner',principal:context.principal,audience:context.audience,connectorHost:'local-only',connectorSecret:'X'.repeat(43),grant:'Y'.repeat(32),journal,credentialStore,now:()=>clock,ownerLocalDatePlans:plans,enableExactReviewProgress:true};
 assert.throws(()=>createOwnerCanaryHost({...cfg,ownerLocalDatePlans:[{datePlan:{...plans[0].datePlan},writeOnce:plans[0].writeOnce}]}),/exclusive/);
 assert.throws(()=>createOwnerCanaryHost({...cfg,ownerLocalDatePlans:[plans[0],plans[0]]}),/exclusive/);
 assert.throws(()=>createOwnerCanaryHost({...cfg,writeOnce:async()=>{}}),/exclusive/);
 const app=createOwnerCanaryHost(cfg);
 async function call(side,url,payload,headers={}){
  const req=Readable.from(payload===undefined?[]:[Buffer.from(JSON.stringify(payload))]);Object.assign(req,{url,method:payload===undefined?'GET':'POST',socket:{remoteAddress:'127.0.0.1'},headers:{host:side==='connector'?'local-only':host,...(side==='connector'?{authorization:'Bearer '+'X'.repeat(43)}:{'tailscale-user-login':'fixture-owner',origin:ownerOrigin}),'content-type':'application/json',...headers}});
  const res={setHeader(){},end(b){this.body=b}};await app[side](req,res);return{code:res.statusCode,data:JSON.parse(res.body)};
 }
 async function signed(review){const h=b=>createHash('sha256').update(b).digest();const data=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:review.options.challenge,origin:ownerOrigin,crossOrigin:false})),counter=(await credentialStore.getCredential(context)).counter,c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([h(hostname),Buffer.from([5]),c]);return {id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:data.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,h(data)]),key.privateKey).toString('base64url')}};}
 let state=(await call('operator','/api/canary/status')).data;
 assert.equal(state.enrolled,true);assert.equal(state.pending,null);assert.equal(state.proposalQuarantined,false);assert.deepEqual(state.configuredActions.map(a=>a.id),['date-1','date-2']);
 assert.equal((await call('connector','/proposal',{name:'gh_project_item_edit',arguments:args})).code,404);
 assert.equal((await call('operator','/api/canary/prepare',{action:'date-1'},{'tailscale-user-login':'intruder'})).code,403);
 assert.equal((await call('operator','/api/canary/prepare',{action:'date-1'},{origin:'https://other.invalid'})).code,403);
 assert.equal((await call('operator','/api/canary/prepare',{action:'date-1',arguments:args})).code,409);
 const prepare=async action=>{const r=await call('operator','/api/canary/prepare',{action});assert.equal(r.code,200);return r.data;};
 let r=await prepare('date-1');assert.equal(r.mutated,false);assert.equal((await call('operator','/api/operator/review/'+r.id+'/progress')).data.stage,'prepared');state=(await call('operator','/api/canary/status')).data;assert.equal(state.pending,r.approvalUrl);
 assert.equal((await call('operator','/api/canary/prepare',{action:'date-2'})).code,409);
 assert.equal((await call('operator','/api/operator/review/'+r.id+'/decision',{decision:'deny'})).data.status,'denied');assert.equal((await call('operator','/api/operator/review/'+r.id+'/progress')).data.stage,'denied');
 assert.equal(first.writes,0);assert.equal(second.writes,0);
 r=await prepare('date-1');const stale=await signed((await call('operator','/api/operator/review/'+r.id)).data);
 clock+=180001;
 assert.notEqual((await call('operator','/api/operator/review/'+r.id+'/decision',{decision:'approve',assertion:stale})).code,200);assert.equal((await call('operator','/api/operator/review/'+r.id+'/progress')).data.stage,'expired');
 assert.equal(first.writes,0);
 r=await prepare('date-1');let review=(await call('operator','/api/operator/review/'+r.id)).data;
 assert.equal(review.display.dateFieldName,'Implemented');assert.equal(review.display.newDate,t.date);
 if(outcome==='uncertain')first.mode='lost';
 const receipt=(await call('operator','/api/operator/review/'+r.id+'/decision',{decision:'approve',assertion:await signed(review)})).data;
 assert.equal(receipt.status,outcome==='verified'?'executed':'uncertain');
 const exactProgress=(await call('operator','/api/operator/review/'+r.id+'/progress')).data;assert.equal(exactProgress.stage,outcome);assert.equal(exactProgress.terminal,true);
 assert.equal(first.writes,1);assert.equal(second.writes,0);
 state=(await call('operator','/api/canary/status')).data;assert.equal(state.pending,null);assert.equal(state.configuredActions[0].intentState,outcome);
 if(outcome==='uncertain'){
  assert.equal(state.proposalQuarantined,true);
  assert.equal((await first.callRead('gh_project_item_list',{owner:t.owner,number:t.number,itemId:t.itemId,fieldValuesPageSize:50})).content.length,1);
  assert.equal((await plans[0].datePlan.read()).after,true);
  assert.equal(await journal.state(plans[0].datePlan.intentKey),'uncertain');
  assert.equal((await call('operator','/api/canary/prepare',{action:'date-2'})).code,409);
  const reconstructed=createOwnerCanaryHost(cfg);
  const req=Readable.from([Buffer.from(JSON.stringify({action:'date-2'}))]);Object.assign(req,{url:'/api/canary/prepare',method:'POST',socket:{remoteAddress:'127.0.0.1'},headers:{host,'tailscale-user-login':'fixture-owner',origin:ownerOrigin,'content-type':'application/json'}});const res={setHeader(){},end(b){this.body=b}};await reconstructed.operator(req,res);
  assert.equal(res.statusCode,409);assert.equal(first.writes,1);assert.equal(second.writes,0);assert.equal((await credentialStore.getCredential(context)).counter,1);
  return;
 }
 assert.equal((await call('operator','/api/canary/prepare',{action:'date-1'})).code,409);
 const obsoleteA=r.id;
 r=await prepare('date-2');review=(await call('operator','/api/operator/review/'+r.id)).data;assert.equal(review.display.projectId,secondTarget.projectId);
 const pendingB=r.id,statusPath='/api/canary/status',before=(await call('operator',statusPath)).data;
 assert.notEqual(obsoleteA,pendingB);assert.equal(before.pending,r.approvalUrl);assert.equal(before.diagnostic,'REVIEW_PREPARED');
 const journalBefore=await Promise.all(plans.map(p=>journal.state(p.datePlan.intentKey)));assert.deepEqual(journalBefore,['verified',null]);
 // Two independent tabs: A's consumed link is stale while B is genuinely pending.
 for(const stalePath of ['/approval/'+obsoleteA,'/api/operator/review/'+obsoleteA]){
  const stale=await call('operator',stalePath);assert.equal(stale.code,409);assert.equal(stale.data.diagnostic,'REVIEW_READ_UNAVAILABLE');
  assert.deepEqual((await call('operator',statusPath)).data,before);
  assert.deepEqual(await Promise.all(plans.map(p=>journal.state(p.datePlan.intentKey))),journalBefore);
 }
 const ownerCode=readFileSync(new URL('./owner-canary.html',import.meta.url),'utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1];
 const reviewCode=readFileSync(new URL('./review.html',import.meta.url),'utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1];
 const element=()=>({textContent:'',hidden:true,disabled:true,href:'',children:[],events:{},addEventListener(n,f){this.events[n]=f},removeAttribute(n){this[n]=''},append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes}});
 let tabClock=clock,seq=0;class TabDate extends Date{static now(){return tabClock;}}
 function tab(ids,fetch,pathname){
  const els=Object.fromEntries(ids.map(k=>[k,element()])),events={},timers=new Map();
  const context={document:{getElementById:k=>els[k],createElement:element,addEventListener(n,f){events['document:'+n]=f}},location:{origin:ownerOrigin,hash:'',pathname},window:{isSecureContext:true,PublicKeyCredential:true,addEventListener(n,f){events[n]=f}},Date:TabDate,URL,Uint8Array,atob,btoa,AbortController,setTimeout(fn){timers.set(++seq,fn);return seq},clearTimeout(k){timers.delete(k)},fetch};
  return {els,context,events,tick(ms){tabClock+=ms;const due=[...timers.values()];timers.clear();for(const fn of due)fn();}};
 }
 const requestsA=[],requestsB=[];
 const fetchOwner=async(path,opts)=>{requestsA.push({path,method:opts.method??'GET'});const res=await call('operator',path,opts.method==='POST'?JSON.parse(opts.body):undefined);return{ok:res.code===200,json:async()=>res.data}};
 const tabA=tab(['scope','state','pending','refresh','expiry','message','enrollCard','code','enroll','connectorInstructions','ownerInstructions','ownerActions','actionState','actionList'],fetchOwner,'/');
 vm.runInNewContext(ownerCode,tabA.context);await new Promise(setImmediate);
 assert.equal(tabA.els.pending.href,r.approvalUrl);assert.equal(tabA.els.actionList.children.every(row=>row.children[1].disabled),true);
 let releaseResponse,settled;const responseHold=new Promise(resolve=>releaseResponse=resolve),serverSettled=new Promise(resolve=>settled=resolve);
 const fetchReview=async(path,opts)=>{
  requestsB.push({path,method:opts.method??'GET'});
  const res=await call('operator',path,opts.method==='POST'?JSON.parse(opts.body):undefined);
  if(opts.method==='POST'){settled(res);await responseHold;}
  return{ok:res.code===200,json:async()=>res.data};
 };
 const tabB=tab(['details','status','summary','approve','deny','clock','recover','recovery','server-progress'],fetchReview,'/approval/'+pendingB);
 const sig=await signed(review),bytes=s=>Uint8Array.from(Buffer.from(s,'base64url')).buffer;
 tabB.context.navigator={credentials:{get:async()=>({type:'public-key',id:sig.id,rawId:bytes(sig.rawId),getClientExtensionResults:()=>({}),response:{clientDataJSON:bytes(sig.response.clientDataJSON),authenticatorData:bytes(sig.response.authenticatorData),signature:bytes(sig.response.signature),userHandle:null}})}};
 await vm.runInNewContext('(async()=>{'+reviewCode+'})()',tabB.context);
 const inFlight=tabB.els.approve.events.click();
 try{
  const result=await serverSettled;assert.equal(result.data.status,'executed');
  // Backend completed, but B's HTTP response is held. Global status must
  // never be mistaken for the exact receipt by B.
  assert.equal(await journal.state(plans[1].datePlan.intentKey),'verified');
  assert.match(tabB.els.status.textContent,/waiting for server-confirmed result/);tabB.tick(8000);assert.match(tabB.els.clock.textContent,/Submitted 8s ago/);
  tabA.events.pagehide({persisted:true});tabA.events.pageshow({persisted:true});assert.equal(tabA.els.pending.hidden,true);
  await tabA.els.refresh.onclick();assert.equal(tabA.els.pending.hidden,true);assert.equal(tabA.els.actionList.children.every(row=>row.children[1].disabled),true);
  await new Promise(setImmediate);await tabB.els.recover.events.click();await new Promise(setImmediate);assert.match(tabB.els['server-progress'].textContent,/Server recorded verified exact outcome after readback/);assert.match(tabB.els.status.textContent,/waiting for server-confirmed result/);assert.equal(requestsB.some(x=>x.path==='/api/canary/status'),false);
  await tabB.els.approve.events.click();await tabB.els.deny.events.click();
  // A fresh browser reload of consumed B gets a read-only refusal, not a new decision.
  const reloaded=tab(['details','status','summary','approve','deny','clock','recover','recovery','server-progress'],fetchReview,'/approval/'+pendingB);
  await vm.runInNewContext('(async()=>{'+reviewCode+'})()',reloaded.context);assert.equal(reloaded.els.approve.disabled,true);assert.match(reloaded.els.status.textContent,/Review not ready/);
  assert.equal(requestsA.some(x=>x.method==='POST'),false);assert.equal(requestsB.filter(x=>x.method==='POST').length,1);
 }finally{releaseResponse();await inFlight;}
 assert.match(tabB.els.status.textContent,/Server confirmed: approved/);assert.match(tabB.els.clock.textContent,/Local submission wait: 8s/);
 assert.equal(requestsB.filter(x=>x.method==='POST').length,1);
 assert.equal(first.writes,1);assert.equal(second.writes,1);assert.equal((await credentialStore.getCredential(context)).counter,2);
 assert.deepEqual(await Promise.all(plans.map(p=>journal.state(p.datePlan.intentKey))),['verified','verified']);
 assert.equal((await call('operator','/api/canary/prepare',{action:'date-2'})).code,409);
});

test('actual owner-local host quarantines unknown failed preparation and blocks another configured action after reconstruction',async tt=>{
 const dir=mkdtempSync(join(tmpdir(),'date-owner-quarantine-')),journal=openCanaryJournal(dir),credentialStore=openCredentialStore(dir);
 tt.after(()=>{journal.close();credentialStore.close();rmSync(dir,{recursive:true,force:true});});
 const a=fixture(),target2={...t,number:23,projectId:'PVT_OTHER',itemId:'PVTI_OTHER',contentId:'I_OTHER',controlItemId:'PVTI_OTHER_CONTROL',controlContentId:'I_OTHER_CONTROL',dateFieldId:'PVTF_OTHER_DATE',controlDateFieldId:'PVTF_OTHER_CONTROL',statusFieldId:'PVTF_OTHER_STATUS'},b=fixture(target2),plans=[];
 for(const [target,f] of [[t,a],[target2,b]]){const r=await createAuditedDatePlan({target,callRead:f.callRead,verifyIsolation:f.verifyIsolation,backend:f.backend,journal,now:()=>1000,fieldPageSize:2});plans.push({datePlan:r.datePlan,writeOnce:r.writeOnce});}
 const cfg={origin:'https://fixture.invalid.ts.net:8445',ownerLogin:'fixture-owner',principal:context.principal,audience:context.audience,connectorHost:'local-only',connectorSecret:'X'.repeat(43),grant:'Y'.repeat(32),journal,credentialStore,now:()=>1000,ownerLocalDatePlans:plans};
 let app=createOwnerCanaryHost(cfg);
 const call=async(action)=>{
  const req=Readable.from(action===undefined?[]:[Buffer.from(JSON.stringify({action}))]);Object.assign(req,{url:action===undefined?'/api/canary/status':'/api/canary/prepare',method:action===undefined?'GET':'POST',socket:{remoteAddress:'127.0.0.1'},headers:{host:'fixture.invalid.ts.net:8445','tailscale-user-login':'fixture-owner',origin:cfg.origin,'content-type':'application/json'}});const res={setHeader(){},end(v){this.body=v}};await app.operator(req,res);return{code:res.statusCode,data:JSON.parse(res.body)};
 };
 a.audit=false;
 assert.equal((await call('date-1')).code,409);assert.equal((await call()).data.proposalQuarantined,true);
 a.audit=true;const bReads=b.calls.length;assert.equal((await call('date-2')).code,409);assert.equal(b.calls.length,bReads);
 app=createOwnerCanaryHost(cfg);assert.equal((await call()).data.proposalQuarantined,true);assert.equal((await call('date-2')).code,409);
 assert.equal(a.writes,0);assert.equal(b.writes,0);assert.equal(b.calls.length,bReads);
});

test('ambiguous underlying decision throw or malformed result quarantines permanently, preserves read-only review and blocks simultaneous new requests',async tt=>{
 for(const kind of ['throw','malformed']){
  const dir=mkdtempSync(join(tmpdir(),'decision-quarantine-')),j=openCanaryJournal(dir);tt.after(()=>{j.close();rmSync(dir,{recursive:true,force:true});});
  const key='e'.repeat(64),proposalQuarantine={state:async()=>await j.state(key)!==null,mark:async()=>{assert.equal(await j.claim(key),true);}};
  let requests=0,decisions=0,release;const waiting=new Promise(r=>release=r);
  const bridge={request:async()=>{requests++;return{id:'fixture_review_0001',status:'awaiting-operator-review',approvalUrl:origin+'/approval/fixture_review_0001',expiresAt:1100,mutated:false};},
   review:async()=>({readOnly:true}),decide:async()=>{decisions++;await waiting;if(kind==='throw')throw Error('decision ack lost');return{status:'invalid'};}};
  const entry={operation:'gh_project_item_edit',validate:(_n,a)=>a,bridge};
  const make=()=>createFixedOwnerPlanRegistry({plans:[{entry,expectedArguments:{id:'A'}},{entry,expectedArguments:{id:'B'}}],origin,now:()=>1000,proposalQuarantine});
  const d=make();await assert.rejects(d.decide('owner','invalid-review',{decision:'approve'}),/review unavailable/);assert.equal(await d.isQuarantined(),false);
  const r=await d.request('owner',entry.operation,{id:'A'});assert.deepEqual(await d.review('owner',r.id),{readOnly:true});
  const decision=d.decide('owner',r.id,{decision:'approve'});
  try{await assert.rejects(d.request('owner',entry.operation,{id:'B'}),/pending limit/);}finally{release();}
  await assert.rejects(decision);assert.equal(await d.isQuarantined(),true);assert.equal(await j.state(key),'claimed');
  await assert.rejects(d.request('owner',entry.operation,{id:'B'}),/quarantined/);
  await assert.rejects(d.decide('owner',r.id,{decision:'approve'}),/quarantined/);
  if(kind==='throw')assert.deepEqual(await d.review('owner',r.id),{readOnly:true});
  await assert.rejects(make().request('owner',entry.operation,{id:'B'}),/quarantined/);assert.equal(requests,1);assert.equal(decisions,1);
 }
});
