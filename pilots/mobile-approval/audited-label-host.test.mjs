import{test}from'node:test';import assert from'node:assert/strict';
import{createMembershipConversionReader,REPOSITORY_READ_QUERY,DRAFT_READ_QUERY}from'./membership-conversion-reader.mjs';
import{readProjectItems}from'../../lib/project-reads.mjs';
const target={owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repoOwner:'FIXTURE',repo:'private-canary',repositoryId:'R_PRIVATE'};
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}});
const record={id:'I_SOURCE',number:1,title:'Membership canary',body:'source',url:'https://github.com/FIXTURE/private-canary/issues/1',state:'OPEN',repository:{id:'R_PRIVATE'},assignees:page([]),labels:page([]),milestone:null};
const control={...record,id:'I_CONTROL',number:2,title:'Control issue',body:'control body',url:'https://github.com/FIXTURE/private-canary/issues/2'};
const converted={...record,id:'I_CREATED',number:3,title:'Conversion canary',body:'draft exact',url:'https://github.com/FIXTURE/private-canary/issues/3'};

const field={id:'PVTSSF_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,type:'ProjectV2SingleSelectField',options:[{id:'todo',name:'Todo',color:'GRAY',description:''}]};
const value={__typename:'ProjectV2ItemFieldSingleSelectValue',optionId:'todo',name:'Todo',color:'GRAY',field:{id:field.id,name:'Status'}};
const titleDef={id:'PVTF_TITLE',name:'Title',dataType:'TITLE',isIssueField:false,type:'ProjectV2Field'};
const titleValue=title=>({__typename:'ProjectV2ItemFieldTextValue',text:title,field:{id:titleDef.id,name:'Title'}});

const nativeRow=r=>({id:'PVTI_'+r.id,type:'ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:{id:r.id,number:r.number,title:r.title,body:r.body,url:r.url,state:r.state,repository:{nameWithOwner:'FIXTURE/private-canary'},__typename:'Issue'},fieldValues:page([titleValue(r.title),value,{__typename:'ProjectV2ItemFieldRepositoryValue'}])});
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
import {prepareAuditedLabelHost,isAuditedLabelBinding,isAuditedLabelPlan,LABEL_READ,LABEL_MUTATION,LABEL_EVENT_SOURCES} from './audited-label-host.mjs';
import {SOURCE_MEMBERSHIP_QUERY,WORKFLOW_UI_ID_QUERY} from './audited-membership-host.mjs';
import {openCanaryJournal} from './canary-journal.mjs';
import {mintApprovalDeadline} from '../../lib/approval-deadline.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex'),current=Date.parse('2026-12-25T15:00:00Z'),stamp=new Date(current).toISOString();
const fixed={...target,organizationId:123,githubLogin:'fixture-owner',statusFieldId:field.id,todoOptionId:'todo',label:{name:'canary-label-20261225',color:'aabbcc',description:'Disposable standalone label canary'},controls:[record,control,converted].map(r=>({id:r.id,number:r.number,title:r.title,bodySha256:hash(r.body),projectItemId:r.id===control.id?null:nativeRow(r).id}))};
const repo='https://github.com/FIXTURE/private-canary',org='https://github.com/organizations/FIXTURE/settings',project='https://github.com/orgs/FIXTURE/projects/22';
const wf=[
 ['Auto-add sub-issues to project',{kind:'auto-add-subissues',trigger:'item-has-subissues',action:'add-subissues'}],
 ['Auto-close issue',{kind:'auto-close',trigger:'status-changed',action:'close-issue',fieldId:field.id,status:'Done'}],
 ['Item added to project',{kind:'item-added',trigger:'issue-or-pull-request-added',action:'set-status',fieldId:field.id,status:'Todo',optionId:'todo'}],
 ['Item closed',{kind:'item-closed',trigger:'issue-or-pull-request-closed',action:'set-status',fieldId:field.id,status:'Done'}],
 ['Pull request linked to issue',{kind:'pull-request-linked',trigger:'pull-request-linked-to-issue',action:'set-status',fieldId:field.id,status:'In Progress'}],
 ['Pull request merged',{kind:'pull-request-merged',trigger:'pull-request-merged',action:'set-status',fieldId:field.id,status:'Done'}]
].map(([name,rule],i)=>({id:'PWF_FIXTURE_'+i,number:i+1,fullDatabaseId:String(123450+i),name,rule,enabled:true,updatedAt:stamp,project:{id:target.projectId}}));
const proof=(sourceUrl,extra={})=>({sourceUrl,evidenceSha256:'a'.repeat(64),observedAt:stamp,...extra});
const args={owner:fixed.owner,repo:fixed.repo,...fixed.label};
function setup({lost=false,wrongAck=false,expireAtClaim=false,expireDuringPreRead=false,controlDrift=false}={}){
 const f=fixture(),dir=mkdtempSync(join(tmpdir(),'label-owner-')),auditPath=join(dir,'audit.json'),durable=openCanaryJournal(dir);
 let writes=0,auditSha256,plan,applications=[],badControl=false,clock=current,claimed=false,mismatch=false;
 const labels=[{id:'LA_EXISTING',name:'bug',color:'ff0000',description:'Existing',isDefault:true}];
 const clockNow=()=>clock;
 const journal={state:k=>durable.state(k),claim:async k=>{const ok=await durable.claim(k);if(ok){claimed=true;if(expireAtClaim)clock=current+180001;}return ok;},finish:(k,x)=>durable.finish(k,x)};
 f.backing.workflows=wf.map(({fullDatabaseId:_i,rule:_r,...w})=>w);
 let lastDoc=null;
 const backend={async gql(doc,...flags){
 lastDoc=doc;const a=Object.fromEntries(flags.filter((_,i)=>i%2===1).map(v=>{const k=v.indexOf('=');return[v.slice(0,k),v.slice(k+1)];}));
 if(doc===REPOSITORY_READ_QUERY||doc===DRAFT_READ_QUERY)return f.query(doc,a);
 if(doc===WORKFLOW_UI_ID_QUERY)return {data:{node:{id:target.projectId,workflows:page(f.backing.workflows.map(w=>({...w,fullDatabaseId:wf.find(x=>x.id===w.id).fullDatabaseId})))}}};
 if(doc===SOURCE_MEMBERSHIP_QUERY){const n=f.backing.records.find(r=>r.id===a.id);assert.ok(n);const placements=f.backing.items.filter(i=>i.content.id===n.id).map(i=>({id:i.id,isArchived:false,project:{id:target.projectId}}));if(badControl&&n.id===control.id)placements.push({id:'PVTI_BAD',isArchived:false,project:{id:target.projectId}});return {data:{viewer:{login:fixed.githubLogin},node:{...n,__typename:'Issue',repository:{id:target.repositoryId,nameWithOwner:'FIXTURE/private-canary',visibility:'PRIVATE',isArchived:false,hasIssuesEnabled:true},parent:null,subIssues:page([]),subIssuesSummary:{total:0},blockedBy:page([]),blocking:page([]),closedByPullRequestsReferences:page([]),timelineItems:page([]),projectItems:page(placements)}}};}
 if(doc===LABEL_READ)return {data:{viewer:{login:fixed.githubLogin},repository:{id:target.repositoryId,nameWithOwner:'FIXTURE/private-canary',visibility:'PRIVATE',isArchived:false,hasIssuesEnabled:true,viewerPermission:'WRITE',labels:page(clone(labels))}}};
 assert.equal(doc,LABEL_MUTATION);assert.deepEqual(a,{repository:target.repositoryId,...fixed.label});assert.equal(await journal.state(plan.intentKey),'claimed');writes++;
 const label={id:'LA_CREATED',...fixed.label,isDefault:false};labels.push(label);
 if(controlDrift)f.backing.records.find(r=>r.id===control.id).title='Unexpected';
 if(lost)throw Error('fixture lost ACK');
 return {data:{createLabel:{label:{...label,id:wrongAck?'LA_OTHER':label.id}}}};
 },async gh(name,path){assert.equal(name,'api');let v;
 if(path==='orgs/FIXTURE')v={id:123,login:'FIXTURE'};
 else if(path.includes('/members?'))v=[{login:fixed.githubLogin}];
 else if(path.includes('/actions/workflows'))v={total_count:0,workflows:[]};
 else if(path.includes('/installations'))v={total_count:applications.length,installations:applications};
 else if(path.includes('/hooks'))v=[];
 else if(path.includes('/labels?'))v=labels.map(l=>({node_id:l.id,name:l.name,color:l.color,description:mismatch?'Different':l.description,default:l.isDefault}));
 else if(path==='repos/FIXTURE/private-canary')v={node_id:target.repositoryId,full_name:'FIXTURE/private-canary',private:true,archived:false,has_discussions:false,has_issues:true};
 else throw Error('unexpected endpoint');return {status:0,stdout:JSON.stringify(v)};}};
 function save(overrides={}){
 const audit={schema:'isolated-label-owner-audit-v1',reviewerLogin:fixed.githubLogin,auditedAt:stamp,expiresAt:new Date(current+600000).toISOString(),target:fixed,workflows:wf.map(w=>proof(project+'/workflows/'+w.fullDatabaseId,{...w})),external:{
 repoActions:proof(repo+'/actions',{observed:[]}),repoHooks:proof(repo+'/settings/hooks',{observed:[]}),orgHooks:proof(org+'/hooks',{observed:[]}),installations:proof(org+'/installations',{observed:[]}),pollingClientReview:proof(org+'/installations',{observed:[]}),otherAutomationReview:proof(org+'/installations',{observed:[],method:'independently-reviewed-known-automation-registry',labelEventsReviewed:true}),
 labelEventModel:proof(LABEL_EVENT_SOURCES[2],{expectedEvents:['label.created'],sources:LABEL_EVENT_SOURCES,noIssueAssignmentExpected:true,universalNonEmissionClaim:false})}};
 const text=JSON.stringify({...audit,...overrides});writeFileSync(auditPath,text,{mode:0o600});auditSha256=hash(text);return audit;}
 save();
 return {f,journal,labels,save,now:clockNow,lastDoc:()=>lastDoc,writes:()=>writes,setApps:x=>{applications=x;},setBadControl:x=>{badControl=x;},setMismatch:x=>{mismatch=x;},async prepare(extra={}){const r=await prepareAuditedLabelHost({target:fixed,backend,callRead:async(n,a)=>{if(claimed&&expireDuringPreRead&&n==='gh_project_snapshot')clock=current+180001;return f.callRead(n,a);},auditPath,auditSha256,journal,now:clockNow,...extra});plan=r.labelPlan;return r;},close(){durable.close();rmSync(dir,{recursive:true,force:true});}};
}
test('actual audited reader, exact control #2, immutable label ID, post-claim deadline and no mutation until claim',async()=>{
 const f=setup();try{const r=await f.prepare(),p=r.labelPlan;const controls=clone(f.f.backing.records),items=clone(f.f.backing.items);assert.equal(r.preflight.verifiedReadOnly,true);assert.equal(isAuditedLabelPlan(p),true);assert.equal(isAuditedLabelBinding({...p},r.writeOnce,f.journal),false);assert.equal(isAuditedLabelBinding(p,r.writeOnce,{}),false);assert.equal(isAuditedLabelBinding(p,r.writeOnce,f.journal),true);assert.throws(()=>p.validate(p.operation,{...args,color:'111111'}));await assert.rejects(r.writeOnce(p.operation,args,mintApprovalDeadline(current+180000,f.now)),/durable/);assert.equal(f.writes(),0);
 assert.equal(await f.journal.claim(p.intentKey),true);const ack=await r.writeOnce(p.operation,args,mintApprovalDeadline(current+180000,f.now));const read=await p.read();assert.equal(p.verifyAcknowledgement(ack,read),true);assert.equal(f.writes(),1);assert.deepEqual(f.f.backing.records,controls);assert.deepEqual(f.f.backing.items,items);assert.equal(await f.journal.finish(p.intentKey,'verified'),true);await assert.rejects(r.writeOnce(p.operation,args,mintApprovalDeadline(current+180000,f.now)),/durable/);
 }finally{f.close();}
});
for(const mode of ['expireAtClaim','expireDuringPreRead'])test(mode+' blocks native label mutation',async()=>{const f=setup({[mode]:true});try{const r=await f.prepare(),p=r.labelPlan,deadline=mintApprovalDeadline(current+180000,f.now);await f.journal.claim(p.intentKey);await assert.rejects(r.writeOnce(p.operation,args,deadline),/deadline/);assert.equal(f.writes(),0);}finally{f.close();}});
for(const mode of ['lost','wrongAck','controlDrift'])test(mode+' cannot report verified label',async()=>{const f=setup({[mode]:true});try{const r=await f.prepare(),p=r.labelPlan;await f.journal.claim(p.intentKey);let ack;try{ack=await r.writeOnce(p.operation,args,mintApprovalDeadline(current+180000,f.now));}catch{}let confirmed=false;try{confirmed=p.verifyAcknowledgement(ack,await p.read());}catch{}assert.equal(confirmed,false);assert.equal(f.writes(),1);await f.journal.finish(p.intentKey,'uncertain');await assert.rejects(r.writeOnce(p.operation,args,mintApprovalDeadline(current+180000,f.now)),/durable/);}finally{f.close();}});
test('partial, wrong #2 placement, changed label inventory and existing label deny before native mutation',async()=>{const f=setup();try{f.setBadControl(true);await assert.rejects(f.prepare(),/control placement/);f.setBadControl(false);f.setMismatch(true);await assert.rejects(f.prepare(),/labels disagree/);f.setMismatch(false);f.f.backing.badPage=true;await assert.rejects(f.prepare(),/page incomplete/);f.f.backing.badPage=false;f.labels.push({id:'LA_DUP',...fixed.label,isDefault:false});await assert.rejects(f.prepare(),/existing label/);assert.equal(f.writes(),0);}finally{f.close();}});


import {generateKeyPairSync,sign,randomBytes} from 'node:crypto';
import {Readable} from 'node:stream';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {createOwnerCanaryHost} from './owner-canary-host.mjs';
import {createExactWriteGate} from '../../lib/exact-write-gate.mjs';
const origin='https://fixture.invalid.ts.net:8445',host='fixture.invalid.ts.net:8445',connectorHost='local-only',ownerLogin='fixture-owner',secret='X'.repeat(43),grant='Y'.repeat(32);
function fixtureAuth(){
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url'),pub=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));let counter=0;const h=b=>createHash('sha256').update(b).digest();
 return {store:{getCredential:async()=>({id,publicKey:pub,counter}),storeCredential:async()=>false,commitCounter:async(_c,k,old,next)=>{if(k!==id||counter!==old)return false;counter=next;return true;}},sign(review){const data=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:review.options.challenge,origin,crossOrigin:false})),c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([h('fixture.invalid.ts.net'),Buffer.from([5]),c]);return {id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:data.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,h(data)]),key.privateKey).toString('base64url')}};}};
}

