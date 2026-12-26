import test from 'node:test';import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Readable} from 'node:stream';import {encodeCBOR} from '@levischuck/tiny-cbor';import {createOwnerCanaryHost} from './owner-canary-host.mjs';
import {readProjectItemFieldValues,readProjectItems} from '../../lib/project-reads.mjs';
import {createAuditedDatePlan,DATE_MUTATION} from './audited-date-plan.mjs';
import {openCanaryJournal} from './canary-journal.mjs';import {openCredentialStore} from './credential-store.mjs';
const t={owner:'FIXTURE',number:22,projectId:'PVT_DATE',itemId:'PVTI_TARGET',itemType:'ISSUE',contentId:'I_TARGET',title:'Completed canary',controlItemId:'PVTI_CONTROL',controlType:'ISSUE',controlContentId:'I_CONTROL',controlTitle:'Control issue',dateFieldId:'PVTF_COMPLETED',dateFieldName:'Completed',controlDateFieldId:'PVTF_IMPLEMENTED',controlDateFieldName:'Implemented',statusFieldId:'PVTSSF_STATUS',doneOptionId:'option-done',date:'2026-12-25'};
const args={owner:t.owner,number:t.number,projectId:t.projectId,itemId:t.itemId,fieldId:t.dateFieldId,valueType:'date',value:t.date};
const context={principal:'fixture-owner',audience:'date-fixture'};
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}}),clone=structuredClone;
const makeCatalog=t=>[{id:t.dateFieldId,name:t.dateFieldName,dataType:'DATE',isIssueField:false,type:'ProjectV2Field'},{id:t.controlDateFieldId,name:t.controlDateFieldName,dataType:'DATE',isIssueField:false,type:'ProjectV2Field'},{id:t.statusFieldId,name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,type:'ProjectV2SingleSelectField',options:[{id:t.doneOptionId,name:'Done',color:'GREEN',description:''},{id:'todo',name:'Todo',color:'GRAY',description:''}]},{id:'PVTF_TITLE',name:'Title',dataType:'TITLE',isIssueField:false,type:'ProjectV2Field'}];
const date=(fieldId,name,value)=>({__typename:'ProjectV2ItemFieldDateValue',date:value,field:{id:fieldId,name}});
const title=v=>({__typename:'ProjectV2ItemFieldTextValue',text:v,field:{id:'PVTF_TITLE',name:'Title'}});
const views=[{id:'PVTV_DEFAULT',name:'View 1',layout:'TABLE_LAYOUT',visibleFields:[],visibleFieldsComplete:true,sortComplete:true,sortByFields:[],groupByFieldsComplete:true,groupByFields:[],verticalGroupByFieldsComplete:true,verticalGroupByFields:[]}];
const metaR=(id,number,title)=>({id,number,title,url:'https://github.com/FIXTURE/repo/issues/'+number,state:'closed',stateReason:'completed',labels:[],assignees:[],type:null,milestone:null,parent:null,subIssuesSummary:{total:0},subIssues:page([]),blockedBy:page([]),blocking:page([]),dependencyStatus:{blockedBy:{availability:'complete'},blocking:{availability:'complete'}},unavailable:[]});
const makeRow=(id,contentId,number,name,values)=>({id,type:'ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:{__typename:'Issue',id:contentId,number,title:name,body:'Exact body '+number,url:'https://github.com/FIXTURE/repo/issues/'+number,state:'CLOSED',repository:{nameWithOwner:'FIXTURE/repo'}},fieldValues:page(values)});
function fixture(target=t){
 const t=target,catalog=makeCatalog(t);const status=(optionId,name,color)=>({__typename:'ProjectV2ItemFieldSingleSelectValue',optionId,name,color,field:{id:t.statusFieldId,name:'Status'}});
 const state={projectUpdatedAt:'2026-01-01T00:00:00Z',catalog:clone(catalog),views:clone(views),issues:[metaR(t.contentId,1,t.title),metaR(t.controlContentId,2,t.controlTitle)],items:[
  makeRow(t.itemId,t.contentId,1,t.title,[title(t.title),status(t.doneOptionId,'Done','GREEN'),date(t.controlDateFieldId,t.controlDateFieldName,'2026-12-24'),{__typename:'ProjectV2ItemFieldRepositoryValue'}]),
  makeRow(t.controlItemId,t.controlContentId,2,t.controlTitle,[title(t.controlTitle),status(t.doneOptionId,'Done','GREEN'),date(t.dateFieldId,t.dateFieldName,'2026-12-20'),date(t.controlDateFieldId,t.controlDateFieldName,'2026-12-21'),{__typename:'ProjectV2ItemFieldRepositoryValue'}])]};
 state.issues.push(metaR('I_CONTROL2',3,'Second control'));state.items.push(makeRow('PVTI_CONTROL2','I_CONTROL2',3,'Second control',[title('Second control'),status(t.doneOptionId,'Done','GREEN'),{__typename:'ProjectV2ItemFieldRepositoryValue'}]));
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
import {prepareQualificationDateGuard,CLOSED_FIXTURE_QUERY} from './qualified-date-value.mjs';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
const start=Date.parse('2026-12-25T22:00:00Z'),close='2026-12-25T21:00:00.000Z';
const fixedScope={owner:t.owner,number:t.number,projectId:t.projectId,repositoryId:'R_FIXTURE',repo:'repo',disposableIssueNumber:1,controlItemIds:[t.controlItemId,'PVTI_CONTROL2'],controlRecordIds:[t.controlContentId,'I_CONTROL2','I_OFFBOARD']};
function fullState(f,extra){const items=f.state.items.map(x=>{const r=x.content;const content={id:r.id,kind:'ISSUE',number:r.number,title:r.title,body:r.body,url:r.url,state:r.state,repositoryId:fixedScope.repositoryId,assignees:[],labels:[],milestone:null};const vals={};for(const v of x.fieldValues.nodes)if(v.field)vals[v.field.id]={type:v.__typename,...Object.fromEntries(Object.entries(v).filter(([k])=>!['__typename','field'].includes(k)))};return{id:x.id,archived:false,content,projectFieldValues:vals};});return{complete:true,workflowScopeVerified:true,project:{id:t.projectId,owner:t.owner,number:t.number,visibility:'PRIVATE',closed:false},repository:{id:fixedScope.repositoryId,owner:t.owner,name:fixedScope.repo,visibility:'PRIVATE'},fields:clone(f.state.catalog),views:clone(f.state.views),items,repositoryRecords:[...items.map(x=>x.content),clone(extra.offboard)],workflows:clone(extra.workflows),statusUpdates:clone(extra.updates)}}
async function setup(tt,{kind='verified'}={}){
 const f=fixture(),extra={offboard:{id:'I_OFFBOARD',kind:'ISSUE',title:'Off-project control',labels:[]},workflows:[{id:'WF_DONE',name:'Item closed',enabled:true},{id:'WF_CLOSE',name:'Auto-close issue',enabled:true}],updates:[{id:'SU_1',body:'unchanged'}]},dir=mkdtempSync(join(tmpdir(),'qualification-date-value-')),durable=openCanaryJournal(dir),cred=openCredentialStore(dir);tt.after(()=>{durable.close();cred.close();rmSync(dir,{recursive:true,force:true})});
 let clock=start,claimed=false,dispatch=0,evidenceClosedAt=close,audit=true;const now=()=>clock,journal={state:k=>durable.state(k),claim:async k=>{const ok=await durable.claim(k);if(ok){claimed=true;if(kind==='expiry claim')clock=start+180001;}return ok;},finish:(k,v)=>durable.finish(k,v)};
 const readCompleteState=async()=>{if(claimed&&kind==='expiry read')clock=start+180001;return fullState(f,extra)};
 const readEvidence=async(q,a)=>{assert.equal(q,CLOSED_FIXTURE_QUERY);assert.deepEqual(a,{issue:t.contentId});return{data:{node:{id:t.contentId,number:1,title:t.title,closed:true,state:'CLOSED',stateReason:'COMPLETED',closedAt:evidenceClosedAt,repository:{id:fixedScope.repositoryId,nameWithOwner:t.owner+'/'+fixedScope.repo,visibility:'PRIVATE'},projectItems:page([{id:t.itemId,isArchived:false,project:{id:t.projectId}}])}}};};
 const verifyAudit=async({scopeFingerprint})=>({verified:audit,qualificationOnly:true,scopeFingerprint,externalSideEffectsExcluded:true,workflowTriggersVerified:true,auditId:'a'.repeat(64),expiresAt:start+600000});
 const guard=await prepareQualificationDateGuard({target:t,fixedScope,readCompleteState,readEvidence,verifyAudit,now});
 const verifyIsolation=async({scopeFingerprint})=>({verified:true,scopeFingerprint,owner:t.owner,number:t.number,projectId:t.projectId,itemId:t.itemId,fieldId:t.dateFieldId,operation:'gh_project_item_edit',value:t.date,workflowTriggersVerified:true,externalSideEffectsExcluded:true,auditId:'b'.repeat(64),expiresAt:start+600000});
 const backend={gql:async()=>{throw Error('unbound native route forbidden');},gqlWithApprovalDeadline:async(doc,flags,deadline)=>{assertApprovalDeadline(deadline);dispatch++;const r=await f.backend.gql(doc,...flags);if(kind==='offboard')extra.offboard.labels.push('unexpected');if(kind==='workflow')extra.workflows[0].enabled=false;if(kind==='status update')extra.updates[0].body='unexpected';if(kind==='close drift')evidenceClosedAt='2026-12-24T22:00:00.000Z';return r;}};
 if(kind==='wrong ack')f.mode='wrongAck';if(kind==='lost')f.mode='lost';
 const res=await createAuditedDatePlan({target:t,callRead:f.callRead,verifyIsolation,backend,journal,now,fieldPageSize:2,qualificationGuard:guard}),plan=res.datePlan;
 const ownerOrigin='https://fixture.invalid.ts.net:8445',hostname='fixture.invalid.ts.net',host=hostname+':8445',key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url');
 await cred.storeCredential(context,{id,publicKey:encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]])),counter:0,transports:[]});
 const cfg={origin:ownerOrigin,ownerLogin:'fixture-owner',...context,connectorHost:'local-only',connectorSecret:'X'.repeat(43),grant:'Y'.repeat(32),journal,credentialStore:cred,now,ownerLocalDatePlans:[{datePlan:plan,writeOnce:res.writeOnce}]};let app=createOwnerCanaryHost(cfg);
 const call=async(side,url,payload)=>{const req=Readable.from(payload===undefined?[]:[Buffer.from(JSON.stringify(payload))]);Object.assign(req,{url,method:payload===undefined?'GET':'POST',socket:{remoteAddress:'127.0.0.1'},headers:{host:side==='connector'?'local-only':host,...(side==='connector'?{'authorization':'Bearer '+'X'.repeat(43)}:{'tailscale-user-login':'fixture-owner',origin:ownerOrigin}),'content-type':'application/json'}});const response={setHeader(){},end(b){this.body=b}};await app[side](req,response);return{code:response.statusCode,data:JSON.parse(response.body)};};
 async function signed(review){const h=b=>createHash('sha256').update(b).digest(),data=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:review.options.challenge,origin:ownerOrigin,crossOrigin:false})),c=Buffer.alloc(4);c.writeUInt32BE((await cred.getCredential(context)).counter+1);const auth=Buffer.concat([h(hostname),Buffer.from([5]),c]);return{id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:data.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,h(data)]),key.privateKey).toString('base64url')}};}
 return{guard,f,extra,plan,journal,backend,call,signed,now,readCompleteState,readEvidence,verifyAudit,verifyIsolation,dispatch:()=>dispatch,prepare:()=>call('operator','/api/canary/prepare',{action:'date-1'}),restart:()=>{app=createOwnerCanaryHost(cfg)},advance:ms=>{clock+=ms},setEvidence:v=>{evidenceClosedAt=v},disableAudit:()=>{audit=false}};
}
test('first isolated Completed date, actual signed owner route and native deadline-aware dispatch; all controls retained',async tt=>{
 const x=await setup(tt);assert.ok(x.f.seenContinuations>0);assert.equal(x.guard.evidence.closedAt,close);assert.equal(x.guard.evidence.date,'2026-12-25');
 assert.equal((await x.call('connector','/proposal',{name:'gh_project_item_edit',arguments:args})).code,404);
 let r=await x.prepare();assert.equal(r.code,200);assert.equal(x.dispatch(),0);const path='/api/operator/review/';assert.equal((await x.call('operator',path+r.data.id+'/decision',{decision:'deny'})).data.status,'denied');assert.equal(x.dispatch(),0);
 r=await x.prepare();assert.equal(r.code,200);const review=(await x.call('operator',path+r.data.id)).data;assert.equal(review.display.dateEvidence.closedAt,close);assert.equal(review.display.dateEvidence.dateConvention,'UTC-calendar-date');assert.deepEqual(review.arguments,args);const reply=await x.call('operator',path+r.data.id+'/decision',{decision:'approve',assertion:await x.signed(review)});assert.equal(reply.data.status,'executed');assert.equal(x.dispatch(),1);assert.equal(await x.journal.state(x.plan.intentKey),'verified');assert.equal((await x.guard.read()).after,true);x.restart();assert.equal((await x.prepare()).code,409);});
