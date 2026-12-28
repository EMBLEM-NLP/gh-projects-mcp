// Review candidate: one exact issue label assignment in existing audited private canary.
// Trusted host only. No listener, credential handling, connector registration or live launch.
import {createHash} from 'node:crypto';
import {constants,openSync,fstatSync,lstatSync,readFileSync,closeSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute} from 'node:path';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {SOURCE_MEMBERSHIP_QUERY,WORKFLOW_UI_ID_QUERY,verifyWorkflowUiIds,exactWorkflows,externalInventory} from './audited-membership-host.mjs';
import {createMembershipConversionReader,createMembershipReadQuery,REPOSITORY_READ_QUERY} from './membership-conversion-reader.mjs';
const branded=new WeakMap();
export const isAuditedLabelAssignmentPlan=p=>!!p&&branded.has(p);
export const isAuditedLabelAssignmentBinding=(p,writeOnce,journal)=>isAuditedLabelAssignmentPlan(p)&&branded.get(p).writeOnce===writeOnce&&branded.get(p).journal===journal;
const fail=m=>{throw Error('Audited label assignment denied: '+m)};
const canon=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b)=>canon(a)===canon(b),sha=x=>createHash('sha256').update(x).digest('hex'),digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const hash=x=>sha(canon(x));
const node=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(v);
const non=x=>typeof x==='string'&&x.length>0;
const owner=/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/,repo=/^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;
const safeName=x=>typeof x==='string'&&/^canary-label-[a-z0-9-]{1,30}$/.test(x);
const safeColor=x=>typeof x==='string'&&/^[a-f0-9]{6}$/.test(x);
const safeDesc=x=>typeof x==='string'&&x.length>0&&x.length<=100&&!/[@#\r\n]/.test(x)&&!(/https?:\/\//i.test(x));
const empty=c=>c?.totalCount===0&&eq(c.nodes,[])&&c.pageInfo?.hasNextPage===false;
const sorted=v=>[...v].sort((a,b)=>a.id.localeCompare(b.id));
const repoURL=t=>'https://github.com/'+t.owner+'/'+t.repo;
const orgURL=t=>'https://github.com/organizations/'+t.owner+'/settings';
const labelFields='id name color description isDefault';
export const LABEL_READ=`query ExactAuditedLabelCatalog($owner:String!,$repo:String!){viewer{login} repository(owner:$owner,name:$repo){id nameWithOwner visibility isArchived hasIssuesEnabled viewerPermission labels(first:100){totalCount pageInfo{hasNextPage endCursor} nodes{${labelFields}}}}}`;
export const ASSIGN_MUTATION=`mutation ExactAuditedLabelAssignment($issue:ID!,$label:ID!){addLabelsToLabelable(input:{labelableId:$issue,labelIds:[$label]}){labelable{__typename ... on Issue{id repository{id} labels(first:2){totalCount pageInfo{hasNextPage} nodes{id name}}}}}}`;
export const ASSIGN_EVENT_SOURCES=Object.freeze(['https://docs.github.com/en/graphql/reference/issues#addlabelstolabelable','https://docs.github.com/en/webhooks/webhook-events-and-payloads#issues','https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#issues','https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/adding-items-automatically']);
function exactTarget(t){
 if(!owner.test(t?.owner??'')||t.repoOwner!==t.owner||!repo.test(t.repo??'')||!owner.test(t.githubLogin??'')||!Number.isSafeInteger(t.organizationId)||t.organizationId<=0||!Number.isSafeInteger(t.number)||t.number<=0||!node(t.projectId,'PVT')||!node(t.repositoryId,'R')||!non(t.statusFieldId)||!non(t.todoOptionId)||!t.label||!eq(Object.keys(t.label).sort(),['color','description','name'])||!safeName(t.label?.name)||!safeColor(t.label.color)||!safeDesc(t.label.description)||!Array.isArray(t.controls)||t.controls.length!==3||t.controls.some(c=>!node(c?.id,'I')||!Number.isSafeInteger(c.number)||c.number<=0||!non(c.title)||!digest(c.bodySha256)||!(c.projectItemId===null||node(c.projectItemId,'PVTI')))||new Set(t.controls.map(c=>c.id)).size!==3||new Set(t.controls.map(c=>c.number)).size!==3||t.controls.filter(c=>c.projectItemId===null).length!==1||new Set(t.controls.filter(c=>c.projectItemId!==null).map(c=>c.projectItemId)).size!==2)fail('exact three repository issues and two Project controls required');
 if(t.controls.find(c=>c.number===2)?.projectItemId!==null||!t.controls.find(c=>c.number===1)?.projectItemId||!t.controls.find(c=>c.number===3)?.projectItemId||t.issueId!==t.controls.find(c=>c.number===3)?.id||t.issueNumber!==3||!node(t.labelId,'LA')||t.repo!=='project-canary'||!eq(t.label,{name:'canary-label-qualification-v1',color:'84b6eb',description:'Disposable label creation qualification fixture.'}))fail('exact private project-canary issue #3 and off-Project control #2 required');
 return structuredClone(t);
}
function auditBytes(path){
 if(!isAbsolute(path)||realpathSync(path)!==path)fail('private real audit path required');
 const d=lstatSync(dirname(path));if(!d.isDirectory()||d.isSymbolicLink()||d.uid!==process.getuid()||(d.mode&0o077)!==0)fail('owner-only audit directory required');
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{const s=fstatSync(fd);if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)!==0||s.nlink!==1||s.size<2||s.size>65536)fail('owner-only audit file required');const b=readFileSync(fd);if(b.length!==s.size)fail('audit changed during read');return b;}finally{closeSync(fd);}
}
function auditFile(path,checksum,t,now){
 const b=auditBytes(path);if(!digest(checksum)||sha(b)!==checksum)fail('audit digest mismatch');
 const a=JSON.parse(b.toString('utf8')),time=now(),made=Date.parse(a.auditedAt),expiry=Date.parse(a.expiresAt);
 if(a.schema!=='isolated-label-assignment-owner-audit-v1'||a.reviewerLogin!==t.githubLogin||!eq(a.target,t)||!Number.isFinite(made)||!Number.isFinite(expiry)||made>time||expiry<=time||time-made>1200000||expiry-made>1200000)fail('fresh exact owner label audit required');return a;
}
function evidence(e,url,time){const observed=Date.parse(e?.observedAt);if(e?.sourceUrl!==url||!digest(e.evidenceSha256)||!Number.isFinite(observed)||observed>time||time-observed>1200000)fail('fresh independent evidence missing');}
function verifyExternal(a,t,time){
 const e=a.external,repo=repoURL(t),org=orgURL(t);
 for(const [k,url] of Object.entries({repoActions:repo+'/actions',repoHooks:repo+'/settings/hooks',orgHooks:org+'/hooks',installations:org+'/installations',pollingClientReview:org+'/installations',otherAutomationReview:org+'/installations'})){
  if(!eq(e?.[k]?.observed,[]))fail('label canary requires empty external receivers');evidence(e[k],url,time);
 }
 if(e.otherAutomationReview.method!=='independently-reviewed-known-automation-registry'||e.otherAutomationReview.issueLabelEventsReviewed!==true)fail('label-specific polling/registry audit required');
 const m=e.labelAssignmentEventModel;evidence(m,ASSIGN_EVENT_SOURCES[1],time);
 if(!eq(m.expectedEvents,['issues.labeled'])||!eq(m.sources,ASSIGN_EVENT_SOURCES)||m.noRepositoryLabelCreationExpected!==true||m.universalNonEmissionClaim!==false||m.autoAddReviewed!==true)fail('issue label assignment event evidence required');
}
function normalized(l){
 if(!node(l?.id,'LA')||!non(l.name)||typeof l.color!=='string'||!(/^[a-fA-F0-9]{6}$/.test(l.color))||!(l.description===null||typeof l.description==='string')||typeof l.isDefault!=='boolean')fail('label shape incomplete');
 return{id:l.id,name:l.name,color:l.color.toLowerCase(),description:l.description??'',isDefault:l.isDefault};
}
const labelFieldsOnly=l=>{const {id:_id,...v}=l;return v;};
const requested=t=>({...t.label,isDefault:false});
const expectedLabels=t=>[{id:t.labelId,name:t.label.name}];
function validAssignment(c,t){return c?.pageInfo?.hasNextPage===false&&c.totalCount===1&&Array.isArray(c.nodes)&&c.nodes.length===1&&c.nodes[0]?.id===t.labelId;}