for(const kind of ['verified','lost ACK','wrong ACK','expiry at claim','expiry during pre-read','control drift'])test('actual owner route signed exact label: '+kind,async()=>{
 const blocked=['expiry at claim','expiry during pre-read'].includes(kind),f=setup({lost:kind==='lost ACK',wrongAck:kind==='wrong ACK',expireAtClaim:kind==='expiry at claim',expireDuringPreRead:kind==='expiry during pre-read',controlDrift:kind==='control drift'});
 try{
 const r=await f.prepare(),p=r.labelPlan,auth=fixtureAuth(),cfg={origin,ownerLogin,principal:'fixture',audience:'fixture',connectorHost,connectorSecret:secret,grant,credentialStore:auth.store,journal:f.journal,writeOnce:r.writeOnce,now:f.now};
 assert.throws(()=>createOwnerCanaryHost({...cfg,isolatedLabelPlan:{...p}}),/exclusive audited/);
 assert.throws(()=>createOwnerCanaryHost({...cfg,isolatedLabelPlan:p,writeOnce:async()=>{}}),/exclusive audited/);
 assert.throws(()=>createOwnerCanaryHost({...cfg,isolatedLabelPlan:p,journal:{...f.journal}}),/exclusive audited/);
 let app=createOwnerCanaryHost({...cfg,isolatedLabelPlan:p});
 async function call(side,url,body){const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);Object.assign(req,{url,method:body===undefined?'GET':'POST',socket:{remoteAddress:'127.0.0.1'},headers:{host:side==='connector'?connectorHost:host,...(side==='connector'?{authorization:'Bearer '+secret}:{'tailscale-user-login':ownerLogin,origin}),'content-type':'application/json'}});const res={setHeader(){},end(b){this.body=b}};await app[side](req,res);return {code:res.statusCode,data:JSON.parse(res.body)};}
 const request=()=>call('connector','/proposal',{name:p.operation,arguments:args});
 assert.equal((await call('connector','/proposal',{name:'gh_project_item_add',arguments:{owner:target.owner,number:target.number,url:record.url}})).code,409);
 assert.equal((await call('connector','/proposal',{name:p.operation,arguments:{...args,repo:'wrong'}})).code,409);
 let q=(await request()).data,path='/api/operator/review/'+q.id;assert.equal((await call('operator',path+'/decision',{decision:'deny'})).data.status,'denied');assert.equal(f.writes(),0);assert.equal(await f.journal.state(p.intentKey),null);
 q=(await request()).data;path='/api/operator/review/'+q.id;const review=(await call('operator',path)).data,assertion=auth.sign(review);assert.deepEqual(review.display.newLabel,fixed.label);assert.equal(review.display.controls.find(x=>x.number===2).projectItemId,null);
 assert.equal((await call('connector',path+'/decision',{decision:'approve',assertion})).code,404);
 const decision=(await call('operator',path+'/decision',{decision:'approve',assertion})).data.status;assert.equal(decision,kind==='verified'?'executed':'uncertain');
 assert.equal(f.writes(),blocked?0:1);assert.equal(await f.journal.state(p.intentKey),kind==='verified'?'verified':'uncertain');
 assert.equal((await request()).code,409);app=createOwnerCanaryHost({...cfg,isolatedLabelPlan:p});assert.equal((await request()).code,409);
 }finally{f.close();}
});
test('default exact gate rejects gh_label_ensure; only branded exclusive plan qualifies',async()=>{
 const f=setup();try{const r=await f.prepare(),p=r.labelPlan,ctx={principal:'fixture',audience:'fixture'},config={resolveScope:async()=>({allowed:true,fingerprint:'fixture'}),verifyDecision:async()=>true,invoke:async()=>{throw Error('not invoked');}};
 await assert.rejects(createExactWriteGate(config).begin(ctx,p.operation,args),/locked/);
 assert.throws(()=>createExactWriteGate({...config,isolatedLabelPlan:{...p}}),/capability unavailable/);
 const gate=createExactWriteGate({...config,isolatedLabelPlan:p});await gate.begin(ctx,p.operation,args);await assert.rejects(gate.begin(ctx,'gh_project_item_add',{owner:target.owner,number:target.number,url:record.url}),/locked/);
 }finally{f.close();}
});

