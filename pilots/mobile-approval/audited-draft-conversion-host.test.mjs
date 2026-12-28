import{test}from'node:test';import assert from'node:assert/strict';
import{createMembershipConversionReader,REPOSITORY_READ_QUERY,DRAFT_READ_QUERY}from'./membership-conversion-reader.mjs';
import{readProjectItems}from'../../lib/project-reads.mjs';
const target={owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repoOwner:'FIXTURE',repo:'private-canary',repositoryId:'R_PRIVATE'};
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}});
const record={id:'I_SOURCE',number:1,title:'Membership canary',body:'source',url:'https://github.com/FIXTURE/private-canary/issues/1',state:'OPEN',repository:{id:'R_PRIVATE'},assignees:page([]),labels:page([]),milestone:null};
const control={...record,id:'I_CONTROL',number:2,title:'Control issue',body:'control body',url:'https://github.com/FIXTURE/private-canary/issues/2'};
const converted={...record,id:'I_CREATED',number:3,title:'Conversion canary',body:'draft exact',url:'https://github.com/FIXTURE/private-canary/issues/3'};
const draft={id:'DI_SOURCE',title:'Conversion canary',body:'draft exact',__typename:'DraftIssue'};
const field={id:'PVTSSF_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,type:'ProjectV2SingleSelectField',options:[{id:'todo',name:'Todo',color:'GRAY',description:''}]};
const value={__typename:'ProjectV2ItemFieldSingleSelectValue',optionId:'todo',name:'Todo',color:'GRAY',field:{id:field.id,name:'Status'}};
const titleDef={id:'PVTF_TITLE',name:'Title',dataType:'TITLE',isIssueField:false,type:'ProjectV2Field'};
const titleValue=title=>({__typename:'ProjectV2ItemFieldTextValue',text:title,field:{id:titleDef.id,name:'Title'}});
const draftRow={id:'PVTI_DRAFT',type:'DRAFT_ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:draft,fieldValues:page([titleValue(draft.title),value])};
const nativeRow=r=>({id:'PVTI_'+r.id,type:'ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:{id:r.id,number:r.number,title:r.title,body:r.body,url:r.url,state:r.state,repository:{nameWithOwner:'FIXTURE/private-canary'},__typename:'Issue'},fieldValues:page([titleValue(r.title),value,{__typename:'ProjectV2ItemFieldRepositoryValue'}])});
const clone=structuredClone;
function fixture(){
 const backing={items:[nativeRow(record),clone(draftRow)],records:[clone(record),clone(control)],fields:[clone(field),clone(titleDef)],views:[],workflows:[],repoId:target.repositoryId,visibility:'PRIVATE',audit:true,external:true,calls:[],draftAssignees:[],changeOnRead:false};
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

import {createHash,generateKeyPairSync,sign,randomBytes} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {prepareAuditedDraftConversionHost,CONVERSION_EVENT_SOURCES} from './audited-draft-conversion-host.mjs';
import {SOURCE_MEMBERSHIP_QUERY,WORKFLOW_UI_ID_QUERY} from './audited-membership-host.mjs';
import {createOwnerCanaryHost} from './owner-canary-host.mjs';
import {openCanaryJournal} from './canary-journal.mjs';
import {CONVERSION_MUTATION} from './membership-conversion-writer.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex'),current=Date.parse('2026-12-25T15:00:00Z'),stamp=new Date(current).toISOString();
const member={id:record.id,number:record.number,title:record.title,bodySha256:hash(record.body),itemId:'PVTI_'+record.id};
const fixed={...target,organizationId:123,githubLogin:'fixture-owner',itemId:draftRow.id,draftId:draft.id,title:draft.title,body:draft.body,titleFieldId:titleDef.id,statusFieldId:field.id,todoOptionId:'todo',member,control:{id:control.id,number:control.number,title:control.title,bodySha256:hash(control.body)}};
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
function setup({lost=false,expireAtClaim=false,expireDuringPreRead=false,expireAfterNativeStarts=false}={}){
 const f=fixture(),dir=mkdtempSync(join(tmpdir(),'conversion-owner-')),auditFile=join(dir,'audit.json'),durable=openCanaryJournal(dir);let writes=0,auditSha256,plan,applications=[],badControl=false,clock=current,claimed=false;const clockNow=()=>clock;
 const journal={state:k=>durable.state(k),claim:async k=>{const ok=await durable.claim(k);if(ok){claimed=true;if(expireAtClaim)clock=current+180001;}return ok;},finish:(k,x)=>durable.finish(k,x)};
 f.backing.workflows=wf.map(({fullDatabaseId:_i,rule:_r,...w})=>w);
 const backend={async gql(doc,...flags){
 const args=Object.fromEntries(flags.filter((_,i)=>i%2===1).map(v=>{const k=v.indexOf('=');return[v.slice(0,k),v.slice(k+1)];}));
 if(doc===REPOSITORY_READ_QUERY||doc===DRAFT_READ_QUERY)return f.query(doc,args);
 if(doc===WORKFLOW_UI_ID_QUERY)return {data:{node:{id:target.projectId,workflows:page(f.backing.workflows.map(w=>({...w,fullDatabaseId:wf.find(a=>a.id===w.id).fullDatabaseId})))}}};
 if(doc===SOURCE_MEMBERSHIP_QUERY){const n=f.backing.records.find(r=>r.id===args.id);assert.ok(n);const placements=f.backing.items.filter(i=>i.content.id===n.id).map(i=>({id:i.id,isArchived:false,project:{id:target.projectId}}));if(badControl&&n.id===control.id)placements.push({id:'PVTI_BAD',isArchived:false,project:{id:target.projectId}});return {data:{viewer:{login:fixed.githubLogin},node:{...n,__typename:'Issue',repository:{id:target.repositoryId,nameWithOwner:'FIXTURE/private-canary',visibility:'PRIVATE',isArchived:false,hasIssuesEnabled:true},parent:null,subIssues:page([]),subIssuesSummary:{total:0},blockedBy:page([]),blocking:page([]),closedByPullRequestsReferences:page([]),timelineItems:page([]),projectItems:page(placements)}}};}
 assert.equal(doc,CONVERSION_MUTATION);assert.deepEqual(args,{item:draftRow.id,repository:target.repositoryId});assert.equal(await journal.state(plan.intentKey),'claimed');writes++;if(expireAfterNativeStarts)clock=current+180001;f.backing.items[1]={...nativeRow(converted),id:draftRow.id};f.backing.records.push(converted);if(lost)throw Error('fixture lost ack');return {data:{convertProjectV2DraftIssueItemToIssue:{item:{id:draftRow.id,content:{number:converted.number,url:converted.url}}}}};
 },async gh(name,path){assert.equal(name,'api');let v;
 if(path==='orgs/FIXTURE')v={id:123,login:'FIXTURE'};
 else if(path.includes('/members?'))v=[{login:fixed.githubLogin}];
 else if(path.includes('/actions/workflows'))v={total_count:0,workflows:[]};
 else if(path.includes('/installations'))v={total_count:applications.length,installations:applications};
 else if(path.includes('/hooks'))v=[];
 else throw Error('unexpected endpoint');return {status:0,stdout:JSON.stringify(v)};}};
 function save(overrides={}){
 const audit={schema:'isolated-conversion-owner-audit-v1',reviewerLogin:fixed.githubLogin,auditedAt:stamp,expiresAt:new Date(current+600000).toISOString(),target:fixed,workflows:wf.map(w=>proof(project+'/workflows/'+w.fullDatabaseId,{...w})),external:{
 repoActions:proof(repo+'/actions',{observed:[]}),repoHooks:proof(repo+'/settings/hooks',{observed:[]}),orgHooks:proof(org+'/hooks',{observed:[]}),installations:proof(org+'/installations',{observed:[]}),pollingClientReview:proof(org+'/installations',{observed:[]}),
 otherAutomationReview:proof(org+'/installations',{observed:[],method:'independently-reviewed-known-automation-registry',conversionEventsReviewed:true}),
 conversionEventModel:proof(CONVERSION_EVENT_SOURCES[0],{expectedEvents:['issues.opened','projects_v2_item.converted'],possiblyAdditionalProjectEvents:['projects_v2_item.created','projects_v2_item.edited'],newRepositoryIssueExpected:true,universalNonEmissionClaim:false,sources:CONVERSION_EVENT_SOURCES})}};
 const text=JSON.stringify({...audit,...overrides});writeFileSync(auditFile,text,{mode:0o600});auditSha256=hash(text);return audit;}
 save();
 return {f,journal,save,now:clockNow,writes:()=>writes,setApps:x=>{applications=x;},setBadControl:x=>{badControl=x;},async prepare(extra={}){const r=await prepareAuditedDraftConversionHost({target:fixed,backend,callRead:async(n,a)=>{if(claimed&&expireDuringPreRead&&n==='gh_project_snapshot')clock=current+180001;return f.callRead(n,a);},auditFile,auditSha256,journal,now:clockNow,...extra});plan=r.conversionPlan;return r;},close(){durable.close();rmSync(dir,{recursive:true,force:true});}};
}
const origin='https://fixture.invalid.ts.net:8445',host='fixture.invalid.ts.net:8445',connectorHost='local-only',ownerLogin='fixture-owner',secret='X'.repeat(43),grant='Y'.repeat(32),args={itemId:draftRow.id,repoOwner:target.repoOwner,repo:target.repo};
function fixtureAuth(){
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url'),pub=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));let counter=0;const h=b=>createHash('sha256').update(b).digest();
 return {store:{getCredential:async()=>({id,publicKey:pub,counter}),storeCredential:async()=>false,commitCounter:async(_c,k,old,next)=>{if(k!==id||counter!==old)return false;counter=next;return true;}},sign(review){const data=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:review.options.challenge,origin,crossOrigin:false})),c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([h('fixture.invalid.ts.net'),Buffer.from([5]),c]);return {id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:data.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,h(data)]),key.privateKey).toString('base64url')}};}};
}
for(const kind of ['verified','lost ack','expiry at claim','expiry during pre-read','expiry after native begins'])test('audited conversion actual owner route, signed decision, durable claim and no replay: '+kind,async()=>{
 const lost=kind==='lost ack',blocked=['expiry at claim','expiry during pre-read'].includes(kind),f=setup({lost,expireAtClaim:kind==='expiry at claim',expireDuringPreRead:kind==='expiry during pre-read',expireAfterNativeStarts:kind==='expiry after native begins'});try{
 const r=await f.prepare(),p=r.conversionPlan,auth=fixtureAuth(),cfg={origin,ownerLogin,principal:'fixture',audience:'fixture',connectorHost,connectorSecret:secret,grant,credentialStore:auth.store,journal:f.journal,writeOnce:r.writeOnce,now:f.now};
 assert.equal(r.preflight.verifiedReadOnly,true);await assert.rejects(r.writeOnce(p.operation,args),/durable conversion claim/);
 assert.throws(()=>createOwnerCanaryHost({...cfg,isolatedConversionPlan:{...p}}),/exclusive audited/);
 assert.throws(()=>createOwnerCanaryHost({...cfg,isolatedConversionPlan:p,writeOnce:async()=>{}}),/exclusive audited/);
 assert.throws(()=>createOwnerCanaryHost({...cfg,isolatedConversionPlan:p,journal:{...f.journal}}),/exclusive audited/);
 let app=createOwnerCanaryHost({...cfg,isolatedConversionPlan:p});
 async function call(side,url,body){const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);Object.assign(req,{url,method:body===undefined?'GET':'POST',socket:{remoteAddress:'127.0.0.1'},headers:{host:side==='connector'?connectorHost:host,...(side==='connector'?{authorization:'Bearer '+secret}:{'tailscale-user-login':ownerLogin,origin}),'content-type':'application/json'}});const res={setHeader(){},end(b){this.body=b}};await app[side](req,res);return {code:res.statusCode,data:JSON.parse(res.body)};}
 const request=()=>call('connector','/proposal',{name:p.operation,arguments:args});
 assert.equal((await call('connector','/proposal',{name:'gh_project_item_add',arguments:{owner:target.owner,number:target.number,url:record.url}})).code,409);
 assert.equal((await call('connector','/proposal',{name:p.operation,arguments:{...args,repo:'wrong'}})).code,409);
 let q=(await request()).data,path='/api/operator/review/'+q.id;assert.equal((await call('operator',path+'/decision',{decision:'deny'})).data.status,'denied');assert.equal(f.writes(),0);assert.equal(await f.journal.state(p.intentKey),null);
 q=(await request()).data;path='/api/operator/review/'+q.id;const review=(await call('operator',path)).data,assertion=auth.sign(review);assert.equal(review.display.body,draft.body);assert.equal((await call('connector',path+'/decision',{decision:'approve',assertion})).code,404);
 assert.equal((await call('operator',path+'/decision',{decision:'approve',assertion})).data.status,lost||blocked?'uncertain':'executed');assert.equal(f.writes(),blocked?0:1);assert.equal(await f.journal.state(p.intentKey),lost||blocked?'uncertain':'verified');assert.equal((await p.read()).after,!blocked);assert.equal(f.f.backing.items[0].id,member.itemId);
 assert.equal((await request()).code,409);app=createOwnerCanaryHost({...cfg,isolatedConversionPlan:p});assert.equal((await request()).code,409);assert.equal(f.writes(),blocked?0:1);
 }finally{f.close();}
});
test('conversion rejects stale/incomplete audit, receiver or control drift',async()=>{const f=setup();try{
 await assert.rejects(f.prepare({auditSha256:'b'.repeat(64)}),/checksum/);
 const a=f.save();a.external.conversionEventModel.expectedEvents=['projects_v2_item.converted'];f.save({external:a.external});await assert.rejects(f.prepare(),/event evidence/);f.save();
 f.setBadControl(true);await assert.rejects(f.prepare(),/off-project/);f.setBadControl(false);
 f.setApps([{id:1}]);await assert.rejects(f.prepare());f.setApps([]);
 f.f.backing.items[1].content.title='drift';await assert.rejects(f.prepare());assert.equal(f.writes(),0);
 }finally{f.close();}});
