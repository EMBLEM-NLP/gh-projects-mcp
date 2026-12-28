// Owner-host candidate only. Never register this as an independent connector
// tool. Host credentials, target and audit come from trusted private config.
import {createHash} from 'node:crypto';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {constants,openSync,fstatSync,lstatSync,readFileSync,closeSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute} from 'node:path';
import {SOURCE_MEMBERSHIP_QUERY,WORKFLOW_UI_ID_QUERY,verifyWorkflowUiIds,exactWorkflows,externalInventory} from './audited-membership-host.mjs';
import {createMembershipConversionReader,createMembershipReadQuery,REPOSITORY_READ_QUERY,DRAFT_READ_QUERY} from './membership-conversion-reader.mjs';
import {createDraftConversionPlan} from './membership-conversion-plan.mjs';
import {createFixedMembershipConversionWriter,CONVERSION_MUTATION} from './membership-conversion-writer.mjs';
// Capability is private to this audited host. There is no exported mint.
const auditedPlans=new WeakMap();
export const isAuditedIsolatedConversionPlan=plan=>!!plan&&auditedPlans.has(plan);
export function isAuditedIsolatedConversionBinding(plan,writeOnce,journal){const x=plan&&auditedPlans.get(plan);return !!x&&x.writeOnce===writeOnce&&x.journal===journal;}
const fail=m=>{throw Error('Audited conversion host denied: '+m)};
const sha=x=>createHash('sha256').update(x).digest('hex');
const canon=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b)=>canon(a)===canon(b);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const str=x=>typeof x==='string'&&x.length>0;
const node=(x,p)=>typeof x==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(x);
const positive=x=>Number.isSafeInteger(x)&&x>0;
const empty=c=>c?.totalCount===0&&eq(c.nodes,[])&&c.pageInfo?.hasNextPage===false;
const account=/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/,repoName=/^[A-Za-z0-9_.-]{1,100}$/;
export const CONVERSION_EVENT_SOURCES=Object.freeze([
 'https://docs.github.com/en/graphql/reference/projects#convertprojectv2draftissueitemtoissue',
 'https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-items-in-your-project/converting-draft-issues-to-issues',
 'https://docs.github.com/en/webhooks/webhook-events-and-payloads#issues',
 'https://docs.github.com/en/webhooks/webhook-events-and-payloads#projects_v2_item',
 'https://github.github.com/gh-aw/reference/webhook-triggers/'
]);
function exactTarget(t){
 const record=r=>node(r?.id,'I')&&positive(r.number)&&str(r.title)&&digest(r.bodySha256);
 if(!account.test(t?.owner??'')||t.repoOwner!==t.owner||!repoName.test(t.repo??'')||!positive(t.organizationId)||!positive(t.number)||!account.test(t.githubLogin??'')||!node(t.projectId,'PVT')||!node(t.repositoryId,'R')||!node(t.itemId,'PVTI')||!node(t.draftId,'DI')||!str(t.title)||typeof t.body!=='string'||!str(t.titleFieldId)||!str(t.statusFieldId)||!str(t.todoOptionId)||t.titleFieldId===t.statusFieldId||!record(t.member)||!record(t.control)||!node(t.member.itemId,'PVTI')||t.member.itemId===t.itemId||t.member.id===t.control.id||t.member.number===t.control.number||t.title===t.member.title||t.title===t.control.title)fail('fixed isolated draft, existing member and off-project control required');
 return structuredClone(t);
}
function auditBytes(path){
 if(!isAbsolute(path)||realpathSync(path)!==path)fail('private real audit path required');
 const d=lstatSync(dirname(path));if(!d.isDirectory()||d.isSymbolicLink()||d.uid!==process.getuid()||(d.mode&0o077)!==0)fail('owner-only audit directory required');
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{const s=fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)!==0||s.nlink!==1||s.size<2||s.size>65536)fail('owner-only audit file required');const b=readFileSync(fd);if(b.length!==s.size)fail('audit changed while reading');return b;}finally{closeSync(fd);}
}
function readAudit(path,checksum,target,now){
 const b=auditBytes(path);if(!digest(checksum)||sha(b)!==checksum)fail('owner-pinned audit checksum differs');
 const a=JSON.parse(b.toString('utf8')),time=now(),made=Date.parse(a.auditedAt),expiry=Date.parse(a.expiresAt);
 if(a.schema!=='isolated-conversion-owner-audit-v1'||a.reviewerLogin!==target.githubLogin||!eq(a.target,target)||!Number.isFinite(made)||!Number.isFinite(expiry)||made>time||expiry<=time||time-made>1200000||expiry-made>1200000)fail('fresh exact owner conversion audit required');return a;
}
function evidence(e,url,time){const observed=Date.parse(e?.observedAt);if(e?.sourceUrl!==url||!digest(e.evidenceSha256)||!Number.isFinite(observed)||observed>time||time-observed>1200000)fail('fresh independent evidence missing');}
function verifyExternal(a,t,time){
 const e=a.external,repo='https://github.com/'+t.owner+'/'+t.repo,org='https://github.com/organizations/'+t.owner+'/settings';
 for(const [k,url] of Object.entries({repoActions:repo+'/actions',repoHooks:repo+'/settings/hooks',orgHooks:org+'/hooks',installations:org+'/installations',pollingClientReview:org+'/installations',otherAutomationReview:org+'/installations'})){
  if(!eq(e?.[k]?.observed,[]))fail('conversion requires empty external receivers');evidence(e[k],url,time);
 }
 if(e.otherAutomationReview.method!=='independently-reviewed-known-automation-registry'||e.otherAutomationReview.conversionEventsReviewed!==true)fail('conversion-specific polling/registry audit required');
 const m=e.conversionEventModel;evidence(m,CONVERSION_EVENT_SOURCES[0],time);
 if(!eq(m?.expectedEvents,['issues.opened','projects_v2_item.converted'])||!eq(m?.possiblyAdditionalProjectEvents,['projects_v2_item.created','projects_v2_item.edited'])||!eq(m.sources,CONVERSION_EVENT_SOURCES)||m.newRepositoryIssueExpected!==true||m.universalNonEmissionClaim!==false)fail('conversion-specific event evidence required');
}
function verifyRecord(n,r,t){
 if(n?.id!==r.id||n.number!==r.number||n.title!==r.title||typeof n.body!=='string'||sha(n.body)!==r.bodySha256||n.url!=='https://github.com/'+t.owner+'/'+t.repo+'/issues/'+r.number||n.state!=='OPEN'||n.repository?.id!==t.repositoryId||!empty(n.labels)||!empty(n.assignees)||n.milestone!==null)fail('repository issue identity or metadata drift');
}
async function placement(backend,t,r,itemId){
 const raw=await backend.gql(SOURCE_MEMBERSHIP_QUERY,'-f','id='+r.id),n=raw?.data?.node;
 if(raw?.errors?.length||raw?.data?.viewer?.login!==t.githubLogin||n?.__typename!=='Issue'||n.repository?.nameWithOwner!==t.owner+'/'+t.repo||n.repository.visibility!=='PRIVATE'||n.repository.isArchived!==false||n.repository.hasIssuesEnabled!==true||n.parent!==null||n.subIssuesSummary?.total!==0)fail('issue relationships unavailable');
 verifyRecord(n,r,t);
 for(const k of ['subIssues','blockedBy','blocking','closedByPullRequestsReferences','timelineItems'])if(!empty(n[k]))fail('unexpected issue relationship');
 const p=n.projectItems;
 if(itemId===null){if(!empty(p))fail('control must remain off-project');}
 else if(p?.totalCount!==1||p.pageInfo?.hasNextPage!==false||p.nodes?.length!==1||p.nodes[0]?.id!==itemId||p.nodes[0]?.isArchived!==false||p.nodes[0]?.project?.id!==t.projectId)fail('issue placement drift');
}
export async function prepareAuditedDraftConversionHost({target,backend,callRead,auditFile,auditSha256,journal,now=Date.now}={}){
 const t=exactTarget(target);
 if(![backend?.gql,backend?.gh,callRead,journal?.state,journal?.claim,journal?.finish,now].every(f=>typeof f==='function'))fail('trusted native host, read adapter and durable journal required');
 const audit=()=>readAudit(auditFile,auditSha256,t,now),first=audit();
 let newRecord=null;
 async function exactRepo(result){
  const r=result?.data?.repository,nodes=r?.issues?.nodes;
  if(result?.errors?.length||r?.id!==t.repositoryId||r.owner?.login!==t.owner||r.name!==t.repo||r.visibility!=='PRIVATE'||r.isArchived!==false||r.hasIssuesEnabled!==true||!empty(r.pullRequests)||!Array.isArray(nodes)||![2,3].includes(nodes.length)||r.issues?.totalCount!==nodes.length||r.issues?.pageInfo?.hasNextPage!==false)fail('exact two-to-three repository record inventory required');
  for(const x of [t.member,t.control])verifyRecord(nodes.find(n=>n.id===x.id),x,t);
  const added=nodes.filter(x=>![t.member.id,t.control.id].includes(x.id));newRecord=null;
  if(added.length){const n=added[0];if(added.length!==1||!node(n.id,'I')||!positive(n.number)||[t.member.number,t.control.number].includes(n.number))fail('new issue identity unavailable');newRecord={id:n.id,number:n.number,title:t.title,bodySha256:sha(t.body)};verifyRecord(n,newRecord,t);}
  return result;
 }
 const native={
  async gql(doc,...flags){audit();
   if(doc===REPOSITORY_READ_QUERY&&eq(flags,['-f','owner='+t.owner,'-f','repo='+t.repo]))return exactRepo(await backend.gql(doc,...flags));
   if(doc===DRAFT_READ_QUERY&&eq(flags,['-f','itemId='+t.itemId]))return backend.gql(doc,...flags);
   if(doc===WORKFLOW_UI_ID_QUERY&&eq(flags,['-f','id='+t.projectId]))return backend.gql(doc,...flags);
   fail('native document not in fixed plan');
  },
  async gqlWithApprovalDeadline(doc,flags,approvalDeadline){audit();if(doc!==CONVERSION_MUTATION||!eq(flags,['-f','item='+t.itemId,'-f','repository='+t.repositoryId]))fail('native conversion outside fixed scope');assertApprovalDeadline(approvalDeadline);return backend.gql(doc,...flags);},
  async gh(name,path,...args){audit();const repo=t.owner+'/'+t.repo;if(name!=='api'||args.length||!['repos/'+repo+'/actions/workflows?per_page=100&page=1','repos/'+repo+'/hooks?per_page=100&page=1','orgs/'+t.owner+'/hooks?per_page=100&page=1','orgs/'+t.owner+'/installations?per_page=100&page=1'].includes(path))fail('REST outside fixed audit scope');return backend.gh(name,path);}
 };
 async function soleOwner(){
  const get=async p=>{const r=await backend.gh('api',p);if(r?.status!==0||typeof r.stdout!=='string')fail('owner inventory unavailable');return JSON.parse(r.stdout);};
  const org=await get('orgs/'+t.owner),member=await get('orgs/'+t.owner+'/members?role=all&per_page=100&page=1'),admin=await get('orgs/'+t.owner+'/members?role=admin&per_page=100&page=1');
  if(org?.id!==t.organizationId||org.login!==t.owner||!Array.isArray(member)||!Array.isArray(admin)||member.length!==1||admin.length!==1||member[0]?.login!==t.githubLogin||admin[0]?.login!==t.githubLogin)fail('sole owner scope changed');
 }
 const collect=createMembershipConversionReader({target:t,callRead,query:createMembershipReadQuery(native),verifyIsolation:async ({project,repository,workflows,scopeFingerprint})=>{
  const a=audit(),kinds=['auto-add-subissues','auto-close','item-added','item-closed','pull-request-linked','pull-request-merged'];
  if(a.workflows?.length!==6||!eq([...a.workflows.map(x=>x.rule?.kind)].sort(),[...kinds].sort())||a.workflows.some(w=>w.enabled!==true))fail('six exact enabled workflow rules required');
  await soleOwner();exactWorkflows(a,await verifyWorkflowUiIds(native,workflows,t),t,now());
  if((await externalInventory(native,t)).length!==0)fail('installed applications block conversion');
  verifyExternal(a,t,now());
  await placement(backend,t,t.member,t.member.itemId);await placement(backend,t,t.control,null);if(newRecord)await placement(backend,t,newRecord,t.itemId);
  return {verified:true,scopeFingerprint,projectId:project.id,repositoryId:repository.id,auditId:auditSha256,externalSideEffectsExcluded:true,workflowTriggersVerified:true};
 }});
 const todoFields=(title,color)=>({[t.titleFieldId]:{type:'ProjectV2ItemFieldTextValue',text:title},[t.statusFieldId]:{type:'ProjectV2ItemFieldSingleSelectValue',optionId:t.todoOptionId,name:'Todo',color}});
 const readState=async()=>{
  const s=await collect(),member=s.items.find(i=>i.id===t.member.itemId),draft=s.items.find(i=>i.id===t.itemId),status=s.fields.find(f=>f.id===t.statusFieldId&&f.name==='Status'&&f.dataType==='SINGLE_SELECT'&&f.isIssueField===false),title=s.fields.find(f=>f.id===t.titleFieldId&&f.name==='Title'&&f.dataType==='TITLE'&&f.isIssueField===false),todo=status?.options?.find(x=>x.id===t.todoOptionId&&x.name==='Todo');
  if(s.items.length!==2||member?.content?.id!==t.member.id||!draft||!title||typeof todo?.color!=='string'||!eq(member.projectFieldValues,todoFields(t.member.title,todo.color))||!eq(draft.projectFieldValues,todoFields(t.title,todo.color))||draft.content.title!==t.title||draft.content.body!==t.body||!eq(draft.content.assignees,[]))fail('exact draft, accepted member and Todo fields required');
  if(draft.content.kind==='DRAFT_ISSUE'){if(draft.content.id!==t.draftId||s.repositoryRecords.length!==2||newRecord!==null)fail('draft baseline/destination conflict');}
  else if(draft.content.kind!=='ISSUE'||draft.content.id!==newRecord?.id||s.repositoryRecords.length!==3)fail('converted issue identity mismatch');
  return s;
 };
 const plan=await createDraftConversionPlan({target:t,readState});
 if(await journal.state(plan.intentKey)!==null)fail('intent previously claimed');
 const writer=createFixedMembershipConversionWriter({plan,target:t,backend:native,requireApprovalDeadline:true});
 const writeOnce=async(name,args,approvalDeadline)=>{if(name!==plan.operation||await journal.state(plan.intentKey)!=='claimed')fail('exact durable conversion claim required');assertApprovalDeadline(approvalDeadline);return writer(name,args,approvalDeadline);};
 auditedPlans.set(plan,Object.freeze({writeOnce,journal}));
 return Object.freeze({conversionPlan:plan,preflight:{verifiedReadOnly:true,projectId:t.projectId,repositoryId:t.repositoryId,expiresAt:first.expiresAt,auditSha256},writeOnce});
}
