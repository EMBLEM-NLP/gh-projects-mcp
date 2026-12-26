import{test}from'node:test';import assert from'node:assert/strict';
import{createMembershipConversionReader,REPOSITORY_READ_QUERY,DRAFT_READ_QUERY}from'./membership-conversion-reader.mjs';
import{createMembershipAddPlan,createDraftConversionPlan}from'./membership-conversion-plan.mjs';
import{readProjectItems}from'../../lib/project-reads.mjs';
const target={owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repoOwner:'FIXTURE',repo:'private-canary',repositoryId:'R_PRIVATE'};
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}});
const record={id:'I_SOURCE',number:1,title:'Membership canary',body:'source',url:'https://github.com/FIXTURE/private-canary/issues/1',state:'OPEN',repository:{id:'R_PRIVATE'},assignees:page([]),labels:page([]),milestone:null};
const _converted={...record,id:'I_CREATED',number:2,title:'Conversion canary',body:'draft exact',url:'https://github.com/FIXTURE/private-canary/issues/2'};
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
 return {backing,readState,callRead,query};
}
const _add=f=>createMembershipAddPlan({target:{...target,contentId:record.id,kind:'ISSUE',contentNumber:1,expectedProjectFieldValues:newFields},readState:f.readState});
const _conv=f=>createDraftConversionPlan({target:{...target,itemId:draftRow.id,draftId:draft.id,title:draft.title,body:draft.body},readState:f.readState});
const _encode=v=>({content:[{type:'text',text:JSON.stringify(v)}]});

