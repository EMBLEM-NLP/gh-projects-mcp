// Offline-prepared owner host candidate: no listener, no connector registration.
// Only the trusted local launcher can supply the private audit and backend.
import {createHash} from 'node:crypto';
import {constants,openSync,fstatSync,lstatSync,readFileSync,closeSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute} from 'node:path';
import {createMembershipReadQuery} from './membership-conversion-reader.mjs';
import {createFixedViewRenameReader,createFixedViewRenamePlan,VIEW_RENAME_MUTATION} from './view-rename-plan.mjs';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
// Only a successful audited host preparation may mint the exact tuple.
// Structural copies or a swapped backend, target or journal are not trusted.
const auditedCapabilities=new WeakMap();
export function isAuditedViewRenameCapability(plan,target,backend,journal){
 const c=plan&&auditedCapabilities.get(plan);
 return !!c&&c.target===target&&c.backend===backend&&c.journal===journal;
}
const fail=m=>{throw Error('Audited view rename denied: '+m)};
const str=x=>typeof x==='string'&&x.length>0&&x.length<=1024;
const digest=x=>createHash('sha256').update(x).digest('hex');
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const eq=(a,b)=>canonical(a)===canonical(b);
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=(x,p)=>str(x)&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(x);
const login=x=>str(x)&&/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(x);
const distinct=(xs,key)=>Array.isArray(xs)&&xs.every(x=>x&&typeof x[key]!=='undefined')&&new Set(xs.map(x=>x[key])).size===xs.length;
const epoch=x=>typeof x==='string'?Date.parse(x):NaN;
const maxAge=20*60*1000;
const projectUrl=t=>'https://github.com/orgs/'+t.owner+'/projects/'+t.number;
const repoUrl=t=>'https://github.com/'+t.repoOwner+'/'+t.repo;
const orgUrl=t=>'https://github.com/organizations/'+t.owner+'/settings';
const allowedEvents=['project','project_card','project_column','projects_v2','projects_v2_item','projects_v2_status_update'];
export const VIEW_RENAME_SCOPE_QUERY='query ExactViewRenameScope($owner:String!,$number:Int!,$repo:String!){viewer{login} organization(login:$owner){login projectV2(number:$number){id number public closed url} repository(name:$repo){id nameWithOwner visibility isArchived hasIssuesEnabled}}}';
export const VIEW_RENAME_WORKFLOW_QUERY='query ExactViewRenameWorkflows($id:ID!){node(id:$id){... on ProjectV2{id workflows(first:100){totalCount pageInfo{hasNextPage} nodes{id number name enabled updatedAt fullDatabaseId project{id}}}}}}';
function exactTarget(t){
 if(!login(t?.owner)||!login(t.githubLogin)||t.repoOwner!==t.owner||!str(t.repo)||!/^[A-Za-z0-9_.-]{1,100}$/.test(t.repo)||!id(t.projectId,'PVT')||!id(t.repositoryId,'R')||
 !id(t.viewId,'PVTV')||!id(t.controlViewId,'PVTV')||t.viewId===t.controlViewId||!Number.isSafeInteger(t.number)||t.number<1||!Number.isSafeInteger(t.viewNumber)||t.viewNumber<=1||
 !str(t.oldName)||!str(t.newName)||t.oldName.trim()!==t.oldName||t.newName.trim()!==t.newName||t.oldName.toLowerCase()===t.newName.toLowerCase()||!str(t.statusFieldId)||!str(t.todoOptionId))fail('exact organization/private repo and nondefault view target required');
 return structuredClone(t);
}
function owned(st,dir){return st.uid===process.getuid()&&(st.mode&0o077)===0&&(dir?st.isDirectory():st.isFile())&&!st.isSymbolicLink();}
function auditFileBytes(file){
 if(typeof process.getuid!=='function'||typeof file!=='string'||!isAbsolute(file)||realpathSync(file)!==file||!owned(lstatSync(dirname(file)),true))fail('owner-only audit directory required');
 const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{const st=fstatSync(fd);if(!owned(st,false)||st.nlink!==1||st.size<2||st.size>65536)fail('private exact audit file required');
  const data=readFileSync(fd);if(data.length!==st.size)fail('audit changed during read');return data;
 }finally{closeSync(fd);}
}
function evidence(e,url,now){
 const x=epoch(e?.observedAt);
 if(e?.sourceUrl!==url||!sha(e.evidenceSha256)||!Number.isFinite(x)||x>now||now-x>maxAge)fail('fresh owner review evidence missing');
}
function readAudit({target,file,checksum,now}){
 if(!sha(checksum))fail('owner-pinned audit hash required');const bytes=auditFileBytes(file);if(digest(bytes)!==checksum)fail('audit checksum changed');
 let a;try{a=JSON.parse(bytes.toString('utf8'));}catch{fail('invalid audit file');}
 const t=now(),made=epoch(a?.auditedAt),expiry=epoch(a?.expiresAt);
 if(a?.schema!=='view-rename-owner-audit-v1'||a.reviewerLogin!==target.githubLogin||!eq(a.target,target)||!Number.isFinite(t)||!Number.isFinite(made)||!Number.isFinite(expiry)||made>t||t>=expiry||expiry-made>maxAge||t-made>maxAge)fail('audit expired, wrong owner or exact scope');
 if(!eq(a.expectedEffect,{operation:'gh_project_view_edit',projectId:target.projectId,viewId:target.viewId,viewNumber:target.viewNumber,oldName:target.oldName,newName:target.newName,unchanged:['layout','filter','visibleFields','sort','grouping','peerViews','projectItems','fieldValues','repositoryRecords','workflows','statusUpdates']}))fail('audit expected effect not title-only');
 evidence(a.viewReview,projectUrl(target)+'/views/'+target.viewNumber,t);
 return a;
}
async function verifyScope(backend,t){
 const r=await backend.gql(VIEW_RENAME_SCOPE_QUERY,'-f','owner='+t.owner,'-F','number='+t.number,'-f','repo='+t.repo);
 const d=r?.data,o=d?.organization,p=o?.projectV2,repo=o?.repository;
 if(r?.errors?.length||d?.viewer?.login!==t.githubLogin||o?.login!==t.owner||p?.id!==t.projectId||p.number!==t.number||p.url!==projectUrl(t)||p.public!==false||p.closed!==false||repo?.id!==t.repositoryId||repo.nameWithOwner!==t.repoOwner+'/'+t.repo||repo.visibility!=='PRIVATE'||repo.isArchived!==false||repo.hasIssuesEnabled!==true)fail('current exact private Project/repository/viewer unavailable');
}
const dbId=x=>typeof x==='number'&&Number.isSafeInteger(x)?String(x):x;
function rule(r,t){
 const f=t.statusFieldId;
 switch(r?.kind){
 case 'auto-add-subissues':return {kind:r.kind,trigger:'item-has-subissues',action:'add-subissues'};
 case 'auto-add-filtered-repo':if(!str(r.filter)||r.repositoryId!==t.repositoryId)fail('unreviewed auto-add scope');return {kind:r.kind,trigger:'repository-issue-matches-filter',action:'add-to-project',repositoryId:t.repositoryId,filter:r.filter};
 case 'auto-close':return {kind:r.kind,trigger:'status-changed',action:'close-issue',fieldId:f,status:'Done'};
 case 'item-added':return {kind:r.kind,trigger:'issue-or-pull-request-added',action:'set-status',fieldId:f,status:'Todo',optionId:t.todoOptionId};
 case 'item-closed':return {kind:r.kind,trigger:'issue-or-pull-request-closed',action:'set-status',fieldId:f,status:'Done'};
 case 'pull-request-linked':return {kind:r.kind,trigger:'pull-request-linked-to-issue',action:'set-status',fieldId:f,status:'In Progress'};
 case 'pull-request-merged':return {kind:r.kind,trigger:'pull-request-merged',action:'set-status',fieldId:f,status:'Done'};
 case 'sync-issue-status-disabled':return {kind:r.kind,trigger:'issue-status-sync-disabled',action:'none'};
 default:fail('unknown workflow rule');
 }
}
const workflowNames={'auto-add-subissues':'Auto-add sub-issues to project','auto-add-filtered-repo':'Auto-add to project','auto-close':'Auto-close issue','item-added':'Item added to project','item-closed':'Item closed','pull-request-linked':'Pull request linked to issue','pull-request-merged':'Pull request merged','sync-issue-status-disabled':'Sync with issue status'};
async function verifyWorkflows(backend,t,workflow,audit,time){
 const response=await backend.gql(VIEW_RENAME_WORKFLOW_QUERY,'-f','id='+t.projectId);
 const n=response?.data?.node,w=n?.workflows;
 if(response?.errors?.length||n?.id!==t.projectId||w?.pageInfo?.hasNextPage!==false||!distinct(w.nodes,'id')||w.totalCount!==w.nodes.length||w.nodes.length>=100||!distinct(workflow,'id')||workflow.length!==w.nodes.length||!distinct(audit.workflows,'id')||audit.workflows.length!==w.nodes.length)fail('incomplete native workflow catalogue');
 for(const observed of w.nodes){
  const list=workflow.find(x=>x.id===observed.id),a=audit.workflows.find(x=>x.id===observed.id),nativeDb=dbId(observed.fullDatabaseId);
  if(!list||!a||!/^[1-9][0-9]{0,19}$/.test(nativeDb??'')||observed.project?.id!==t.projectId||list.project?.id!==t.projectId||a.name!==workflowNames[a.rule?.kind]||!eq(a.rule,rule(a.rule,t))||a.rule.kind==='sync-issue-status-disabled'&&observed.enabled!==false||
     ['name','number','enabled','updatedAt'].some(k=>a[k]!==observed[k]||list[k]!==observed[k])||dbId(a.fullDatabaseId)!==nativeDb||a.viewNameDependency!==false||a.triggeredByTitleRename!==false)fail('workflow identity or exact side-effect review differs');
  evidence(a,projectUrl(t)+'/workflows/'+nativeDb,time);
 }
}
async function readExternal(backend,t){
 const read=async path=>{const r=await backend.gh('api',path);if(r?.status!==0||typeof r.stdout!=='string'||Buffer.byteLength(r.stdout)>524288)fail('external inventory unavailable');try{return JSON.parse(r.stdout);}catch{fail('invalid external inventory');}};
 const base='repos/'+t.repoOwner+'/'+t.repo;
 const actions=await read(base+'/actions/workflows?per_page=100&page=1'),rh=await read(base+'/hooks?per_page=100&page=1'),oh=await read('orgs/'+t.owner+'/hooks?per_page=100&page=1'),apps=await read('orgs/'+t.owner+'/installations?per_page=100&page=1');
 if(actions?.total_count!==0||!eq(actions.workflows,[])||!eq(rh,[])||!eq(oh,[])||!Number.isSafeInteger(apps?.total_count)||apps.total_count<0||apps.total_count>=100||!distinct(apps.installations,'id')||apps.installations.length!==apps.total_count)fail('Actions, hooks or app inventory incomplete/non-isolated');
 return apps.installations.map(a=>{
  if(!Number.isSafeInteger(a.id)||!Number.isSafeInteger(a.app_id)||!str(a.app_slug)||!str(a.updated_at)||!['all','selected'].includes(a.repository_selection)||!Object.hasOwn(a,'suspended_at')||!a.permissions||Array.isArray(a.permissions)||!Object.values(a.permissions).every(x=>['read','write','admin'].includes(x))||!Array.isArray(a.events)||!a.events.every(str)||new Set(a.events).size!==a.events.length)fail('installed application evidence incomplete');
  return {id:a.id,appId:a.app_id,slug:a.app_slug,repositorySelection:a.repository_selection,permissions:a.permissions,events:[...a.events].sort(),updatedAt:a.updated_at,suspendedAt:a.suspended_at};
 }).sort((a,b)=>a.id-b.id);
}
function verifyExternal(a,apps,t,time){
 const e=a.external,repo=repoUrl(t),org=orgUrl(t);
 if(!e||!eq(e.repoActions?.observed,[])||!eq(e.repoHooks?.observed,[])||!eq(e.orgHooks?.observed,[])||!eq(e.installations?.observed,apps)||!distinct(e.pollingReview?.observed,'id')||e.pollingReview.observed.length!==apps.length||
 !eq(e.knownAutomations?.observed,[])||e.knownAutomations.method!=='independently-reviewed-known-automation-registry'||!eq(e.eventModel?.possibleProjectEvents,allowedEvents)||e.eventModel?.assumesNoWebhook!==false)fail('external automation or event review missing');
 evidence(e.repoActions,repo+'/actions',time);evidence(e.repoHooks,repo+'/settings/hooks',time);evidence(e.orgHooks,org+'/hooks',time);evidence(e.installations,org+'/installations',time);evidence(e.pollingReview,org+'/installations',time);evidence(e.knownAutomations,org+'/installations',time);
 evidence(e.eventModel,'https://docs.github.com/en/webhooks/webhook-events-and-payloads',time);
 for(const app of apps){
  const review=e.pollingReview.observed.find(x=>x.id===app.id),canWrite=Object.values(app.permissions).some(v=>v!=='read');
  if(!review||review.appSlug!==app.slug||review.installationUpdatedAt!==app.updatedAt)fail('installed polling review stale');
  // Do not assume GitHub dispatches no event for view changes; hold any
  // write-capable Project listener and require owner-reviewed polling exclusion.
  if(canWrite&&(app.events.some(v=>v==='*'||v.startsWith('project'))||review.method!=='reviewed-client-configuration-excludes-project-and-view'))fail('write-capable Project listener or polling not isolated');
  if(!canWrite&&review.method!=='verified-read-only-installation')fail('read-only application assessment missing');
  evidence(review,org+'/installations/'+app.id,time);
 }
}
export async function prepareAuditedViewRenameHost({target,backend,callRead,auditFile,auditSha256,journal,now=Date.now}={}){
 target=Object.freeze(exactTarget(target));
 if(![backend?.gql,backend?.gh,callRead,journal?.state,journal?.claim,journal?.finish,now].every(x=>typeof x==='function'))fail('trusted native backend, read adapter, journal required');
 const cfg={target,file:auditFile,checksum:auditSha256,now};const initial=readAudit(cfg);await verifyScope(backend,target);
 const readState=createFixedViewRenameReader({target,callRead,query:createMembershipReadQuery(backend),backend,ownerRoot:()=> 'organization',
  verifyIsolation:async({project,repository,workflows,scopeFingerprint})=>{
   const current=readAudit(cfg),time=now();await verifyScope(backend,target);
   await verifyWorkflows(backend,target,workflows,current,time);const apps=await readExternal(backend,target);verifyExternal(current,apps,target,time);
   return {verified:true,projectId:project.id,repositoryId:repository.id,scopeFingerprint,auditId:auditSha256,externalSideEffectsExcluded:true,workflowTriggersVerified:true};
  }});
 const plan=await createFixedViewRenamePlan({target,readState});
 if(await journal.state(plan.intentKey)!==null)fail('intent already claimed');
 let attempted=false;
 const expected=['-f','view='+target.viewId,'-f','title='+target.newName];
 // The owner host constructs the existing fixed native writer using this
 // capability, not a generic backend. No call without the approval claim.
 const viewRenameBackend=Object.freeze({
  async gql(){fail('exact durable claimed rename only');},
  async writeWithApproval(document,flags,approvalDeadline){
   if(attempted||document!==VIEW_RENAME_MUTATION||!eq(flags,expected)||await journal.state(plan.intentKey)!=='claimed')fail('exact durable claimed rename only');
   assertApprovalDeadline(approvalDeadline);
   readAudit(cfg);if((await plan.read()).before!==true||attempted||await journal.state(plan.intentKey)!=='claimed')fail('exact approved before state no longer matches');
   // The final async preflight may span a long sequence of native reads.
   // Recheck both independently pinned audit age and consumed challenge
   // deadline immediately before the single backend mutation, without an
   // intervening await. An expired claim is terminal; never retry.
   if(attempted)fail('exact approved write already attempted');
   readAudit(cfg);assertApprovalDeadline(approvalDeadline);
   attempted=true;return backend.gql(document,...flags);
  }
 });
 auditedCapabilities.set(plan,Object.freeze({target,backend:viewRenameBackend,journal}));
 return Object.freeze({viewRenamePlan:plan,viewRenameTarget:target,viewRenameBackend,preflight:Object.freeze({verifiedReadOnly:true,projectId:target.projectId,viewId:target.viewId,controlViewId:target.controlViewId,oldName:target.oldName,newName:target.newName,ownerAuditSha256:auditSha256,expiresAt:initial.expiresAt})});
}
