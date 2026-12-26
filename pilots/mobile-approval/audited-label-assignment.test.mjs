import{test}from'node:test';import assert from'node:assert/strict';
import{createMembershipConversionReader,REPOSITORY_READ_QUERY,DRAFT_READ_QUERY}from'./membership-conversion-reader.mjs';
import{readProjectItems}from'../../lib/project-reads.mjs';
const target={owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repoOwner:'FIXTURE',repo:'project-canary',repositoryId:'R_PRIVATE'};
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}});
const record={id:'I_SOURCE',number:1,title:'Membership canary',body:'source',url:'https://github.com/FIXTURE/project-canary/issues/1',state:'OPEN',repository:{id:'R_PRIVATE'},assignees:page([]),labels:page([]),milestone:null};
const control={...record,id:'I_CONTROL',number:2,title:'Control issue',body:'control body',url:'https://github.com/FIXTURE/project-canary/issues/2'};
const converted={...record,id:'I_CREATED',number:3,title:'Conversion canary',body:'draft exact',url:'https://github.com/FIXTURE/project-canary/issues/3'};

const field={id:'PVTSSF_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,type:'ProjectV2SingleSelectField',options:[{id:'todo',name:'Todo',color:'GRAY',description:''}]};
const value={__typename:'ProjectV2ItemFieldSingleSelectValue',optionId:'todo',name:'Todo',color:'GRAY',field:{id:field.id,name:'Status'}};
const titleDef={id:'PVTF_TITLE',name:'Title',dataType:'TITLE',isIssueField:false,type:'ProjectV2Field'};
const titleValue=title=>({__typename:'ProjectV2ItemFieldTextValue',text:title,field:{id:titleDef.id,name:'Title'}});

const nativeRow=r=>({id:'PVTI_'+r.id,type:'ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:{id:r.id,number:r.number,title:r.title,body:r.body,url:r.url,state:r.state,repository:{nameWithOwner:'FIXTURE/project-canary'},__typename:'Issue'},fieldValues:page([titleValue(r.title),value,{__typename:'ProjectV2ItemFieldRepositoryValue'}])});
const clone=structuredClone;
function fixture(){
 const backing={items:[nativeRow(record),nativeRow(converted)],records:[clone(record),clone(control),clone(converted)],fields:[clone(field),clone(titleDef)],views:[],workflows:[],repoId:target.repositoryId,visibility:'PRIVATE',audit:true,external:true,calls:[],draftAssignees:[],changeOnRead:false};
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
 return {backing,readState,callRead,query};
}


import {createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {prepareAuditedLabelAssignment,isAuditedLabelAssignmentBinding,isAuditedLabelAssignmentPlan,LABEL_READ,ASSIGN_MUTATION,ASSIGN_EVENT_SOURCES} from './audited-label-assignment.mjs';
import {SOURCE_MEMBERSHIP_QUERY,WORKFLOW_UI_ID_QUERY} from './audited-membership-host.mjs';
import {openCanaryJournal} from './canary-journal.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex'),current=Date.parse('2026-12-25T15:00:00Z'),stamp=new Date(current).toISOString();
const fixed={...target,organizationId:123,githubLogin:'fixture-owner',statusFieldId:field.id,todoOptionId:'todo',issueId:converted.id,issueNumber:3,labelId:'LA_CREATED',label:{name:'canary-label-qualification-v1',color:'84b6eb',description:'Disposable label creation qualification fixture.'},controls:[record,control,converted].map(r=>({id:r.id,number:r.number,title:r.title,bodySha256:hash(r.body),projectItemId:r.id===control.id?null:nativeRow(r).id}))};
const repo='https://github.com/FIXTURE/project-canary',org='https://github.com/organizations/FIXTURE/settings',project='https://github.com/orgs/FIXTURE/projects/22';
const wf=[
 ['Auto-add sub-issues to project',{kind:'auto-add-subissues',trigger:'item-has-subissues',action:'add-subissues'}],
 ['Auto-close issue',{kind:'auto-close',trigger:'status-changed',action:'close-issue',fieldId:field.id,status:'Done'}],
 ['Item added to project',{kind:'item-added',trigger:'issue-or-pull-request-added',action:'set-status',fieldId:field.id,status:'Todo',optionId:'todo'}],
 ['Item closed',{kind:'item-closed',trigger:'issue-or-pull-request-closed',action:'set-status',fieldId:field.id,status:'Done'}],
 ['Pull request linked to issue',{kind:'pull-request-linked',trigger:'pull-request-linked-to-issue',action:'set-status',fieldId:field.id,status:'In Progress'}],
 ['Pull request merged',{kind:'pull-request-merged',trigger:'pull-request-merged',action:'set-status',fieldId:field.id,status:'Done'}]
].map(([name,rule],i)=>({id:'PWF_FIXTURE_'+i,number:i+1,fullDatabaseId:String(123450+i),name,rule,enabled:true,updatedAt:stamp,project:{id:target.projectId}}));
const proof=(sourceUrl,extra={})=>({sourceUrl,evidenceSha256:'a'.repeat(64),observedAt:stamp,...extra});
const args={owner:fixed.owner,repo:fixed.repo,number:fixed.issueNumber,labels:[fixed.label.name]};
const createKey=hash(JSON.stringify(['gh_label_ensure',target.repositoryId,fixed.label.name]));
async function setup({lost=false,wrongAck=false,expireAtClaim=false,expireDuringPreRead=false,controlDrift=false,unverifiedCreate=false,wrongLabel=false,priorAssignment=false,extraAssign=false}={}){
 const f=fixture(),dir=mkdtempSync(join(tmpdir(),'label-owner-')),auditPath=join(dir,'audit.json'),durable=openCanaryJournal(dir);
 let writes=0,auditSha256,plan,applications=[],badControl=false,clock=current,claimed=false,mismatch=false;
 const labels=[{id:'LA_EXISTING',name:'bug',color:'ff0000',description:'Existing',isDefault:true}, {id:wrongLabel?'LA_WRONG':fixed.labelId,...fixed.label,isDefault:false}];
 if(!unverifiedCreate){await durable.claim(createKey);await durable.finish(createKey,'verified');}
 if(priorAssignment)f.backing.records.find(r=>r.id===fixed.issueId).labels=page([{id:fixed.labelId,name:fixed.label.name}]);
 const clockNow=()=>clock;let badIssueLabelRest=false;
 const journal={state:k=>durable.state(k),claim:async k=>{const ok=await durable.claim(k);if(ok){claimed=true;if(expireAtClaim)clock=current+180001;}return ok;},finish:(k,x)=>durable.finish(k,x)};
 f.backing.workflows=wf.map(({fullDatabaseId:_i,rule:_r,...w})=>w);
 let lastDoc=null;
 const activeWorkflows=[...wf];
 const backend={async gql(doc,...flags){
 lastDoc=doc;const a=Object.fromEntries(flags.filter((_,i)=>i%2===1).map(v=>{const k=v.indexOf('=');return[v.slice(0,k),v.slice(k+1)];}));
 if(doc===REPOSITORY_READ_QUERY||doc===DRAFT_READ_QUERY)return f.query(doc,a);
 if(doc===WORKFLOW_UI_ID_QUERY)return {data:{node:{id:target.projectId,workflows:page(f.backing.workflows.map(w=>({...w,fullDatabaseId:activeWorkflows.find(x=>x.id===w.id).fullDatabaseId})))}}};
 if(doc===SOURCE_MEMBERSHIP_QUERY){const n=f.backing.records.find(r=>r.id===a.id);assert.ok(n);const placements=f.backing.items.filter(i=>i.content.id===n.id).map(i=>({id:i.id,isArchived:false,project:{id:target.projectId}}));if(badControl&&n.id===control.id)placements.push({id:'PVTI_BAD',isArchived:false,project:{id:target.projectId}});return {data:{viewer:{login:fixed.githubLogin},node:{...n,__typename:'Issue',repository:{id:target.repositoryId,nameWithOwner:'FIXTURE/project-canary',visibility:'PRIVATE',isArchived:false,hasIssuesEnabled:true},parent:null,subIssues:page([]),subIssuesSummary:{total:0},blockedBy:page([]),blocking:page([]),closedByPullRequestsReferences:page([]),timelineItems:page([]),projectItems:page(placements)}}};}
 if(doc===LABEL_READ)return {data:{viewer:{login:fixed.githubLogin},repository:{id:target.repositoryId,nameWithOwner:'FIXTURE/project-canary',visibility:'PRIVATE',isArchived:false,hasIssuesEnabled:true,viewerPermission:'WRITE',labels:page(clone(labels))}}};
 assert.equal(doc,ASSIGN_MUTATION);assert.deepEqual(a,{issue:fixed.issueId,label:fixed.labelId});assert.equal(await journal.state(plan.intentKey),'claimed');writes++;
 const refs=[{id:fixed.labelId,name:fixed.label.name}];
 f.backing.records.find(r=>r.id===fixed.issueId).labels=page(refs);
 if(extraAssign)f.backing.records.find(r=>r.id===record.id).labels=page(refs);
 if(controlDrift)f.backing.records.find(r=>r.id===control.id).title='Unexpected';
 if(lost)throw Error('fixture lost ACK');
 return {data:{addLabelsToLabelable:{labelable:{__typename:'Issue',id:wrongAck?'I_OTHER':fixed.issueId,repository:{id:target.repositoryId},labels:page(refs)}}}};
 },async gh(name,path){assert.equal(name,'api');let v;
 if(path==='orgs/FIXTURE')v={id:123,login:'FIXTURE'};
 else if(path.includes('/members?'))v=[{login:fixed.githubLogin}];
 else if(path.includes('/actions/workflows'))v={total_count:0,workflows:[]};
 else if(path.includes('/installations'))v={total_count:applications.length,installations:applications};
 else if(path.includes('/hooks'))v=[];
 else if(path.includes('/issues/')&&path.includes('/labels?')){const issueNumber=Number(path.match(/issues\/(\d+)\//)[1]);v=badIssueLabelRest&&issueNumber===2?[{node_id:'LA_UNEXPECTED',name:'unexpected'}]:f.backing.records.find(r=>r.number===issueNumber).labels.nodes.map(l=>({node_id:l.id,name:l.name,color:fixed.label.color,description:fixed.label.description,default:false}));}
 else if(path.includes('/labels?'))v=labels.map(l=>({node_id:l.id,name:l.name,color:l.color,description:mismatch?'Different':l.description,default:l.isDefault}));
 else if(path==='repos/FIXTURE/project-canary')v={node_id:target.repositoryId,full_name:'FIXTURE/project-canary',private:true,archived:false,has_discussions:false,has_issues:true};
 else throw Error('unexpected endpoint');return {status:0,stdout:JSON.stringify(v)};}};
 function save(overrides={}){
 const audit={schema:'isolated-label-assignment-owner-audit-v1',reviewerLogin:fixed.githubLogin,auditedAt:stamp,expiresAt:new Date(current+600000).toISOString(),target:fixed,workflows:activeWorkflows.map(w=>proof(project+'/workflows/'+w.fullDatabaseId,{...w})),external:{
 repoActions:proof(repo+'/actions',{observed:[]}),repoHooks:proof(repo+'/settings/hooks',{observed:[]}),orgHooks:proof(org+'/hooks',{observed:[]}),installations:proof(org+'/installations',{observed:[]}),pollingClientReview:proof(org+'/installations',{observed:[]}),otherAutomationReview:proof(org+'/installations',{observed:[],method:'independently-reviewed-known-automation-registry',issueLabelEventsReviewed:true}),
 labelAssignmentEventModel:proof(ASSIGN_EVENT_SOURCES[1],{expectedEvents:['issues.labeled'],sources:ASSIGN_EVENT_SOURCES,noRepositoryLabelCreationExpected:true,universalNonEmissionClaim:false,autoAddReviewed:true})}};
 const text=JSON.stringify({...audit,...overrides});writeFileSync(auditPath,text,{mode:0o600});auditSha256=hash(text);return audit;}
 save();
 return {f,journal,labels,save,now:clockNow,advanceClock:ms=>{clock+=ms;},setBadIssueLabelRest(){badIssueLabelRest=true;},enableAutoAdd(){const w={id:'PWF_AUTOADD',number:7,fullDatabaseId:'123457',name:'Auto-add to project',rule:{kind:'auto-add-filtered-repo',trigger:'repository-issue-matches-filter',action:'add-to-project',repositoryId:target.repositoryId,filter:'is:issue is:open label:project-sync-test'},enabled:true,updatedAt:stamp,project:{id:target.projectId}};activeWorkflows.push(w);const {fullDatabaseId:_i,rule:_r,...row}=w;f.backing.workflows.push(row);save();},lastDoc:()=>lastDoc,writes:()=>writes,setApps:x=>{applications=x;},setBadControl:x=>{badControl=x;},setMismatch:x=>{mismatch=x;},async prepare(extra={}){const r=await prepareAuditedLabelAssignment({target:fixed,backend,callRead:async(n,a)=>{if(claimed&&expireDuringPreRead&&n==='gh_project_snapshot')clock=current+180001;return f.callRead(n,a);},auditPath,auditSha256,journal,now:clockNow,...extra});plan=r.assignmentPlan;return r;},close(){durable.close();rmSync(dir,{recursive:true,force:true});}};
}

import {generateKeyPairSync,createPublicKey,sign,verify} from 'node:crypto';
import {openCredentialStore} from './credential-store.mjs';
import {createExclusiveLabelAssignmentOwnerEntry} from './label-assignment-owner-mode.mjs';
import {createApprovalDispatcher} from './approval-dispatcher.mjs';
import {createExactWriteGate} from '../../lib/exact-write-gate.mjs';
const ctx={principal:'fixture-owner',audience:'label-assignment-fixture'},origin='https://fixture.invalid',rpID='fixture.invalid',credentialId='Zml4dHVyZQ';
async function signedSetup(tt,opts={}){
 const f=await setup(opts),dir=mkdtempSync(join(tmpdir(),'assignment-cred-')),cred=openCredentialStore(dir);
 tt.after(()=>{f.close();cred.close();rmSync(dir,{recursive:true,force:true});});
 const r=await f.prepare(),plan=r.assignmentPlan,key=generateKeyPairSync('ed25519');
 await cred.storeCredential(ctx,{id:credentialId,publicKey:new Uint8Array(key.publicKey.export({type:'spki',format:'der'})),counter:0,transports:[]});
 const config={assignmentPlan:plan,writeOnce:r.writeOnce,origin,rpID,...ctx,journal:f.journal,
  authenticateCaller:async x=>x==='caller'?ctx:null,authenticateOperator:async x=>x==='operator'?ctx:null,
  getCredential:cred.getCredential,commitCounter:cred.commitCounter,
  generateAuthenticationOptions:async({challenge})=>({challenge:challenge.toString('base64url')}),
  verifyAuthenticationResponse:async({response,expectedChallenge,expectedOrigin,expectedRPID,credential})=>{
   const verified=response.challenge===expectedChallenge&&response.origin===expectedOrigin&&response.rpID===expectedRPID&&verify(null,Buffer.from(JSON.stringify([response.challenge,response.origin,response.rpID,response.counter])),createPublicKey({key:Buffer.from(credential.publicKey),type:'spki',format:'der'}),Buffer.from(response.signature,'base64url'));
   return {verified,authenticationInfo:{userVerified:verified,newCounter:response.counter}};
  },now:f.now,ttlMs:180000};
 const entry=createExclusiveLabelAssignmentOwnerEntry(config),dispatcher=()=>createApprovalDispatcher({entries:[entry],origin,now:f.now,maxPending:1});
 const bridge=dispatcher();
 const assertion=async id=>{const rev=await bridge.review('operator',id),counter=(await cred.getCredential(ctx)).counter+1;
  return {id:credentialId,type:'public-key',challenge:rev.options.challenge,origin,rpID,counter,signature:sign(null,Buffer.from(JSON.stringify([rev.options.challenge,origin,rpID,counter])),key.privateKey).toString('base64url')};};
 return {f,plan,r,config,dispatcher,bridge,assertion};
}
test('signed exact assignment preserves controls and label catalogue, one mutation and durable replay refusal',async tt=>{
 const x=await signedSetup(tt),{f,bridge,plan}=x;
 const controls=structuredClone(f.f.backing.records.filter(r=>r.id!==fixed.issueId)),items=structuredClone(f.f.backing.items),catalogue=structuredClone(f.labels);
 assert.ok(isAuditedLabelAssignmentPlan(plan));assert.ok(isAuditedLabelAssignmentBinding(plan,x.r.writeOnce,f.journal));
 assert.throws(()=>createExclusiveLabelAssignmentOwnerEntry({...x.config,assignmentPlan:{...plan}}),/binding/);
 await assert.rejects(bridge.request('intruder','gh_issue_edit',args));
 for(const altered of [{...args,number:2},{...args,removeLabels:['bug']},{...args,title:'drift'},{...args,labels:[fixed.label.name,'bug']},{...args,state:'closed'}])await assert.rejects(bridge.request('caller','gh_issue_edit',altered));
 await assert.rejects(bridge.request('caller','gh_label_ensure',args));
 const first=await bridge.request('caller','gh_issue_edit',args);
 assert.equal((await bridge.decide('operator',first.id,{decision:'deny'})).status,'denied');assert.equal(f.writes(),0);
 const r=await bridge.request('caller','gh_issue_edit',args);
 assert.equal((await bridge.review('operator',r.id)).display.issueId,fixed.issueId);
 await assert.rejects(bridge.decide('intruder',r.id,{decision:'approve',assertion:await x.assertion(r.id)}));
 assert.equal((await bridge.decide('operator',r.id,{decision:'approve',assertion:await x.assertion(r.id)})).status,'executed');
 assert.equal(f.writes(),1);assert.equal(await f.journal.state(plan.intentKey),'verified');
 assert.deepEqual(f.f.backing.records.filter(r=>r.id!==fixed.issueId),controls);assert.deepEqual(f.f.backing.items,items);assert.deepEqual(f.labels,catalogue);
 assert.deepEqual(f.f.backing.records.find(r=>r.id===fixed.issueId).labels.nodes,[{id:fixed.labelId,name:fixed.label.name}]);
 await assert.rejects(x.dispatcher().request('caller','gh_issue_edit',args));assert.equal(f.writes(),1);
});
for(const mode of ['lost','wrongAck','expireAtClaim','expireDuringPreRead','controlDrift','extraAssign']){
 test(mode+' cannot mark assignment verified; no retry',async tt=>{
  const x=await signedSetup(tt,{[mode]:true}),r=await x.bridge.request('caller','gh_issue_edit',args);
  assert.equal((await x.bridge.decide('operator',r.id,{decision:'approve',assertion:await x.assertion(r.id)})).status,'uncertain');
  assert.equal(x.f.writes(),mode.startsWith('expire')?0:1);assert.equal(await x.f.journal.state(x.plan.intentKey),'uncertain');
  await assert.rejects(x.dispatcher().request('caller','gh_issue_edit',args));
 });
}
for(const mode of ['unverifiedCreate','wrongLabel','priorAssignment']){
 test(mode+' denies before proposal/native call',async tt=>{const f=await setup({[mode]:true});tt.after(()=>f.close());await assert.rejects(f.prepare());assert.equal(f.writes(),0);});
}
test('isolated audit rejects control placement, external apps, stale event model, inventory mismatch or incomplete page',async tt=>{
 const f=await setup();tt.after(()=>f.close());
 f.setBadControl(true);await assert.rejects(f.prepare(),/placement/);f.setBadControl(false);
 f.setMismatch(true);await assert.rejects(f.prepare(),/labels disagree/);f.setMismatch(false);
 f.f.backing.badPage=true;await assert.rejects(f.prepare(),/page incomplete/);f.f.backing.badPage=false;
 f.setApps([{id:123,app_slug:'fixture-app',repository_selection:'all',permissions:{issues:'write'},events:['issues'],updated_at:stamp,account:{login:'FIXTURE'}}]);await assert.rejects(f.prepare());f.setApps([]);
 const a=f.save();a.external.labelAssignmentEventModel.expectedEvents=['label.created'];f.save({external:a.external});await assert.rejects(f.prepare(),/issue label assignment event evidence/);
 assert.equal(f.writes(),0);
});
test('default exact gate remains locked for issue edit, counterfeit exclusive plan refused',async tt=>{
 const f=await setup();tt.after(()=>f.close());const r=await f.prepare(),p=r.assignmentPlan;
 const config={resolveScope:async()=>({allowed:true,fingerprint:'fixture'}),verifyDecision:async()=>true,invoke:async()=>{throw Error('not invoked');}};
 await assert.rejects(createExactWriteGate(config).begin(ctx,'gh_issue_edit',args),/locked/);
 assert.throws(()=>createExactWriteGate({...config,isolatedLabelAssignmentPlan:{...p}}),/capability unavailable/);
 const g=createExactWriteGate({...config,isolatedLabelAssignmentPlan:p});
 await g.begin(ctx,'gh_issue_edit',args);await assert.rejects(g.begin(ctx,'gh_project_item_add',{}),/locked/);
});


test('independent per-issue REST mismatch blocks exact assignment',async tt=>{const f=await setup();tt.after(()=>f.close());f.setBadIssueLabelRest();await assert.rejects(f.prepare(),/issue labels disagree/);assert.equal(f.writes(),0);});
test('even independently observed enabled repository auto-add workflow blocks label assignment',async tt=>{const f=await setup();tt.after(()=>f.close());f.enableAutoAdd();await assert.rejects(f.prepare(),/auto-add workflow enabled/);assert.equal(f.writes(),0);});

import {Readable} from 'node:stream';
import {randomBytes} from 'node:crypto';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {createOwnerCanaryHost} from './owner-canary-host.mjs';
for(const kind of ['verified','uncertain','expiry during read'])test('actual owner-local HTTP assignment only, signed '+kind,async tt=>{
 const f=await setup({lost:kind==='uncertain',expireDuringPreRead:kind==='expiry during read'}),dir=mkdtempSync(join(tmpdir(),'assignment-owner-cred-')),cred=openCredentialStore(dir);
 tt.after(()=>{f.close();cred.close();rmSync(dir,{recursive:true,force:true});});
 const r=await f.prepare(),p=r.assignmentPlan,ownerOrigin='https://fixture.invalid.ts.net:8445',hostname='fixture.invalid.ts.net',host=hostname+':8445',ownerLogin='fixture-owner';
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url');
 const pub=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
 await cred.storeCredential(ctx,{id,publicKey:pub,counter:0,transports:[]});
 const config={origin:ownerOrigin,ownerLogin,...ctx,connectorHost:'local-only',connectorSecret:'X'.repeat(43),grant:'Y'.repeat(32),credentialStore:cred,journal:f.journal,isolatedLabelAssignmentPlan:p,writeOnce:r.writeOnce,now:f.now};
 assert.throws(()=>createOwnerCanaryHost({...config,isolatedLabelAssignmentPlan:{...p}}),/exclusive/);
 assert.throws(()=>createOwnerCanaryHost({...config,writeOnce:async()=>{}}),/exclusive/);
 assert.throws(()=>createOwnerCanaryHost({...config,ownerLocalDatePlans:[]}),/exclusive/);
 assert.throws(()=>createOwnerCanaryHost({...config,target:{}}),/exclusive/);
 let app=createOwnerCanaryHost(config);
 async function call(side,url,payload,headers={}){
  const req=Readable.from(payload===undefined?[]:[Buffer.from(JSON.stringify(payload))]);Object.assign(req,{url,method:payload===undefined?'GET':'POST',socket:{remoteAddress:'127.0.0.1'},headers:{host:side==='connector'?'local-only':host,...(side==='connector'?{authorization:'Bearer '+'X'.repeat(43)}:{'tailscale-user-login':ownerLogin,origin:ownerOrigin}),'content-type':'application/json',...headers}});
  const res={setHeader(){},end(b){this.body=b}};await app[side](req,res);return{code:res.statusCode,data:JSON.parse(res.body)};
 }
 async function signed(review){const h=b=>createHash('sha256').update(b).digest();const data=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:review.options.challenge,origin:ownerOrigin,crossOrigin:false})),counter=(await cred.getCredential(ctx)).counter,c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([h(hostname),Buffer.from([5]),c]);return {id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:data.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,h(data)]),key.privateKey).toString('base64url')}};}
 const prepare=()=>call('operator','/api/canary/prepare',{action:'label-assignment'});
 let state=(await call('operator','/api/canary/status')).data;
 assert.deepEqual(state.configuredActions,[{id:'label-assignment',title:converted.title,issueNumber:3,labelName:fixed.label.name,intentState:null,requiresFreshPreflight:true}]);assert.equal(state.pending,null);assert.equal(state.proposalQuarantined,false);
 for(const path of ['/approval/00000000-0000-4000-8000-000000000000','/api/operator/review/00000000-0000-4000-8000-000000000000']){
  const stale=await call('operator',path);assert.equal(stale.code,409);assert.equal(stale.data.diagnostic,'REVIEW_READ_UNAVAILABLE');
 }
 assert.equal((await call('operator','/api/canary/status')).data.diagnostic,'NOT_STARTED');assert.equal(await f.journal.state(p.intentKey),null);assert.equal(f.writes(),0);
 assert.equal((await call('connector','/proposal',{name:'gh_issue_edit',arguments:args})).code,404);
 assert.equal((await call('operator','/api/canary/prepare',{action:'date-1'})).code,409);
 assert.equal((await call('operator','/api/canary/prepare',{action:'label-assignment',arguments:args})).code,409);
 assert.equal((await call('operator','/api/canary/prepare',{action:'label-assignment'},{'tailscale-user-login':'intruder'})).code,403);
 assert.equal((await call('operator','/api/canary/prepare',{action:'label-assignment'},{origin:'https://evil.invalid'})).code,403);
 let request=await prepare();assert.equal(request.code,200);assert.equal(request.data.mutated,false);assert.equal(f.writes(),0);
 const path='/api/operator/review/';assert.equal((await call('operator',path+request.data.id+'/decision',{decision:'deny'})).data.status,'denied');
 assert.equal(f.writes(),0);assert.equal(await f.journal.state(p.intentKey),null);
 assert.equal((await prepare()).code,409);assert.equal((await call('operator','/api/canary/status')).data.configuredActions[0].intentState,'unavailable');
 app=createOwnerCanaryHost(config); // separate explicit service instance; no auto-regeneration.
 request=await prepare();assert.equal(request.code,200);
 assert.equal((await prepare()).code,409);
 const review=(await call('operator',path+request.data.id)).data;
 assert.equal(review.display.issueId,fixed.issueId);assert.equal(review.display.label.id,fixed.labelId);assert.deepEqual(review.arguments,args);
 // Connector can't issue a decision even with correct assertion.
 const assertion=await signed(review);
 assert.equal((await call('connector',path+request.data.id+'/decision',{decision:'approve',assertion})).code,404);
 const receipt=(await call('operator',path+request.data.id+'/decision',{decision:'approve',assertion})).data;
 assert.equal(receipt.status,kind==='verified'?'executed':'uncertain');assert.equal(f.writes(),kind==='expiry during read'?0:1);
 state=(await call('operator','/api/canary/status')).data;assert.equal(state.pending,null);assert.equal(state.proposalQuarantined,kind!=='verified');assert.equal(state.configuredActions[0].intentState,kind==='verified'?'verified':'uncertain');
 const authoritative=state.diagnostic;assert.equal((await call('operator',path+request.data.id)).code,409);assert.equal((await call('operator','/api/canary/status')).data.diagnostic,authoritative);
 assert.equal((await prepare()).code,409);app=createOwnerCanaryHost(config);assert.equal((await prepare()).code,409);
 assert.equal((await cred.getCredential(ctx)).counter,1);
});


test('assignment preparation rejects less than five fresh audit minutes, no native call',async tt=>{
 const x=await signedSetup(tt);x.f.advanceClock(300001);
 await assert.rejects(x.bridge.request('caller','gh_issue_edit',args),/five minutes/);assert.equal(x.f.writes(),0);
});
