import test from 'node:test';import assert from 'node:assert/strict';
import {generateKeyPairSync,createPublicKey,sign,verify} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {readProjectItemFieldValues,readProjectItems} from '../../lib/project-reads.mjs';
import {GhCliBackend,GitHubApiBackend} from '../../lib/github-backend.mjs';
import {createAuditedDatePlan,createDateReadback,validGregorianDate,DATE_MUTATION} from './audited-date-plan.mjs';
import {createExclusiveDateOwnerEntry} from './date-owner-mode.mjs';import {createApprovalDispatcher} from './approval-dispatcher.mjs';
import {openCanaryJournal} from './canary-journal.mjs';import {openCredentialStore} from './credential-store.mjs';
const t={owner:'FIXTURE',number:22,projectId:'PVT_DATE',itemId:'PVTI_TARGET',itemType:'ISSUE',contentId:'I_TARGET',title:'Completed canary',controlItemId:'PVTI_CONTROL',controlType:'ISSUE',controlContentId:'I_CONTROL',controlTitle:'Control issue',dateFieldId:'PVTF_IMPLEMENTED',dateFieldName:'Implemented',controlDateFieldId:'PVTF_COMPLETED',controlDateFieldName:'Completed',statusFieldId:'PVTF_STATUS',doneOptionId:'option-done',date:'2026-12-25'};
const args={owner:t.owner,number:t.number,projectId:t.projectId,itemId:t.itemId,fieldId:t.dateFieldId,valueType:'date',value:t.date};
const context={principal:'fixture-owner',audience:'date-fixture'},origin='https://fixture.invalid',rpID='fixture.invalid',credentialId='Zml4dHVyZQ';
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}}),clone=structuredClone;
const catalog=[{id:t.dateFieldId,name:t.dateFieldName,dataType:'DATE',isIssueField:false,type:'ProjectV2Field'},{id:t.controlDateFieldId,name:t.controlDateFieldName,dataType:'DATE',isIssueField:false,type:'ProjectV2Field'},{id:t.statusFieldId,name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,type:'ProjectV2SingleSelectField',options:[{id:t.doneOptionId,name:'Done',color:'GREEN',description:''},{id:'todo',name:'Todo',color:'GRAY',description:''}]},{id:'PVTF_TITLE',name:'Title',dataType:'TITLE',isIssueField:false,type:'ProjectV2Field'}];
const date=(fieldId,name,value)=>({__typename:'ProjectV2ItemFieldDateValue',date:value,field:{id:fieldId,name}});
const status=(optionId,name,color)=>({__typename:'ProjectV2ItemFieldSingleSelectValue',optionId,name,color,field:{id:t.statusFieldId,name:'Status'}});
const title=v=>({__typename:'ProjectV2ItemFieldTextValue',text:v,field:{id:'PVTF_TITLE',name:'Title'}});
const views=[{id:'PVTV_DEFAULT',name:'View 1',layout:'TABLE_LAYOUT',visibleFields:[]}];
const metaR=(id,number,title)=>({id,number,title,url:'https://github.com/FIXTURE/repo/issues/'+number,state:'closed',stateReason:'completed',labels:[],assignees:[],type:null,milestone:null,parent:null,subIssuesSummary:{total:0},subIssues:page([]),blockedBy:page([]),blocking:page([]),dependencyStatus:{blockedBy:{availability:'complete'},blocking:{availability:'complete'}},unavailable:[]});
const makeRow=(id,contentId,number,name,values)=>({id,type:'ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:{__typename:'Issue',id:contentId,number,title:name,body:'Exact body '+number,url:'https://github.com/FIXTURE/repo/issues/'+number,state:'CLOSED',repository:{nameWithOwner:'FIXTURE/repo'}},fieldValues:page(values)});
function fixture(){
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