import {createHash,generateKeyPairSync,sign,verify} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareAuditedMembershipHost,SOURCE_MEMBERSHIP_QUERY,WORKFLOW_UI_ID_QUERY} from './audited-membership-host.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
import {createApprovalDispatcher} from './approval-dispatcher.mjs';
import {openCanaryJournal} from './canary-journal.mjs';
import {MEMBERSHIP_MUTATION} from './membership-conversion-writer.mjs';
const digest=x=>createHash('sha256').update(x).digest('hex');
const current=Date.parse('2026-12-25T15:00:00Z'),now=()=>current;
const titleDef={id:'PVTF_TITLE',name:'Title',dataType:'TITLE',isIssueField:false,type:'ProjectV2Field'};
const titleValue=title=>({__typename:'ProjectV2ItemFieldTextValue',text:title,field:{id:titleDef.id,name:'Title'}});
const fixed={...target,titleFieldId:titleDef.id,kind:'ISSUE',contentId:record.id,contentNumber:record.number,title:record.title,bodySha256:digest(record.body),statusFieldId:field.id,todoOptionId:value.optionId,githubLogin:'owner-login'};
const scope='https://github.com/FIXTURE/private-canary',org='https://github.com/organizations/FIXTURE/settings',project='https://github.com/orgs/FIXTURE/projects/22';
const stamp='2026-12-24T00:00:00Z';
const wf={id:'PWF_W1',number:6,name:'Item added to project',enabled:true,createdAt:stamp,updatedAt:stamp,project:{id:target.projectId,url:project}};
const fullDatabaseId='139829004';
const app={id:123,app_id:456,app_slug:'fixture-connector',repository_selection:'all',permissions:{issues:'write'},events:['issues'],updated_at:stamp,suspended_at:null};
const proof=(sourceUrl,extra={})=>({sourceUrl,evidenceSha256:'a'.repeat(64),observedAt:new Date(current).toISOString(),...extra});
const norm=x=>({id:x.id,appId:x.app_id,slug:x.app_slug,repositorySelection:x.repository_selection,permissions:x.permissions,events:[...x.events].sort(),updatedAt:x.updated_at,suspendedAt:x.suspended_at});
const eventSources=['https://docs.github.com/en/webhooks/webhook-events-and-payloads#projects_v2_item','https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-items-in-your-project/adding-items-to-your-project','https://github.blog/changelog/2022-06-02-the-new-github-issues-june-2nd-update/','https://github.com/octokit/webhooks/blob/main/payload-schemas/api.github.com/projects_v2_item/created.schema.json','https://github.com/octokit/webhooks/blob/main/payload-schemas/api.github.com/projects_v2_item/edited.schema.json'];
function auditedFixture(){
 const f=fixture(),directory=mkdtempSync(join(tmpdir(),'membership-owner-audit-test-')),file=join(directory,'audit.json');
 const journal=openCanaryJournal(directory);f.backing.workflows=[clone(wf)];f.backing.fields.push(titleDef);f.backing.items[0].fieldValues=page([...f.backing.items[0].fieldValues.nodes,titleValue(draft.title)]);let calls=0,auditHash,settings={fullDatabaseId,apps:[clone(app)],repoActions:[],repoHooks:[],orgHooks:[],labels:[],subIssues:[],links:[],badAuth:false};
 const native={gql:async(doc,...flags)=>{
   const values=Object.fromEntries(flags.filter((v,i)=>i%2===1).map(v=>{const j=v.indexOf('=');return [v.slice(0,j),v.slice(j+1)];}));
   if(doc===SOURCE_MEMBERSHIP_QUERY){assert.deepEqual(values,{id:record.id});return {data:{viewer:{login:settings.badAuth?'other-account':fixed.githubLogin},node:{__typename:'Issue',id:record.id,title:record.title,body:record.body,number:record.number,url:record.url,state:'OPEN',repository:{id:fixed.repositoryId,nameWithOwner:fixed.repoOwner+'/'+fixed.repo,visibility:'PRIVATE',isArchived:false,hasIssuesEnabled:true},parent:null,subIssues:page(settings.subIssues),subIssuesSummary:{total:settings.subIssues.length},labels:page(settings.labels),assignees:page([]),milestone:null,blockedBy:page([]),blocking:page([]),closedByPullRequestsReferences:page(settings.links),timelineItems:page([]),projectItems:page(f.backing.items.filter(x=>x.content.id===record.id).map(i=>({id:i.id,isArchived:false,project:{id:fixed.projectId}})))}}};}
   if(doc===WORKFLOW_UI_ID_QUERY){assert.deepEqual(values,{id:fixed.projectId});return {data:{node:{id:fixed.projectId,workflows:page(f.backing.workflows.map(w=>({...w,fullDatabaseId:settings.fullDatabaseId})))}}};}
   if(doc===MEMBERSHIP_MUTATION){calls++;assert.deepEqual(values,{project:fixed.projectId,content:fixed.contentId});const row=nativeRow(record);row.fieldValues=page([...row.fieldValues.nodes,titleValue(record.title)]);f.backing.items.push(row);return {data:{addProjectV2ItemById:{item:{id:'PVTI_I_SOURCE'}}}};}
   return f.query(doc,values);
 },gh:async(name,path)=>{
   assert.equal(name,'api');
   const data=path.includes('/actions/workflows')?{total_count:settings.repoActions.length,workflows:settings.repoActions}:path.includes('/installations')?{total_count:settings.apps.length,installations:settings.apps}:path.startsWith('repos/')&&path.includes('/hooks')?settings.repoHooks:path.startsWith('orgs/')&&path.includes('/hooks')?settings.orgHooks:null;
   assert.notEqual(data,null);return {status:0,stdout:JSON.stringify(data)};
 }};
 function save(overrides={}){
  const audit={schema:'membership-owner-audit-v1',reviewerLogin:fixed.githubLogin,auditedAt:new Date(current).toISOString(),expiresAt:new Date(current+600000).toISOString(),target:fixed,expectedProjectFieldValues:{...newFields,[titleDef.id]:{type:'ProjectV2ItemFieldTextValue',text:record.title}},
   workflows:[proof(project+'/workflows/'+fullDatabaseId,{id:wf.id,number:wf.number,fullDatabaseId,name:wf.name,enabled:wf.enabled,updatedAt:wf.updatedAt,rule:{kind:'item-added',trigger:'issue-or-pull-request-added',action:'set-status',fieldId:field.id,status:'Todo',optionId:value.optionId}})],external:{
    repoActions:proof(scope+'/actions',{observed:[]}),repoHooks:proof(scope+'/settings/hooks',{observed:[]}),orgHooks:proof(org+'/hooks',{observed:[]}),installations:proof(org+'/installations',{observed:settings.apps.map(norm)}),
    pollingClientReview:proof(org+'/installations',{observed:settings.apps.map(a=>proof(org+'/installations/'+a.id,{id:a.id,appSlug:a.app_slug,installationUpdatedAt:a.updated_at,method:'reviewed-client-configuration-excludes-project-and-source'}))}),
    otherAutomationReview:proof(org+'/installations',{method:'independently-reviewed-known-automation-registry',observed:[]}),
    membershipEventModel:proof(eventSources[0],{expectedEvents:['projects_v2_item'],expectedActions:['created','edited'],excludedRepositoryMutationKinds:['issue-content','label','assignee','milestone','sub-issue','linked-pull-request','dependency'],sources:eventSources})
   }};
  const body=JSON.stringify({...audit,...overrides});writeFileSync(file,body,{mode:0o600});auditHash=digest(body);return audit;
 }
 save();
 const prepare=(overrides={})=>prepareAuditedMembershipHost({target:fixed,backend:native,callRead:f.callRead,auditFile:file,auditSha256:auditHash,journal,now,...overrides});
 return {f,settings,directory,file,journal,save,prepare,calls:()=>calls,close(){journal.close();rmSync(directory,{recursive:true,force:true});}};
}
test('read-only audited runtime preflight refuses unclaimed direct invocation; actual signed approval claims before exact native transport',async()=>{
 const f=auditedFixture();
 try{
  const run=await f.prepare();assert.equal(run.preflight.verifiedReadOnly,true);assert.equal(f.calls(),0);
  const plan=run.membershipAddPlan,args={owner:fixed.owner,number:fixed.number,url:record.url};await assert.rejects(run.writeOnce(plan.operation,args),/durable approval claim/);assert.equal(f.calls(),0);
  const origin='https://fixture.invalid',rpID='fixture.invalid',principal='fixture',audience='fixture-canary',ctx={principal,audience},key=generateKeyPairSync('ed25519');let counter=0;
  const bridge=createPlannedApprovalBridge({origin,rpID,principal,audience,plan,journal:f.journal,writeOnce:run.writeOnce,authenticateCaller:async x=>x==='caller'?ctx:null,authenticateOperator:async x=>x==='operator'?ctx:null,now,ttlMs:180000,
   getCredential:async()=>({id:'fixture-key',publicKey:key.publicKey,counter}),commitCounter:async(c,id,old,next)=>{if(id!=='fixture-key'||old!==counter||next!==counter+1)return false;counter=next;return true;},generateAuthenticationOptions:async({challenge})=>({challenge:challenge.toString('base64url')}),
   verifyAuthenticationResponse:async({response,expectedChallenge,expectedOrigin,expectedRPID,credential})=>{const verified=response.challenge===expectedChallenge&&response.origin===expectedOrigin&&response.rpID===expectedRPID&&verify(null,Buffer.from(JSON.stringify([response.challenge,response.origin,response.rpID,response.counter])),credential.publicKey,Buffer.from(response.signature,'base64url'));return{verified,authenticationInfo:{userVerified:verified,newCounter:response.counter}};}});
  const dispatcher=createApprovalDispatcher({origin,now,entries:[{operation:plan.operation,validate:plan.validate,bridge}]});
  const first=await dispatcher.request('caller',plan.operation,args);assert.equal((await dispatcher.decide('operator',first.id,{decision:'deny'})).status,'denied');assert.equal(f.calls(),0);assert.equal(await f.journal.state(plan.intentKey),null);
  const request=await dispatcher.request('caller',plan.operation,args),review=await dispatcher.review('operator',request.id),challenge=review.options.challenge,c=counter+1;
  const assertion={id:'fixture-key',type:'public-key',challenge,origin,rpID,counter:c,signature:sign(null,Buffer.from(JSON.stringify([challenge,origin,rpID,c])),key.privateKey).toString('base64url')};
  assert.equal((await dispatcher.decide('operator',request.id,{decision:'approve',assertion})).status,'executed');assert.equal(f.calls(),1);assert.equal(await f.journal.state(plan.intentKey),'verified');assert.equal((await plan.read()).after,true);
  await assert.rejects(dispatcher.request('caller',plan.operation,args));assert.equal(f.calls(),1);
 }finally{f.close();}
});
test('source issue labels, linked PRs, subissues and wrong credential fail closed',async()=>{const f=auditedFixture();try{f.settings.labels=[{id:'LA_X'}];await assert.rejects(f.prepare(),/source has labels/);f.settings.labels=[];f.settings.links=[{id:'PR_X'}];await assert.rejects(f.prepare(),/source has closedByPullRequestsReferences/);f.settings.links=[];f.settings.subIssues=[{id:'I_SUB'}];await assert.rejects(f.prepare(),/source identity/);f.settings.subIssues=[];f.settings.badAuth=true;await assert.rejects(f.prepare(),/source identity/);assert.equal(f.calls(),0);}finally{f.close();}});
test('audit hash, owner, expiration, workflow timestamp and rule name fail closed',async()=>{const f=auditedFixture();try{await assert.rejects(f.prepare({auditSha256:'c'.repeat(64)}),/checksum/);f.save({expiresAt:new Date(current-1).toISOString()});await assert.rejects(f.prepare(),/expired/);f.save();f.f.backing.workflows[0].updatedAt='2026-12-25T00:00:00Z';await assert.rejects(f.prepare(),/workflow identity/);f.f.backing.workflows[0].updatedAt=stamp;f.f.backing.workflows[0].name='Unverified automation';await assert.rejects(f.prepare(),/workflow identity/);assert.equal(f.calls(),0);}finally{f.close();}});
test('actual installation subscriptions and audited polling evidence, no Actions or hooks',async()=>{const f=auditedFixture();try{f.settings.apps[0].events.push('projects_v2_item');f.save();await assert.rejects(f.prepare(),/Project-event application/);f.settings.apps[0].events=['issues'];const a=f.save();a.external.pollingClientReview.observed[0].method='owner-not-aware';f.save({external:a.external});await assert.rejects(f.prepare(),/polling application/);f.save();f.settings.repoActions=[{id:1}];await assert.rejects(f.prepare(),/Actions, webhooks/);f.settings.repoActions=[];f.settings.orgHooks=[{id:2}];await assert.rejects(f.prepare(),/Actions, webhooks/);assert.equal(f.calls(),0);}finally{f.close();}});
test('audit must document membership event inference and external registry proof',async()=>{const f=auditedFixture();try{const a=f.save();a.external.membershipEventModel.expectedEvents=['issues'];f.save({external:a.external});await assert.rejects(f.prepare(),/webhook evidence missing/);const b=f.save();b.external.otherAutomationReview.method='user-not-aware';f.save({external:b.external});await assert.rejects(f.prepare(),/automation registry/);assert.equal(f.calls(),0);}finally{f.close();}});


test('Title is exact required derived field and workflow route uses live fullDatabaseId not ordinal',async()=>{const f=auditedFixture();try{
 const a=f.save();a.expectedProjectFieldValues={[field.id]:newFields[field.id]};f.save({expectedProjectFieldValues:a.expectedProjectFieldValues});await assert.rejects(f.prepare(),/Title plus Todo/);
 const b=f.save();b.workflows[0].sourceUrl=project+'/workflows/6';f.save({workflows:b.workflows});await assert.rejects(f.prepare(),/evidence missing/);
 f.save();f.settings.fullDatabaseId='139829005';await assert.rejects(f.prepare(),/workflow identity/);assert.equal(f.calls(),0);
 }finally{f.close();}});