for(const kind of ['offboard','workflow','status update','close drift','wrong ack','lost','expiry claim','expiry read'])test(kind+' signed outcome uncertain, no repeat',async tt=>{const x=await setup(tt,{kind}),r=await x.prepare();assert.equal(r.code,200);const path='/api/operator/review/',rev=(await x.call('operator',path+r.data.id)).data;const reply=await x.call('operator',path+r.data.id+'/decision',{decision:'approve',assertion:await x.signed(rev)});assert.equal(reply.data.status,'uncertain');assert.equal(x.dispatch(),kind.startsWith('expiry')?0:1);assert.equal(await x.journal.state(x.plan.intentKey),'uncertain');x.restart();assert.equal((await x.prepare()).code,409);});
test('wrong completion evidence date, missing control, forged guard or audit refuse before proposal',async tt=>{const x=await setup(tt);const cfg={target:t,fixedScope,readCompleteState:x.readCompleteState,readEvidence:x.readEvidence,verifyAudit:x.verifyAudit,now:x.now};await assert.rejects(prepareQualificationDateGuard({...cfg,target:{...t,date:'2026-12-24'}}));await assert.rejects(prepareQualificationDateGuard({...cfg,readEvidence:async(q,a)=>{const r=await x.readEvidence(q,a);r.data.node.stateReason='NOT_PLANNED';return r;}}));await assert.rejects(prepareQualificationDateGuard({...cfg,fixedScope:{...fixedScope,controlItemIds:[t.controlItemId]}}));await assert.rejects(createAuditedDatePlan({target:t,callRead:x.f.callRead,verifyIsolation:x.verifyIsolation,backend:x.backend,journal:x.journal,now:x.now,qualificationGuard:{...x.guard}}));x.disableAudit();assert.equal((await x.prepare()).code,409);assert.equal(x.dispatch(),0);});