export async function prepareAuditedLabelAssignment({target,backend,callRead,auditPath,auditSha256,journal,now=Date.now}={}){
 const t=exactTarget(target);if(![backend?.gql,backend?.gh,callRead,journal?.state,journal?.claim,journal?.finish,now].every(f=>typeof f==='function'))fail('trusted host and durable journal required');
 const audit=()=>auditFile(auditPath,auditSha256,t,now),first=audit();
 const createKey=hash(['gh_label_ensure',t.repositoryId,t.label.name.toLowerCase()]);
 if(await journal.state(createKey)!=='verified')fail('prior label creation journal not verified');
 let lastPlacementLabels=null;
 const native={
  async gql(doc,...flags){audit();
   if(doc===REPOSITORY_READ_QUERY&&eq(flags,['-f','owner='+t.owner,'-f','repo='+t.repo]))return backend.gql(doc,...flags);
   if(doc===WORKFLOW_UI_ID_QUERY&&eq(flags,['-f','id='+t.projectId]))return backend.gql(doc,...flags);
   if(doc===LABEL_READ&&eq(flags,['-f','owner='+t.owner,'-f','repo='+t.repo]))return backend.gql(doc,...flags);
   fail('native read outside fixed scope');
  },
  async gh(name,path,...extra){audit();const full=t.owner+'/'+t.repo;if(name!=='api'||extra.length||!['repos/'+full,'repos/'+full+'/labels?per_page=100&page=1',...t.controls.map(c=>'repos/'+full+'/issues/'+c.number+'/labels?per_page=100&page=1'),'repos/'+full+'/actions/workflows?per_page=100&page=1','repos/'+full+'/hooks?per_page=100&page=1','orgs/'+t.owner+'/hooks?per_page=100&page=1','orgs/'+t.owner+'/installations?per_page=100&page=1','orgs/'+t.owner,'orgs/'+t.owner+'/members?role=all&per_page=100&page=1','orgs/'+t.owner+'/members?role=admin&per_page=100&page=1'].includes(path))fail('REST outside fixed scope');return backend.gh(name,path);}
 };
 const get=async p=>{const r=await native.gh('api',p);if(r?.status!==0||typeof r.stdout!=='string')fail('REST read unavailable');return JSON.parse(r.stdout);};
 async function soleOwner(){
  const org=await get('orgs/'+t.owner),members=await get('orgs/'+t.owner+'/members?role=all&per_page=100&page=1'),admins=await get('orgs/'+t.owner+'/members?role=admin&per_page=100&page=1');
  if(org?.id!==t.organizationId||org.login!==t.owner||!Array.isArray(members)||!Array.isArray(admins)||members.length!==1||admins.length!==1||members[0]?.login!==t.githubLogin||admins[0]?.login!==t.githubLogin)fail('sole owner changed');
 }
 async function placements(){
  const observed={};
  for(const c of t.controls){
   audit();const raw=await backend.gql(SOURCE_MEMBERSHIP_QUERY,'-f','id='+c.id),n=raw?.data?.node;
   if(raw?.errors?.length||raw?.data?.viewer?.login!==t.githubLogin||n?.__typename!=='Issue'||n.id!==c.id||n.number!==c.number||n.title!==c.title||typeof n.body!=='string'||sha(n.body)!==c.bodySha256||n.url!==repoURL(t)+'/issues/'+c.number||n.state!=='OPEN'||n.repository?.id!==t.repositoryId||n.repository.nameWithOwner!==t.owner+'/'+t.repo||n.repository.visibility!=='PRIVATE'||n.repository.isArchived!==false||n.repository.hasIssuesEnabled!==true||n.parent!==null||n.subIssuesSummary?.total!==0||n.milestone!==null)fail('issue control identity changed');
   for(const k of ['subIssues','assignees','blockedBy','blocking','closedByPullRequestsReferences','timelineItems'])if(!empty(n[k]))fail('issue control relationships changed');
   if(!(empty(n.labels)||c.id===t.issueId&&validAssignment(n.labels,t)))fail('unexpected issue label or assignment scope');
   observed[c.id]=n.labels.nodes.map(x=>x.id);
   const rest=await get('repos/'+t.owner+'/'+t.repo+'/issues/'+c.number+'/labels?per_page=100&page=1');
   if(!Array.isArray(rest)||rest.length>=100||!eq(rest.map(l=>l.node_id),observed[c.id])||rest.some(l=>l.node_id!==t.labelId||l.name!==t.label.name||l.color?.toLowerCase()!==t.label.color||l.description!==t.label.description||l.default!==false))fail('REST and GraphQL issue labels disagree');
   const p=n.projectItems;if(c.projectItemId===null){if(!empty(p))fail('off-Project control placement changed');}else if(p?.totalCount!==1||p.pageInfo?.hasNextPage!==false||p.nodes?.length!==1||p.nodes[0]?.id!==c.projectItemId||p.nodes[0]?.isArchived!==false||p.nodes[0]?.project?.id!==t.projectId)fail('Project control placement changed');
  }
  return observed;
 }
 async function labels(){
  const meta=await get('repos/'+t.owner+'/'+t.repo),q=await native.gql(LABEL_READ,'-f','owner='+t.owner,'-f','repo='+t.repo),g=q?.data?.repository;
  if(meta.node_id!==t.repositoryId||meta.full_name!==t.owner+'/'+t.repo||meta.private!==true||meta.archived!==false||meta.has_discussions!==false||meta.has_issues!==true||q?.errors?.length||q?.data?.viewer?.login!==t.githubLogin||g?.id!==t.repositoryId||g.nameWithOwner!==meta.full_name||g.visibility!=='PRIVATE'||g.isArchived!==false||g.hasIssuesEnabled!==true||!['ADMIN','MAINTAIN','WRITE'].includes(g.viewerPermission)||!Array.isArray(g.labels?.nodes)||g.labels.nodes.length>=100||g.labels.totalCount!==g.labels.nodes.length||g.labels.pageInfo?.hasNextPage!==false)fail('private exact label catalogue incomplete');
  const rest=await get('repos/'+t.owner+'/'+t.repo+'/labels?per_page=100&page=1'),rows=sorted(g.labels.nodes.map(normalized));
  if(!Array.isArray(rest)||rest.length>=100||new Set(rows.map(x=>x.id)).size!==rows.length||new Set(rows.map(x=>x.name.toLowerCase())).size!==rows.length||!eq(rows,sorted(rest.map(l=>normalized({id:l.node_id,name:l.name,color:l.color,description:l.description,isDefault:l.default})))))fail('REST and GraphQL labels disagree');
  return rows;
 }
 const collect=createMembershipConversionReader({target:t,callRead,query:createMembershipReadQuery(native),verifyIsolation:async ({project,repository,workflows,scopeFingerprint})=>{
  const a=audit();await soleOwner();exactWorkflows(a,await verifyWorkflowUiIds(native,workflows,t),t,now());
  if(a.workflows.some(w=>w.enabled&&w.rule.kind==='auto-add-filtered-repo'))fail('label-sensitive auto-add workflow enabled');
  if((await externalInventory(native,t)).length!==0)fail('installed applications block label canary');
  verifyExternal(a,t,now());lastPlacementLabels=await placements();
  return {verified:true,scopeFingerprint,projectId:project.id,repositoryId:repository.id,auditId:auditSha256,externalSideEffectsExcluded:true,workflowTriggersVerified:true};
 }});
 async function readState(){
  const beforeLabels=await labels(),state=await collect(),afterLabels=await labels();
  if(!lastPlacementLabels||!eq(beforeLabels,afterLabels)||state.repositoryRecords.length!==3||state.items.length!==2||!eq(sorted(state.repositoryRecords).map(x=>x.id),sorted(t.controls).map(x=>x.id)))fail('three issues/two project items or labels changed during read');
  for(const c of t.controls){const r=state.repositoryRecords.find(x=>x.id===c.id),i=state.items.find(x=>x.content.id===c.id);if(r?.kind!=='ISSUE'||r.number!==c.number||r.title!==c.title||sha(r.body)!==c.bodySha256||r.state!=='OPEN'||!eq(r.labels.map(x=>x.id),lastPlacementLabels[c.id])||!(eq(r.labels,[])||c.id===t.issueId&&eq(r.labels,expectedLabels(t)))||!eq(r.assignees,[])||r.milestone!==null||(i?.id??null)!==c.projectItemId)fail('exact issue/control scope changed');}
  const def=state.fields.find(x=>x.id===t.statusFieldId&&x.name==='Status'&&x.dataType==='SINGLE_SELECT'&&x.isIssueField===false);
  if(!def?.options?.some(x=>x.id===t.todoOptionId&&x.name==='Todo')||state.items.some(i=>i.projectFieldValues[t.statusFieldId]?.optionId!==t.todoOptionId||i.projectFieldValues[t.statusFieldId]?.name!=='Todo'))fail('expected Todo controls differ');
  const exact=afterLabels.filter(l=>l.id===t.labelId&&eq(labelFieldsOnly(l),requested(t)));
  if(exact.length!==1)fail('verified exact label catalogue identity differs');
  return {state,labels:afterLabels};
 }
 const base=await readState();
 const targetRecord=base.state.repositoryRecords.find(x=>x.id===t.issueId),targetItem=base.state.items.find(x=>x.content.id===t.issueId);
 if(!eq(targetRecord?.labels,[])||!eq(targetItem?.content.labels,[]))fail('label already assigned or target labels not blank');
 const afterState=structuredClone(base);
 afterState.state.repositoryRecords.find(x=>x.id===t.issueId).labels=expectedLabels(t);
 afterState.state.items.find(x=>x.content.id===t.issueId).content.labels=expectedLabels(t);
 const operation='gh_issue_edit',args=Object.freeze({owner:t.owner,repo:t.repo,number:t.issueNumber,labels:Object.freeze([t.label.name])}),intentKey=hash([operation,t.repositoryId,t.issueId,t.labelId,'add-only']),fingerprint=hash([t,base,createKey]);
 if(await journal.state(intentKey)!==null)fail('label assignment intent already claimed');
 const plan=Object.freeze({operation,intentKey,assertPreparationWindow(){const a=audit();if(Date.parse(a.expiresAt)-now()<300000)fail('fresh audit requires five minutes before preparation');return true;},display:Object.freeze({operation,owner:t.owner,number:t.number,projectId:t.projectId,repositoryId:t.repositoryId,repository:t.owner+'/'+t.repo,issueId:t.issueId,issueNumber:t.issueNumber,issueTitle:targetRecord.title,issueUrl:targetRecord.url,oldLabels:[],newLabels:expectedLabels(t),controls:t.controls.map(c=>({number:c.number,projectItemId:c.projectItemId})),label:{id:t.labelId,...t.label}}),validate(n,a){if(n!==operation||!eq(args,a))fail('exact additive label action changed');return args;},async read(){const r=await readState();return{before:eq(r,base),after:eq(r,afterState),fingerprint};}});
 let nativeStarted=false;
 const writeOnce=async(n,a,approvalDeadline)=>{
  plan.validate(n,a);if(await journal.state(intentKey)!=='claimed'||await journal.state(createKey)!=='verified')fail('durable exact assignment and prior creation claims required');
  if(!(await plan.read()).before)fail('label assignment baseline changed after claim');
  audit();assertApprovalDeadline(approvalDeadline);
  if(nativeStarted)fail('native label assignment already consumed');nativeStarted=true;
  const r=await backend.gql(ASSIGN_MUTATION,'-f','issue='+t.issueId,'-f','label='+t.labelId);
  const x=r?.data?.addLabelsToLabelable?.labelable;
  if(r?.errors?.length||x?.__typename!=='Issue'||x.id!==t.issueId||x.repository?.id!==t.repositoryId||!validAssignment(x.labels,t)||!eq(x.labels.nodes,expectedLabels(t)))fail('exact issue and assigned label acknowledgement differs');
  return {ok:true,id:t.issueId};
 };
 branded.set(plan,Object.freeze({writeOnce,journal}));
 return Object.freeze({assignmentPlan:plan,writeOnce,preflight:{verifiedReadOnly:true,projectId:t.projectId,repositoryId:t.repositoryId,issueId:t.issueId,labelId:t.labelId,expiresAt:first.expiresAt,auditSha256}});
}