test('external receiver or stale event evidence blocks label preparation',async()=>{const f=setup();try{
 f.setApps([{id:123,app_slug:'fixture-app',repository_selection:'all',permissions:{issues:'write'},events:['label'],updated_at:stamp,account:{login:'FIXTURE'}}]);
 await assert.rejects(f.prepare());f.setApps([]);
 const a=f.save();a.external.labelEventModel.expectedEvents=['issues.opened'];f.save({external:a.external});await assert.rejects(f.prepare(),/label-specific event evidence/);assert.equal(f.writes(),0);
 }finally{f.close();}});

import {createApprovalProposalSurface} from '../../lib/approval-proposal-surface.mjs';
import {readFileSync} from 'node:fs';
test('exclusive proposal surface forwards only one exact label review through authenticated owner route',async()=>{
 const f=setup();try{const p=await f.prepare(),auth=fixtureAuth(),cfg={origin,ownerLogin,principal:'fixture',audience:'fixture',connectorHost,connectorSecret:secret,grant,credentialStore:auth.store,journal:f.journal,writeOnce:p.writeOnce,now:f.now,isolatedLabelPlan:p.labelPlan};
 const app=createOwnerCanaryHost(cfg),transport={fixture:true},session={fixtureSession:true};
 const protectedTools=JSON.parse(readFileSync(new URL('../../contracts/tools.json',import.meta.url))).tools;
 const settings={protectedTools,protectedRead:async()=>({readOnly:true}),authenticatedSession:async t=>t===transport?session:null,bridge:{request:async(s,n,a)=>{
  assert.equal(s,session);const req=Readable.from([Buffer.from(JSON.stringify({name:n,arguments:a}))]);Object.assign(req,{url:'/proposal',method:'POST',socket:{remoteAddress:'127.0.0.1'},headers:{host:connectorHost,authorization:'Bearer '+secret,'content-type':'application/json'}});const res={setHeader(){},end(value){this.body=value}};await app.connector(req,res);if(res.statusCode!==200)throw Error('owner refused exact scope');return JSON.parse(res.body);
 }}};
 const defaultSurface=createApprovalProposalSurface(settings);await assert.rejects(defaultSurface.call({name:'gh_label_ensure',arguments:args},transport),/locked/);
 assert.throws(()=>createApprovalProposalSurface({...settings,enableLabelCreate:true,proposalOperations:['gh_label_ensure','gh_project_item_add']}),/configuration/);
 const surface=createApprovalProposalSurface({...settings,enableLabelCreate:true,proposalOperations:['gh_label_ensure']});
 assert.equal(surface.listTools().tools.length,61);assert.deepEqual(await surface.call({name:'gh_auth_status'},transport),{readOnly:true});
 await assert.rejects(surface.call({name:'gh_project_item_add',arguments:{}},transport),/locked/);
 await assert.rejects(surface.call({name:'gh_label_ensure',arguments:args},{}),/caller not established/);
 await assert.rejects(surface.call({name:'gh_label_ensure',arguments:{...args,assignTo:2}},transport),/payload/);
 await assert.rejects(surface.call({name:'gh_label_ensure',arguments:{...args,repo:'other'}},transport),/owner refused/);
 const response=await surface.call({name:'gh_label_ensure',arguments:args},transport),value=JSON.parse(response.content[0].text);assert.equal(value.mutated,false);assert.equal(value.requiresIndependentOwnerApproval,true);assert.match(value.approvalUrl,/^https:\/\/fixture\.invalid\.ts\.net:8445\/approval\//);assert.equal(f.writes(),0);
 }finally{f.close();}
});
