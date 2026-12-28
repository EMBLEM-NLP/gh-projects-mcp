import{test}from'node:test';import assert from'node:assert/strict';
import{createMembershipConversionReader,REPOSITORY_READ_QUERY,DRAFT_READ_QUERY}from'./membership-conversion-reader.mjs';
import{readProjectItems}from'../../lib/project-reads.mjs';
const target={owner:'FIXTURE',number:9001,projectId:'PVT_SYNTHETIC',repoOwner:'FIXTURE',repo:'fixture-repository',repositoryId:'R_PRIVATE'};
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}});
const record={id:'I_SOURCE',number:41,title:'Synthetic parent',body:'source',url:'https://github.com/FIXTURE/fixture-repository/issues/41',state:'OPEN',repository:{id:'R_PRIVATE'},assignees:page([]),labels:page([]),milestone:null};
const control={...record,id:'I_CONTROL',number:42,title:'Synthetic control',body:'control body',url:'https://github.com/FIXTURE/fixture-repository/issues/42'};
const converted={...record,id:'I_CREATED',number:43,title:'Synthetic child',body:'draft exact',url:'https://github.com/FIXTURE/fixture-repository/issues/43'};

const field={id:'PVTSSF_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,type:'ProjectV2SingleSelectField',options:[{id:'todo',name:'Todo',color:'GRAY',description:''}]};
const value={__typename:'ProjectV2ItemFieldSingleSelectValue',optionId:'todo',name:'Todo',color:'GRAY',field:{id:field.id,name:'Status'}};
const titleDef={id:'PVTF_TITLE',name:'Title',dataType:'TITLE',isIssueField:false,type:'ProjectV2Field'};
const titleValue=title=>({__typename:'ProjectV2ItemFieldTextValue',text:title,field:{id:titleDef.id,name:'Title'}});

const nativeRow=r=>({id:'PVTI_'+r.id,type:'ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:{id:r.id,number:r.number,title:r.title,body:r.body,url:r.url,state:r.state,repository:{nameWithOwner:'FIXTURE/fixture-repository'},__typename:'Issue'},fieldValues:page([titleValue(r.title),value,{__typename:'ProjectV2ItemFieldRepositoryValue'}])});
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



import {createHash,generateKeyPairSync,createPublicKey,sign,verify} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {prepareAuditedSubissueLink,mintSubissueFixtureScope,SUBISSUE_LINK_MUTATION,SUBISSUE_PREVIEW_QUERY} from './audited-subissue-link.mjs';
import {SOURCE_MEMBERSHIP_QUERY,WORKFLOW_UI_ID_QUERY} from './audited-membership-host.mjs';
import {createExclusiveSubissueLinkOwnerEntry} from './subissue-link-owner-mode.mjs';
import {createApprovalDispatcher} from './approval-dispatcher.mjs';
import {createExactReviewProgress} from './exact-review-progress.mjs';
import {createExactWriteGate} from '../../lib/exact-write-gate.mjs';
import {openCanaryJournal} from './canary-journal.mjs';import {openCredentialStore} from './credential-store.mjs';
const current=Date.parse('2030-01-01T00:00:00Z'),stamp=new Date(current).toISOString();
const targetLabel={id:'LA_EXISTING',name:'fixture-preserved'};
const fixed={...target,githubLogin:'fixture-owner',statusFieldId:field.id,todoOptionId:'todo',parentId:record.id,childId:converted.id,controls:[record,control,converted].map(r=>({id:r.id,number:r.number,title:r.title,bodySha256:createHash('sha256').update(r.body).digest('hex'),projectItemId:r.id===control.id?null:nativeRow(r).id,labels:r.id===converted.id?[targetLabel]:[]}))};
const args={parentNodeId:fixed.parentId,childNodeId:fixed.childId,apply:true};
const ref=r=>({id:r.id,number:r.number,title:r.title,url:r.url,state:'OPEN'});
const wf=[
 ['Auto-add sub-issues to project',{kind:'auto-add-subissues',trigger:'item-has-subissues',action:'add-subissues'},false],
 ['Auto-close issue',{kind:'auto-close',trigger:'status-changed',action:'close-issue',fieldId:field.id,status:'Done'},true],
 ['Item added to project',{kind:'item-added',trigger:'issue-or-pull-request-added',action:'set-status',fieldId:field.id,status:'Todo',optionId:'todo'},true],
 ['Item closed',{kind:'item-closed',trigger:'issue-or-pull-request-closed',action:'set-status',fieldId:field.id,status:'Done'},true],
 ['Pull request linked to issue',{kind:'pull-request-linked',trigger:'pull-request-linked-to-issue',action:'set-status',fieldId:field.id,status:'In Progress'},true],
 ['Pull request merged',{kind:'pull-request-merged',trigger:'pull-request-merged',action:'set-status',fieldId:field.id,status:'Done'},true],
].map(([name,rule,enabled],i)=>({id:'PWF_FIXTURE_'+i,number:i+1,fullDatabaseId:String(123450+i),name,rule,enabled,updatedAt:stamp,project:{id:target.projectId}}));
const projectURL='https://github.com/orgs/FIXTURE/projects/9001';
const ctx={principal:'fixture-owner',audience:'subissue-fixture'},origin='https://fixture.invalid',rpID='fixture.invalid',credentialId='Zml4dHVyZQ';
function subfixture(opts={}){
 const f=fixture(),rows=f.backing.records;rows.find(r=>r.id===converted.id).labels=page([targetLabel]);
 const parent=rows.find(r=>r.id===record.id),child=rows.find(r=>r.id===converted.id),other=rows.find(r=>r.id===control.id);
 const rel=new Map(rows.map(r=>[r.id,{parent:null,subs:[]}]));
 f.backing.workflows=wf.map(({fullDatabaseId:_i,rule:_r,...w})=>({...w,enabled:opts.autoAdd&&w.name.startsWith('Auto-add')?true:w.enabled}));
 if(opts.existingParent){rel.get(child.id).parent=other.id;rel.get(other.id).subs=[child.id];}
 if(opts.cycle){rel.get(parent.id).parent=child.id;rel.get(child.id).subs=[parent.id];}
 let writes=0,clock=current,claimed=false;
 const backend={gql(doc,...flags){
  const a=Object.fromEntries(flags.filter((_,i)=>i%2===1).map(v=>[v.slice(0,v.indexOf('=')),v.slice(v.indexOf('=')+1)]));
  if(doc===REPOSITORY_READ_QUERY||doc===DRAFT_READ_QUERY)return f.query(doc,a);
  if(doc===WORKFLOW_UI_ID_QUERY)return {data:{node:{id:target.projectId,workflows:page(f.backing.workflows.map(w=>({...w,fullDatabaseId:wf.find(x=>x.id===w.id).fullDatabaseId})))}}};
  if(doc===SOURCE_MEMBERSHIP_QUERY){const n=rows.find(r=>r.id===a.id),r=rel.get(a.id),placements=f.backing.items.filter(i=>i.content.id===n.id).map(i=>({id:i.id,isArchived:false,project:{id:target.projectId}}));return {data:{viewer:{login:fixed.githubLogin},node:{...n,__typename:'Issue',repository:{id:target.repositoryId,nameWithOwner:'FIXTURE/fixture-repository',visibility:'PRIVATE',isArchived:false,hasIssuesEnabled:true},parent:r.parent?{id:r.parent}:null,subIssues:page(r.subs.map(id=>({id}))),subIssuesSummary:{total:r.subs.length},projectItems:page(placements)}}};}
  if(doc===SUBISSUE_PREVIEW_QUERY){assert.deepEqual(a,{p:fixed.parentId,c:fixed.childId});return {data:{p:{__typename:'Issue',id:parent.id,number:parent.number,repository:{id:target.repositoryId,nameWithOwner:'FIXTURE/fixture-repository'}},c:{__typename:'Issue',id:child.id,number:child.number,repository:{id:target.repositoryId},parent:rel.get(child.id).parent?{id:rel.get(child.id).parent}:null}}};}
  assert.equal(doc,SUBISSUE_LINK_MUTATION);assert.deepEqual(a,{p:fixed.parentId,c:fixed.childId});writes++;
  rel.get(child.id).parent=parent.id;rel.get(parent.id).subs=[child.id];
  if(opts.collateral)other.title='Unrelated drift';
  if(opts.extraHierarchy)rel.get(other.id).subs=[child.id];
  if(opts.lost)throw Error('native response lost');
  return {data:{addSubIssue:{issue:{id:opts.wrongAck?'I_OTHER':parent.id,number:parent.number},subIssue:{id:child.id,number:child.number,parent:{id:parent.id}}}}};
 },gh(name,path){
  assert.equal(name,'api');let v;
  if(path.includes('/sub_issues?')){const n=Number(path.match(/issues\/(\d+)\//)[1]),r=rows.find(x=>x.number===n);v=rel.get(r.id).subs.map(id=>({node_id:opts.restMismatch?'I_OTHER':id}));}
  else if(path.includes('/actions/workflows'))v={total_count:0,workflows:[]};
  else if(path.includes('/installations'))v={total_count:0,installations:[]};
  else if(path.includes('/hooks'))v=[];
  else throw Error('unexpected REST '+path);
  return {status:0,stdout:JSON.stringify(v)};
 }};
 const callRead=async(n,a)=>{
  if(claimed&&opts.expireDuringRead)clock=current+180001;
  if(n!=='gh_issue_inspect')return f.callRead(n,a);
  const r=rows.find(x=>x.number===a.number),g=rel.get(r.id),kids=g.subs.map(id=>ref(rows.find(x=>x.id===id)));
  const issue={id:r.id,number:r.number,title:r.title,url:r.url,state:'open',stateReason:null,labels:r.labels.nodes.map(l=>l.name),assignees:[],type:null,milestone:null,parent:g.parent?ref(rows.find(x=>x.id===g.parent)):null,subIssuesSummary:{completed:0,total:kids.length,percentCompleted:0},subIssues:{...page(kids),pageInfo:{hasNextPage:!!opts.truncated,endCursor:kids.length?'cursor-fixture':null}},blockedBy:page(opts.extraDependency&&writes&&r.id===other.id?[ref(child)]:[]),blocking:page([]),dependencyStatus:{blockedBy:{availability:opts.partial?'partial':'complete'},blocking:{availability:'complete'}},unavailable:[]};
  return {content:[{type:'text',text:JSON.stringify(issue)}]};
 };
 const verifyIsolation=async({scopeFingerprint})=>({verified:!opts.badAudit,owner:fixed.owner,projectId:fixed.projectId,repositoryId:fixed.repositoryId,parentId:fixed.parentId,childId:fixed.childId,scopeFingerprint,operation:'gh_subissue_link',auditId:'a'.repeat(64),expiresAt:current+600000,workflowTriggersVerified:true,externalSideEffectsExcluded:true,noEnabledAutoAddSubissues:true,noEnabledAutoAddRepository:true,knownEvent:'sub_issues.parent_issue_added',issueEventsAndPollingReviewed:true,universalNonEmissionClaim:false,workflowAudit:wf.map(w=>({...w,sourceUrl:projectURL+'/workflows/'+w.fullDatabaseId,evidenceSha256:'b'.repeat(64),observedAt:stamp}))});
 return {f,backend,callRead,verifyIsolation,rel,now:()=>clock,advance:ms=>{clock+=ms},get writes(){return writes},claim(){claimed=true;if(opts.expireAtClaim)clock=current+180001;}};
}
const mint=async(f,target=fixed,verifyFixtureScope=async(fixedScope,scopeFingerprint)=>({verified:true,qualificationOnly:true,fixedScope,scopeFingerprint,auditExpiresAt:current+600000}))=>mintSubissueFixtureScope({fixedScope:target,verifyFixtureScope,now:f.now});
async function setupSigned(tt,opts={}){
 const f=subfixture(opts),dir=mkdtempSync(join(tmpdir(),'subissue-link-')),durable=openCanaryJournal(dir),cred=openCredentialStore(dir);
 tt.after(()=>{durable.close();cred.close();rmSync(dir,{recursive:true,force:true});});
 const journal={state:k=>durable.state(k),claim:async k=>{const ok=await durable.claim(k);if(ok)f.claim();return ok;},finish:(k,s)=>durable.finish(k,s)};
 const r=await prepareAuditedSubissueLink({trustedScope:await mint(f),target:fixed,backend:f.backend,callRead:f.callRead,verifyIsolation:f.verifyIsolation,journal}),plan=r.subissuePlan;
 const key=generateKeyPairSync('ed25519');await cred.storeCredential(ctx,{id:credentialId,publicKey:new Uint8Array(key.publicKey.export({type:'spki',format:'der'})),counter:0,transports:[]});
 const reviewProgress=createExactReviewProgress({now:f.now});
 const config={reviewProgress,subissuePlan:plan,writeOnce:r.writeOnce,journal,origin,rpID,...ctx,authenticateCaller:async s=>s==='caller'?ctx:null,authenticateOperator:async s=>s==='operator'?ctx:null,getCredential:cred.getCredential,commitCounter:cred.commitCounter,generateAuthenticationOptions:async({challenge})=>({challenge:challenge.toString('base64url')}),verifyAuthenticationResponse:async({response,expectedChallenge,expectedOrigin,expectedRPID,credential})=>{const verified=response.challenge===expectedChallenge&&response.origin===expectedOrigin&&response.rpID===expectedRPID&&verify(null,Buffer.from(JSON.stringify([response.challenge,origin,rpID,response.counter])),createPublicKey({key:Buffer.from(credential.publicKey),type:'spki',format:'der'}),Buffer.from(response.signature,'base64url'));return {verified,authenticationInfo:{userVerified:verified,newCounter:response.counter}};},now:f.now,ttlMs:180000};
 const entry=createExclusiveSubissueLinkOwnerEntry(config),dispatcher=()=>createApprovalDispatcher({entries:[entry],origin,now:f.now}),bridge=dispatcher();
 const assertion=async id=>{const rev=await bridge.review('operator',id),counter=(await cred.getCredential(ctx)).counter+1;return{id:credentialId,type:'public-key',challenge:rev.options.challenge,origin,rpID,counter,signature:sign(null,Buffer.from(JSON.stringify([rev.options.challenge,origin,rpID,counter])),key.privateKey).toString('base64url')};};
 return {f,journal,plan,config,bridge,dispatcher,assertion,reviewProgress};
}
test('signed live-shaped exact apply=true native helper one add, preserve controls, deny/replay',async tt=>{
 const x=await setupSigned(tt),{f,bridge,plan}=x;
 const baseline=clone(f.f.backing.records);assert.throws(()=>createExclusiveSubissueLinkOwnerEntry({...x.config,subissuePlan:{...plan}}),/binding/);
 await assert.rejects(bridge.request('caller','gh_subissue_link',{...args,apply:false}));
 await assert.rejects(bridge.request('caller','gh_subissue_link',{...args,childNodeId:control.id}));
 await assert.rejects(bridge.request('intruder','gh_subissue_link',args));
 const denied=await bridge.request('caller','gh_subissue_link',args);assert.equal((await bridge.decide('operator',denied.id,{decision:'deny'})).status,'denied');assert.equal(f.writes,0);
 const accepted=await bridge.request('caller','gh_subissue_link',args);assert.equal((await bridge.decide('operator',accepted.id,{decision:'approve',assertion:await x.assertion(accepted.id)})).status,'executed');
 assert.equal(f.writes,1);assert.deepEqual(f.f.backing.records,baseline);assert.equal(await x.journal.state(plan.intentKey),'verified');
 await assert.rejects(x.dispatcher().request('caller','gh_subissue_link',args));assert.equal(f.writes,1);
});
for(const mode of ['lost','wrongAck','collateral','extraDependency','extraHierarchy','restMismatch','expireAtClaim','expireDuringRead'])test(mode+' uncertain, no retry',async tt=>{
 const x=await setupSigned(tt,{[mode]:true}),r=await x.bridge.request('caller','gh_subissue_link',args);
 assert.equal((await x.bridge.decide('operator',r.id,{decision:'approve',assertion:await x.assertion(r.id)})).status,'uncertain');
 assert.equal(x.f.writes,mode.startsWith('expire')?0:1);assert.equal(await x.journal.state(x.plan.intentKey),'uncertain');await assert.rejects(x.dispatcher().request('caller','gh_subissue_link',args));
});
for(const mode of ['existingParent','cycle','badAudit','autoAdd','truncated','partial'])test(mode+' preflight refusal, no native write',async()=>{
 const f=subfixture({[mode]:true});await assert.rejects(prepareAuditedSubissueLink({trustedScope:await mint(f),target:fixed,backend:f.backend,callRead:f.callRead,verifyIsolation:f.verifyIsolation,journal:{state:async()=>null,claim:async()=>true,finish:async()=>true}}));assert.equal(f.writes,0);
});
test('default gate denies conditional apply despite existing preview tool; forged plan rejected',async()=>{
 const cfg={resolveScope:async()=>({allowed:true,fingerprint:'fixture'}),verifyDecision:async()=>true,invoke:async()=>{throw Error('never');}};
 await assert.rejects(createExactWriteGate(cfg).begin(ctx,'gh_subissue_link',args),/locked/);
 assert.throws(()=>createExactWriteGate({...cfg,isolatedSubissueLinkPlan:{operation:'gh_subissue_link'}}),/capability unavailable/);
});


test('opaque fixture scope cannot be copied, widened, expired or forged',async()=>{
 const f=subfixture(),scope=await mint(f),base={target:fixed,backend:f.backend,callRead:f.callRead,verifyIsolation:f.verifyIsolation,journal:{state:async()=>null,claim:async()=>true,finish:async()=>true}};
 await assert.rejects(prepareAuditedSubissueLink({...base,trustedScope:{...scope}}),/opaque exact/);
 await assert.rejects(prepareAuditedSubissueLink({...base,trustedScope:scope,target:{...fixed,number:fixed.number+1}}),/opaque exact/);
 await assert.rejects(mint(f,fixed,async(fixedScope,scopeFingerprint)=>({verified:true,qualificationOnly:false,fixedScope,scopeFingerprint,auditExpiresAt:current+600000})),/fresh independent/);
 await assert.rejects(mint(f,fixed,async(fixedScope,scopeFingerprint)=>({verified:true,qualificationOnly:true,fixedScope,scopeFingerprint,auditExpiresAt:current+10000})),/fresh independent/);
 assert.equal(f.writes,0);
});

test('exact read-only progress preserves real signed gate and terminal scope isolation',async tt=>{
 const x=await setupSigned(tt),r=await x.bridge.request('caller','gh_subissue_link',args);
 assert.equal(x.reviewProgress.get(ctx,r.id).stage,'prepared');assert.equal(x.reviewProgress.get({...ctx,principal:'other'},r.id),null);assert.equal(x.f.writes,0);
 assert.equal((await x.bridge.decide('operator',r.id,{decision:'approve',assertion:await x.assertion(r.id)})).status,'executed');
 const p=x.reviewProgress.get(ctx,r.id);assert.equal(p.stage,'verified');assert.equal(p.terminal,true);assert.equal(x.f.writes,1);
 assert.equal(x.reviewProgress.transition({...ctx,id:r.id},'executing'),false);
});
test('expired five-minute preparation margin prevents minting another exact review',async tt=>{
 const x=await setupSigned(tt);x.f.advance(300001);await assert.rejects(x.bridge.request('caller','gh_subissue_link',args),/review window/);assert.equal(x.f.writes,0);assert.equal(await x.journal.state(x.plan.intentKey),null);
});
