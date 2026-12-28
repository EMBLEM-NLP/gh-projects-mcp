// Fixed owner-host membership canary composition. Never register this module
// as an MCP tool or expose its audit/configuration inputs to connector callers.
import { createHash } from 'node:crypto';
import { constants, openSync, fstatSync, lstatSync, readFileSync, closeSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { createMembershipConversionReader, createMembershipReadQuery } from './membership-conversion-reader.mjs';
import { createMembershipAddPlan } from './membership-conversion-plan.mjs';
import { createFixedMembershipConversionWriter } from './membership-conversion-writer.mjs';
const fail=m=>{throw Error('Audited membership host denied: '+m)};
const str=x=>typeof x==='string'&&x.length>0;
const hash=x=>createHash('sha256').update(x).digest('hex');
const stable=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b)=>stable(a)===stable(b);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const unique=(a,key)=>Array.isArray(a)&&a.every(x=>x&&str(String(x[key]??'')))&&new Set(a.map(x=>x[key])).size===a.length;
const ownerPattern=/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const repoPattern=/^[A-Za-z0-9_.-]{1,100}$/;
const validId=(x,p)=>typeof x==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(x);
const maxAuditAgeMs=20*60*1000;
const issueSelection='totalCount pageInfo { hasNextPage } nodes { id }';
export const SOURCE_MEMBERSHIP_QUERY=`query ExactMembershipSource($id:ID!){viewer{login} node(id:$id){__typename ... on Issue{
 id title body number url state repository{id nameWithOwner visibility isArchived hasIssuesEnabled}
 parent{id} subIssues(first:2){${issueSelection}} subIssuesSummary{total}
 labels(first:2){${issueSelection}} assignees(first:2){${issueSelection}} milestone{id}
 blockedBy(first:2){${issueSelection}} blocking(first:2){${issueSelection}}
 closedByPullRequestsReferences(first:2,includeClosedPrs:true,excludeUserLinked:false){${issueSelection}}
 timelineItems(first:2,itemTypes:[CONNECTED_EVENT,CROSS_REFERENCED_EVENT]){totalCount pageInfo{hasNextPage} nodes{__typename}}
 projectItems(first:2,includeArchived:true){totalCount pageInfo{hasNextPage} nodes{id isArchived project{id}}}
}}}`;
function connection(c,what){
 if(c?.pageInfo?.hasNextPage!==false||!Number.isSafeInteger(c.totalCount)||c.totalCount<0||!Array.isArray(c.nodes)||c.nodes.length!==c.totalCount||c.nodes.length>=2)fail('incomplete or non-isolated '+what);
 return c.nodes;
}
function empty(c,what){if(connection(c,what).length!==0)fail('source has '+what);}
function exactTarget(target){
 if(target?.kind!=='ISSUE'||!ownerPattern.test(target.owner??'')||target.repoOwner!==target.owner||!repoPattern.test(target.repo??'')||!validId(target.projectId,'PVT')||!validId(target.repositoryId,'R')||!validId(target.contentId,'I')||!str(target.title)||!sha(target.bodySha256)||!Number.isSafeInteger(target.number)||target.number<1||!Number.isSafeInteger(target.contentNumber)||target.contentNumber<1||!str(target.titleFieldId)||!str(target.statusFieldId)||target.titleFieldId===target.statusFieldId||!str(target.todoOptionId)||!ownerPattern.test(target.githubLogin??''))fail('fixed owner-scoped private issue target required');
 return structuredClone(target);
}
async function probeSource(backend,target,{initial=false}={}){
 const response=await backend.gql(SOURCE_MEMBERSHIP_QUERY,'-f','id='+target.contentId),d=response?.data,n=d?.node;
 if(response.errors?.length||d?.viewer?.login!==target.githubLogin||n?.__typename!=='Issue'||n.id!==target.contentId||n.number!==target.contentNumber||n.title!==target.title||typeof n.body!=='string'||hash(n.body)!==target.bodySha256||n.url!=='https://github.com/'+target.repoOwner+'/'+target.repo+'/issues/'+target.contentNumber||n.state!=='OPEN'||n.repository?.id!==target.repositoryId||n.repository.nameWithOwner!==target.repoOwner+'/'+target.repo||n.repository.visibility!=='PRIVATE'||n.repository.isArchived!==false||n.repository.hasIssuesEnabled!==true||n.parent!==null||n.subIssuesSummary?.total!==0||n.milestone!==null)fail('source identity, actor, body or open-state mismatch');
 for(const key of ['subIssues','labels','assignees','blockedBy','blocking','closedByPullRequestsReferences','timelineItems'])empty(n[key],key);
 const placements=connection(n.projectItems,'Project memberships');
 if(initial&&placements.length!==0||placements.length>1||placements.some(m=>!validId(m?.id,'PVTI')||m.isArchived!==false||m.project?.id!==target.projectId))fail('source already belongs to a Project or unexpected placement');
 return {projectItemId:placements[0]?.id??null};
}
function ownPrivate(st,dir){return st.uid===process.getuid()&&(st.mode&0o077)===0&&(dir?st.isDirectory():st.isFile())&&!st.isSymbolicLink();}
function auditBytes(file){
 if(typeof process.getuid!=='function'||!isAbsolute(file)||realpathSync(file)!==file||!ownPrivate(lstatSync(dirname(file)),true))fail('private real audit directory required');
 const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{const st=fstatSync(fd);if(!ownPrivate(st,false)||st.nlink!==1||st.size<2||st.size>65536)fail('owner-only audit file required');const bytes=readFileSync(fd);if(bytes.length!==st.size)fail('audit changed during read');return bytes;}finally{closeSync(fd);}
}
const timestamp=x=>typeof x==='string'?Date.parse(x):NaN;
function evidence(e,url,now){
 if(e?.sourceUrl!==url||!sha(e.evidenceSha256)||!Number.isFinite(timestamp(e.observedAt))||timestamp(e.observedAt)>now||now-timestamp(e.observedAt)>maxAuditAgeMs)fail('fresh independent evidence missing: '+url);
}
function readAudit({file,checksum,target,now}){
 if(!sha(checksum))fail('owner-pinned audit digest required');
 const bytes=auditBytes(file);if(hash(bytes)!==checksum)fail('audit checksum changed');
 let audit;try{audit=JSON.parse(bytes.toString('utf8'));}catch{fail('malformed audit');}
 const time=now(),made=timestamp(audit?.auditedAt),expires=timestamp(audit?.expiresAt);
 if(audit?.schema!=='membership-owner-audit-v1'||audit.reviewerLogin!==target.githubLogin||!Number.isFinite(time)||!Number.isFinite(made)||!Number.isFinite(expires)||made>time||expires<=time||expires-made>maxAuditAgeMs||time-made>maxAuditAgeMs||!eq(audit.target,target))fail('audit expired, wrong owner or scope');
 return audit;
}
const githubRepo=t=>'https://github.com/'+t.repoOwner+'/'+t.repo;
const projectUrl=t=>'https://github.com/orgs/'+t.owner+'/projects/'+t.number;
async function externalInventory(backend,target){
 // These are fixed owner-scoped GET requests only. Absence of access is NOT
 // an empty collection; CLI/API errors fail closed.
 const read=async(path)=>{
  const r=await backend.gh('api',path);
  if(r?.status!==0||typeof r.stdout!=='string'||Buffer.byteLength(r.stdout)>524288)fail('external inventory unavailable');
  try{return JSON.parse(r.stdout);}catch{fail('invalid external inventory');}
 };
 const base='repos/'+target.repoOwner+'/'+target.repo;
 const actions=await read(base+'/actions/workflows?per_page=100&page=1');
 const repoHooks=await read(base+'/hooks?per_page=100&page=1');
 const orgHooks=await read('orgs/'+target.owner+'/hooks?per_page=100&page=1');
 const apps=await read('orgs/'+target.owner+'/installations?per_page=100&page=1');
 if(actions?.total_count!==0||!eq(actions.workflows,[])||!eq(repoHooks,[])||!eq(orgHooks,[])||!Number.isSafeInteger(apps?.total_count)||apps.total_count>=100||!unique(apps.installations,'id')||apps.installations.length!==apps.total_count)fail('repository Actions, webhooks or installation inventory not isolated');
 return apps.installations.map(app=>{
  if(!Number.isSafeInteger(app.id)||!Number.isSafeInteger(app.app_id)||!str(app.app_slug)||!str(app.updated_at)||!['all','selected'].includes(app.repository_selection)||!Object.hasOwn(app,'suspended_at')||!app.permissions||Array.isArray(app.permissions)||!Object.values(app.permissions).every(x=>['read','write','admin'].includes(x))||!Array.isArray(app.events)||!app.events.every(str)||new Set(app.events).size!==app.events.length)fail('installed app event/permission evidence incomplete');
  return {id:app.id,appId:app.app_id,slug:app.app_slug,repositorySelection:app.repository_selection,permissions:app.permissions,events:[...app.events].sort(),updatedAt:app.updated_at,suspendedAt:app.suspended_at};
 }).sort((a,b)=>a.id-b.id);
}
function exactExternal(audit,apps,target,time){
 const e=audit?.external;
 if(!e||!eq(e.installations?.observed,apps)||!eq(e.repoActions?.observed,[])||!eq(e.repoHooks?.observed,[])||!eq(e.orgHooks?.observed,[])||!Array.isArray(e.pollingClientReview?.observed))fail('external inventory differs from owner audit');
 const repo=githubRepo(target),org='https://github.com/organizations/'+target.owner+'/settings';
 const projectEvents=['project','project_card','project_column','projects_v2','projects_v2_item','projects_v2_status_update'];
 // Official model: membership and status changes are Project item operations.
 // Both produce timeline activity on the Issue, but no documented issue
 // content/label/assignee/sub-issue/linked-PR mutation. This is deliberately
 // membership-only and not a guarantee about unknown webhook producers.
 if(!eq(e.membershipEventModel?.expectedEvents,['projects_v2_item'])||
    !eq(e.membershipEventModel?.expectedActions,['created','edited'])||
    !eq(e.membershipEventModel?.excludedRepositoryMutationKinds,['issue-content','label','assignee','milestone','sub-issue','linked-pull-request','dependency'])||
    !eq(e.membershipEventModel?.sources,[
     'https://docs.github.com/en/webhooks/webhook-events-and-payloads#projects_v2_item',
     'https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-items-in-your-project/adding-items-to-your-project',
     'https://github.blog/changelog/2022-06-02-the-new-github-issues-june-2nd-update/',
     'https://github.com/octokit/webhooks/blob/main/payload-schemas/api.github.com/projects_v2_item/created.schema.json',
     'https://github.com/octokit/webhooks/blob/main/payload-schemas/api.github.com/projects_v2_item/edited.schema.json'
    ]))fail('membership-only webhook evidence missing');
 evidence(e.membershipEventModel,'https://docs.github.com/en/webhooks/webhook-events-and-payloads#projects_v2_item',time);
 evidence(e.repoActions,repo+'/actions',time);evidence(e.repoHooks,repo+'/settings/hooks',time);evidence(e.orgHooks,org+'/hooks',time);evidence(e.installations,org+'/installations',time);
 // The owner's UI audit must explicitly cover the installed applications and
 // any known scheduled/polling clients. Unknown or merely reported absence is
 // not proof. Require a separately reviewed configuration/permission record.
 if(!unique(e.pollingClientReview.observed,'id')||e.pollingClientReview.observed.length!==apps.length)fail('installed-client polling assessment missing');
 evidence(e.pollingClientReview,org+'/installations',time);
 for(const app of apps){
  const appAudit=e.pollingClientReview.observed.find(x=>x.id===app.id);
  if(!appAudit||appAudit.appSlug!==app.slug||appAudit.installationUpdatedAt!==app.updatedAt)fail('app polling assessment stale or missing');
  const canWrite=Object.values(app.permissions).some(v=>v!=='read');
  // Installation subscriptions are re-read, not asserted by the model.
  // A selected installation may have owner-reviewed explicit repository
  // exclusion. Otherwise hold any write-capable app subscribed to a Project
  // event. 'issues'/PR events alone are not membership events, but separate
  // reviewed polling/client configuration is still mandatory.
  const excluded=app.repositorySelection==='selected'&&appAudit.method==='verified-target-repo-excluded'&&appAudit.excludedRepositoryId===target.repositoryId&&appAudit.excludesProjectId===target.projectId;
  if(canWrite&&app.events.some(x=>x==='*'||projectEvents.includes(x)||x.startsWith('project')))fail('write-capable Project-event application not isolated');
  if(canWrite&&!excluded&&appAudit.method!=='reviewed-client-configuration-excludes-project-and-source')fail('write-capable polling application not independently excluded');
  if(!canWrite&&appAudit.method!=='verified-read-only-installation')fail('read-only app assessment missing');
  evidence(appAudit,org+'/installations/'+app.id,time);
 }
 // Owner-scoped evidence must explicitly list any non-installation scheduled
 // clients, OAuth apps, external workers or manual automations inspected.
 // Runtime cannot discover these from GitHub's installation list.
 if(e.otherAutomationReview?.method!=='independently-reviewed-known-automation-registry'||
    !eq(e.otherAutomationReview.observed,[]))fail('external automation registry not independently reviewed');
 evidence(e.otherAutomationReview,org+'/installations',time);
}
function workflowRule(rule,target){
 const status=target.statusFieldId;
 const repoId=target.repositoryId;
 switch(rule?.kind){
 case 'auto-add-subissues':return {kind:'auto-add-subissues',trigger:'item-has-subissues',action:'add-subissues'};
 case 'auto-add-filtered-repo':return {kind:'auto-add-filtered-repo',trigger:'repository-issue-matches-filter',action:'add-to-project',repositoryId:repoId,filter:'is:issue is:open label:project-sync-test'};
 case 'auto-close':return {kind:'auto-close',trigger:'status-changed',action:'close-issue',fieldId:status,status:'Done'};
 case 'item-added':return {kind:'item-added',trigger:'issue-or-pull-request-added',action:'set-status',fieldId:status,status:'Todo',optionId:target.todoOptionId};
 case 'item-closed':return {kind:'item-closed',trigger:'issue-or-pull-request-closed',action:'set-status',fieldId:status,status:'Done'};
 case 'pull-request-linked':return {kind:'pull-request-linked',trigger:'pull-request-linked-to-issue',action:'set-status',fieldId:status,status:'In Progress'};
 case 'pull-request-merged':return {kind:'pull-request-merged',trigger:'pull-request-merged',action:'set-status',fieldId:status,status:'Done'};
 case 'sync-issue-status-disabled':return {kind:'sync-issue-status-disabled',trigger:'issue-status-sync-disabled',action:'none'};
 default:fail('unrecognized workflow rule');
 }
}
export const WORKFLOW_UI_ID_QUERY='query ExactProjectWorkflowUiIds($id:ID!){node(id:$id){... on ProjectV2{id workflows(first:100){totalCount pageInfo{hasNextPage} nodes{id number name enabled updatedAt fullDatabaseId project{id}}}}}}';
function databaseId(value){
 const str=typeof value==='number'&&Number.isSafeInteger(value)?String(value):value;
 if(typeof str!=='string'||!/^([1-9][0-9]{0,19})$/.test(str))fail('native workflow UI ID unavailable');
 return str;
}
async function verifyWorkflowUiIds(backend,workflows,target){
 const r=await backend.gql(WORKFLOW_UI_ID_QUERY,'-f','id='+target.projectId),node=r?.data?.node,w=node?.workflows;
 if(r?.errors?.length||node?.id!==target.projectId||w?.pageInfo?.hasNextPage!==false||!unique(w.nodes,'id')||w.totalCount!==w.nodes.length||w.nodes.length!==workflows.length)fail('native workflow UI IDs incomplete');
 return workflows.map(x=>{
  const n=w.nodes.find(y=>y.id===x.id);
  if(!n||n.number!==x.number||n.name!==x.name||n.enabled!==x.enabled||n.updatedAt!==x.updatedAt||n.project?.id!==target.projectId)fail('native workflow identity drift');
  return {...x,fullDatabaseId:databaseId(n.fullDatabaseId)};
 });
}
function exactWorkflows(audit,workflows,target,time){
 const obs=audit.workflows;
 if(!unique(obs,'id')||obs.length!==workflows.length||!unique(obs.map(x=>x.rule??{}),'kind'))fail('workflow audit incomplete or duplicate');
 let added=0;
 for(const w of workflows){
  const a=obs.find(x=>x.id===w.id);
  const expectedName={'auto-add-subissues':'Auto-add sub-issues to project','auto-add-filtered-repo':'Auto-add to project','auto-close':'Auto-close issue','item-added':'Item added to project','item-closed':'Item closed','pull-request-linked':'Pull request linked to issue','pull-request-merged':'Pull request merged','sync-issue-status-disabled':'Sync with issue status'}[a?.rule?.kind];
  if(!a||!expectedName||a.name!==expectedName||a.number!==w.number||a.name!==w.name||a.enabled!==w.enabled||a.updatedAt!==w.updatedAt||databaseId(a.fullDatabaseId)!==w.fullDatabaseId||w.project?.id!==target.projectId||!eq(workflowRule(a.rule,target),a.rule))fail('workflow identity, timestamp or rule changed');
  evidence(a,projectUrl(target)+'/workflows/'+w.fullDatabaseId,time);
  if(a.rule.kind==='item-added'&&w.enabled)added++;
  if(a.rule.kind==='sync-issue-status-disabled'&&w.enabled)fail('issue status synchronization not isolated');
 }
 if(added!==1)fail('exact one expected Todo workflow required');
}
function fixedExpectedFieldValues(state,target,configured){
 const defs=state.fields.filter(x=>x.id===target.statusFieldId&&x.name==='Status'&&x.isIssueField===false&&x.dataType==='SINGLE_SELECT');
 if(defs.length!==1||!Array.isArray(defs[0].options))fail('Status field unavailable');
 const option=defs[0].options.filter(x=>x.id===target.todoOptionId&&x.name==='Todo'&&typeof x.color==='string');
 const titles=state.fields.filter(x=>x.id===target.titleFieldId&&x.name==='Title'&&x.dataType==='TITLE'&&x.isIssueField===false);
 if(titles.length!==1)fail('native Title field not verified');
 const expected=option.length===1?{
  [target.statusFieldId]:{type:'ProjectV2ItemFieldSingleSelectValue',optionId:target.todoOptionId,name:'Todo',color:option[0].color},
  [target.titleFieldId]:{type:'ProjectV2ItemFieldTextValue',text:target.title}
 }:null;
 if(!expected||!eq(expected,configured))fail('expected new item fields not exact audited Title plus Todo');
 return expected;
}
export async function prepareAuditedMembershipHost({target,backend,callRead,auditFile,auditSha256,journal,now=Date.now}={}){
 target=exactTarget(target);
 if(![backend?.gql,backend?.gh,callRead,journal?.state,journal?.claim,journal?.finish,now].every(f=>typeof f==='function'))fail('trusted native host, read client and durable journal required');
 const auditConfig={file:auditFile,checksum:auditSha256,target,now};
 const firstAudit=readAudit(auditConfig);
 await probeSource(backend,target,{initial:true});
 let sourcePlacement;
 const nativeReadState=createMembershipConversionReader({target,callRead,query:createMembershipReadQuery(backend),verifyIsolation:async({project,repository,workflows,scopeFingerprint})=>{
  const currentAudit=readAudit(auditConfig),time=now();
  const withUiIds=await verifyWorkflowUiIds(backend,workflows,target);
  exactWorkflows(currentAudit,withUiIds,target,time);
  const apps=await externalInventory(backend,target);
  exactExternal(currentAudit,apps,target,time);
  sourcePlacement=await probeSource(backend,target);
  return {verified:true,scopeFingerprint,projectId:project.id,repositoryId:repository.id,auditId:auditSha256,externalSideEffectsExcluded:true,workflowTriggersVerified:true};
 }});
 const expectedProjectFieldValues=firstAudit.expectedProjectFieldValues;
 // One complete state read per plan evaluation; independently re-check
 // the current option metadata and source's exact project item ID every time.
 const readState=async()=>{
  const state=await nativeReadState();
  fixedExpectedFieldValues(state,target,expectedProjectFieldValues);
  const membership=state.items.find(i=>i.content.id===target.contentId);
  if((membership?.id??null)!==sourcePlacement?.projectItemId)fail('source membership identity differs from Project inventory');
  return state;
 };
 const plan=await createMembershipAddPlan({target:{...target,expectedProjectFieldValues},readState});
 if(await journal.state(plan.intentKey)!==null)fail('intent previously claimed');
 const writer=createFixedMembershipConversionWriter({plan,target,backend});
 return Object.freeze({
  membershipAddPlan:plan,
  preflight:{verifiedReadOnly:true,projectId:target.projectId,repositoryId:target.repositoryId,issueId:target.contentId,expectedStatus:'Todo',auditSha256,expiresAt:firstAudit.expiresAt},
  async writeOnce(name,args){
   if(name!==plan.operation||await journal.state(plan.intentKey)!=='claimed')fail('exact durable approval claim required');
   return writer(name,args);
  }
 });
}


export {verifyWorkflowUiIds,exactWorkflows,externalInventory};
