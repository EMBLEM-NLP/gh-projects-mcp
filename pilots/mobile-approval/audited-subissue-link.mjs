// Exact isolated sub-issue link candidate. No HTTP registration or credentials.
import {createHash} from 'node:crypto';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {linkSubissue} from '../../lib/subissue-link.mjs';
import {createMembershipConversionReader,createMembershipReadQuery,REPOSITORY_READ_QUERY} from './membership-conversion-reader.mjs';
import {SOURCE_MEMBERSHIP_QUERY,verifyWorkflowUiIds,exactWorkflows,externalInventory} from './audited-membership-host.mjs';
const deny=m=>{throw Error('Audited subissue link denied: '+m);};
const canon=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b)=>canon(a)===canon(b),hash=v=>createHash('sha256').update(canon(v)).digest('hex');
const bodyHash=v=>createHash('sha256').update(v).digest('hex');
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const str=x=>typeof x==='string'&&x.length>0&&x.length<1024;
const node=(x,p)=>typeof x==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(x);
const complete=(c,max=100)=>c?.pageInfo?.hasNextPage===false&&(c.pageInfo.endCursor===null||str(c.pageInfo.endCursor))&&Array.isArray(c.nodes)&&c.totalCount===c.nodes.length&&c.nodes.length<max&&new Set(c.nodes.map(x=>x.id)).size===c.nodes.length;
const connectionIds=c=>c.nodes.map(x=>x.id);
const ref=i=>({id:i.id,number:i.number,title:i.title,url:i.url,state:'OPEN'});
const branded=new WeakMap(),fixtureScopes=new WeakMap();
const deepFreeze=v=>{if(v&&typeof v==='object'){for(const x of Object.values(v))deepFreeze(x);Object.freeze(v);}return v;};
const checkedNow=now=>{const n=now();if(!Number.isSafeInteger(n)||n<0)deny('trusted clock required');return n;};
export const isAuditedSubissueLinkPlan=p=>!!p&&branded.has(p);
export const isAuditedSubissueLinkBinding=(p,writeOnce,journal)=>isAuditedSubissueLinkPlan(p)&&branded.get(p).writeOnce===writeOnce&&branded.get(p).journal===journal;
export const SUBISSUE_PREVIEW_QUERY=`query($p:ID!,$c:ID!){
  p:node(id:$p){__typename ... on Issue{id number repository{id nameWithOwner}}}
  c:node(id:$c){__typename ... on Issue{id number repository{id} parent{id number repository{nameWithOwner}}}}
}`;
export const SUBISSUE_LINK_MUTATION=`mutation($p:ID!,$c:ID!){
  addSubIssue(input:{issueId:$p,subIssueId:$c,replaceParent:false}){
    issue{id number}
    subIssue{id number parent{id}}
  }
}`;
export const SUBISSUE_EVENT_SOURCES=Object.freeze(['https://docs.github.com/en/graphql/reference/issues#addsubissue','https://docs.github.com/en/rest/issues/sub-issues','https://docs.github.com/en/webhooks/webhook-events-and-payloads#sub_issues','https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-built-in-automations']);
function fixed(t){
 if(!eq(Object.keys(t??{}).sort(),['owner','number','projectId','repoOwner','repo','repositoryId','githubLogin','statusFieldId','todoOptionId','parentId','childId','controls'].sort())||!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(t?.owner??'')||t.owner!==t.repoOwner||!/^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/.test(t.repo??'')||!node(t.repositoryId,'R')||!node(t.projectId,'PVT')||!Number.isSafeInteger(t.number)||t.number<1||!str(t.githubLogin)||!str(t.statusFieldId)||!str(t.todoOptionId)||!node(t.parentId,'I')||!node(t.childId,'I')||t.parentId===t.childId||
 !Array.isArray(t.controls)||t.controls.length!==3||t.controls.some(c=>!eq(Object.keys(c??{}).sort(),['id','number','title','bodySha256','projectItemId','labels'].sort())||!node(c.id,'I')||!Number.isSafeInteger(c.number)||c.number<1||!str(c.title)||!sha(c.bodySha256)||!Array.isArray(c.labels)||c.labels.some(l=>!eq(Object.keys(l??{}).sort(),['id','name'])||!node(l.id,'LA')||!str(l.name))||new Set(c.labels.map(l=>l.id)).size!==c.labels.length||!(c.projectItemId===null||node(c.projectItemId,'PVTI')))||new Set(t.controls.map(c=>c.id)).size!==3||new Set(t.controls.map(c=>c.number)).size!==3)deny('fixed isolated three issue identities required');
 const p=t.controls.find(c=>c.id===t.parentId),c=t.controls.find(c=>c.id===t.childId),other=t.controls.find(x=>x!==p&&x!==c);
 if(!p?.projectItemId||!c?.projectItemId||p.projectItemId===c.projectItemId||other?.projectItemId!==null)deny('fixed parent and child on Project, distinct off-Project control required');
 return structuredClone(t);
}
// Host-only qualification authority: never deserialize or accept from a tool argument.
export async function mintSubissueFixtureScope({fixedScope,verifyFixtureScope,now=Date.now}={}){
 const target=deepFreeze(fixed(fixedScope));
 if(typeof verifyFixtureScope!=='function'||typeof now!=='function')deny('trusted fixture audit callback required');
 const scopeFingerprint=hash(['isolated-subissue-fixture-v1',target]);
 const proof=await verifyFixtureScope(target,scopeFingerprint),t=checkedNow(now);
 if(proof?.verified!==true||proof?.qualificationOnly!==true||proof.scopeFingerprint!==scopeFingerprint||!eq(proof.fixedScope,target)||!Number.isSafeInteger(proof.auditExpiresAt)||proof.auditExpiresAt-t<300000||proof.auditExpiresAt-t>1200000)deny('fresh independent fixed fixture audit required');
 const opaque=Object.freeze({kind:'isolated-subissue-fixture-v1'});fixtureScopes.set(opaque,{target,auditExpiresAt:proof.auditExpiresAt,now});return opaque;
}
function parse(r){if(r?.isError||r?.content?.length!==1||r.content[0]?.type!=='text'||typeof r.content[0].text!=='string')deny('incomplete issue inspection');return JSON.parse(r.content[0].text);}
function readScopeProof(proof,target,scopeFingerprint,now){
 if(proof?.verified!==true||proof.owner!==target.owner||proof.repositoryId!==target.repositoryId||proof.projectId!==target.projectId||proof.parentId!==target.parentId||proof.childId!==target.childId||proof.scopeFingerprint!==scopeFingerprint||proof.operation!=='gh_subissue_link'||!sha(proof.auditId)||!Number.isSafeInteger(proof.expiresAt)||proof.expiresAt<=now()||proof.expiresAt-now()>1200000||proof.workflowTriggersVerified!==true||proof.externalSideEffectsExcluded!==true||proof.noEnabledAutoAddSubissues!==true||proof.noEnabledAutoAddRepository!==true||proof.knownEvent!=='sub_issues.parent_issue_added'||proof.issueEventsAndPollingReviewed!==true||proof.universalNonEmissionClaim!==false)deny('fresh independent sub-issue event/workflow audit required');
 return proof;
}
const relationSummary=(rows,parent,child)=>{
 const p=rows.find(r=>r.id===parent),c=rows.find(r=>r.id===child);
 return {p,c};
};
export async function prepareAuditedSubissueLink({trustedScope,target,backend,callRead,verifyIsolation,journal}={}){
 const trusted=fixtureScopes.get(trustedScope),t=fixed(target);
 if(!trusted||!eq(trusted.target,t))deny('opaque exact fixture scope required');
 const {now,auditExpiresAt}=trusted;
 const assertFresh=(margin=0)=>{if(auditExpiresAt-checkedNow(now)<=margin)deny('fixed fixture audit expired or insufficient review window');};
 assertFresh(299999);
 if(![backend?.gql,backend?.gh,callRead,verifyIsolation,journal?.state,journal?.claim,journal?.finish,now].every(f=>typeof f==='function'))deny('trusted host native read/write boundaries and journal required');
 const get=async path=>{const r=await backend.gh('api',path);if(r?.status!==0||typeof r.stdout!=='string')deny('native REST read unavailable');return JSON.parse(r.stdout);};
 let lastProof=null;
 const read=createMembershipConversionReader({target:t,callRead,query:createMembershipReadQuery({gql(doc,...flags){
  if(doc!==REPOSITORY_READ_QUERY||!eq(flags,['-f','owner='+t.owner,'-f','repo='+t.repo]))deny('unregistered native repository query');
  return backend.gql(doc,...flags);
 }}),verifyIsolation:async({project,repository,workflows,scopeFingerprint})=>{
  // No auto-add subissues or repository filter, even if both canary issues are already on the Project.
  if(workflows.some(w=>w.enabled&&/auto-add (?:sub-issues to project|to project)/i.test(w.name)))deny('enabled auto-add can trigger sub-issue side effects');
  const native=await verifyWorkflowUiIds(backend,workflows,t);
  assertFresh();
  const proof=readScopeProof(await verifyIsolation({target:structuredClone(t),project,repository,workflows:native,scopeFingerprint}),t,scopeFingerprint,now);
  if(proof.expiresAt>auditExpiresAt)deny('event audit exceeds fixed fixture authority');
  exactWorkflows({workflows:proof.workflowAudit},native,t,now());
  if((await externalInventory(backend,t)).length!==0)deny('external receiver audit changed');
  lastProof={...proof,scopeFingerprint};return {verified:true,scopeFingerprint,projectId:project.id,repositoryId:repository.id,auditId:proof.auditId,externalSideEffectsExcluded:true,workflowTriggersVerified:true};
 }});
 async function nativeRelationship(control){
  const raw=await backend.gql(SOURCE_MEMBERSHIP_QUERY,'-f','id='+control.id),n=raw?.data?.node;
  if(raw?.errors?.length||raw?.data?.viewer?.login!==t.githubLogin||n?.__typename!=='Issue'||n.id!==control.id||n.number!==control.number||n.title!==control.title||typeof n.body!=='string'||bodyHash(n.body)!==control.bodySha256||n.state!=='OPEN'||n.repository?.id!==t.repositoryId||n.repository.nameWithOwner!==t.owner+'/'+t.repo||n.repository.visibility!=='PRIVATE'||n.repository.isArchived!==false||n.repository.hasIssuesEnabled!==true)deny('native issue scope drift');
  const q=n.projectItems,placement=q?.pageInfo?.hasNextPage===false&&Array.isArray(q.nodes)&&q.totalCount===q.nodes.length;
  if(!placement||(control.projectItemId===null?q.nodes.length!==0:q.nodes.length!==1||q.nodes[0].id!==control.projectItemId||q.nodes[0].project?.id!==t.projectId||q.nodes[0].isArchived!==false))deny('native control placement drift');
  if(!Object.hasOwn(n,'parent')||n.parent!==null&&!node(n.parent.id,'I')||!Array.isArray(n.subIssues?.nodes)||n.subIssues?.pageInfo?.hasNextPage!==false||n.subIssues.totalCount!==n.subIssues.nodes.length||n.subIssues.nodes.length>1||n.subIssuesSummary?.total!==n.subIssues.nodes.length)deny('native relation incomplete');
  return {parentId:n.parent?.id??null,childIds:n.subIssues.nodes.map(x=>x.id)};
 }
 async function graph(){
  const rows=[];
  for(const x of t.controls){
   const i=parse(await callRead('gh_issue_inspect',{owner:t.owner,repo:t.repo,number:x.number}));
   if(i.id!==x.id||i.number!==x.number||i.title!==x.title||i.url!=='https://github.com/'+t.owner+'/'+t.repo+'/issues/'+x.number||i.state!=='open'||!Array.isArray(i.unavailable)||i.unavailable.length||!Array.isArray(i.labels)||!eq([...i.labels].sort(),x.labels.map(l=>l.name).sort())||!Object.hasOwn(i,'parent')||!complete(i.subIssues)||i.subIssues.nodes.length>1||i.subIssuesSummary?.total!==i.subIssues.nodes.length||i.subIssuesSummary?.completed!==0||i.subIssuesSummary?.percentCompleted!==0)deny('exact issue inspection and hierarchy required');
   for(const k of ['blockedBy','blocking'])if(i.dependencyStatus?.[k]?.availability!=='complete'||!complete(i[k])||i[k].nodes.length!==0)deny('native dependency edges incomplete or nonempty');
   const direct=await nativeRelationship(x),rest=await get('repos/'+t.owner+'/'+t.repo+'/issues/'+x.number+'/sub_issues?per_page=100&page=1');
   if(!Array.isArray(rest)||rest.length>=100||!eq(rest.map(r=>r.node_id),connectionIds(i.subIssues))||!eq(direct,{parentId:i.parent?.id??null,childIds:connectionIds(i.subIssues)}))deny('REST and GraphQL sub-issue relationships disagree');
   if(i.parent!==null&&(!node(i.parent.id,'I')||!t.controls.some(c=>c.id===i.parent.id)))deny('external parent detected');
   rows.push({...i,subIssues:{...i.subIssues,pageInfo:{hasNextPage:false,endCursor:null}}});
  }
  return rows;
 }
 async function readState(){
  assertFresh();
  const g1=await graph(),s=await read(),g2=await graph();
  if(!eq(g1,g2)||s.repositoryRecords.length!==3||s.items.length!==2)deny('inconsistent bounded issue/Project inventory');
  const status=s.fields.find(x=>x.id===t.statusFieldId&&x.name==='Status'&&x.dataType==='SINGLE_SELECT'&&x.isIssueField===false);
  if(!status?.options?.some(x=>x.id===t.todoOptionId&&x.name==='Todo'))deny('exact Todo field definition missing');
  for(const c of t.controls){
   const r=s.repositoryRecords.find(x=>x.id===c.id),i=s.items.find(x=>x.content.id===c.id);
   if(r?.kind!=='ISSUE'||r.number!==c.number||r.title!==c.title||r.state!=='OPEN'||bodyHash(r.body)!==c.bodySha256||!eq(r.labels,c.labels)||((i?.id??null)!==c.projectItemId)||i&&(i.projectFieldValues[t.statusFieldId]?.optionId!==t.todoOptionId||i.projectFieldValues[t.statusFieldId]?.name!=='Todo'))deny('exact fixture and controls changed');
  }
  return {state:s,relationships:g2};
 }
 const base=await readState(),proof=lastProof;
 if(base.relationships.some(r=>r.parent!==null||r.subIssues.nodes.length!==0))deny('fresh unparented leaf issues required; no reparent or cycle risk');
 const expected=structuredClone(base),{p,c}=relationSummary(expected.relationships,t.parentId,t.childId);
 p.subIssues.nodes=[ref(c)];p.subIssues.totalCount=1;p.subIssuesSummary.total=1;c.parent=ref(p);
 const op='gh_subissue_link',args=Object.freeze({parentNodeId:t.parentId,childNodeId:t.childId,apply:true}),intentKey=hash([op,t.repositoryId,t.parentId,t.childId,'no-reparent']),fingerprint=hash([t,base,proof.auditId]);
 if(await journal.state(intentKey)!==null)deny('already claimed');
 const plan=Object.freeze({operation:op,intentKey,assertPreparationWindow:()=>{assertFresh(299999);if(lastProof.expiresAt-checkedNow(now)<300000)deny('insufficient event audit review window');},display:Object.freeze({operation:op,owner:t.owner,number:t.number,repository:t.owner+'/'+t.repo,projectId:t.projectId,repositoryId:t.repositoryId,parent:ref(p),child:ref(c),replaceParent:false}),validate(n,a){if(n!==op||!eq(a,args))deny('only the exact apply=true pair is eligible');return args;},async read(){const r=await readState();if(lastProof.auditId!==proof.auditId||lastProof.scopeFingerprint!==proof.scopeFingerprint)deny('isolation audit changed');return {before:eq(r,base),after:eq(r,expected),fingerprint};}});
 let started=false;
 const writeOnce=async(n,a,deadline)=>{
  plan.validate(n,a);if(await journal.state(intentKey)!=='claimed')deny('durable claim required');if(!(await plan.read()).before)deny('baseline changed after claim');
  const flags=['-f','p='+t.parentId,'-f','c='+t.childId];
  const native=linkSubissue((doc,...actual)=>{
   if(!eq(flags,actual)||![SUBISSUE_PREVIEW_QUERY,SUBISSUE_LINK_MUTATION].includes(doc))deny('unexpected native document or variables');
   if(doc===SUBISSUE_LINK_MUTATION){if(started)deny('native invocation consumed');assertFresh();if(lastProof.expiresAt<=now())deny('isolation audit expired');assertApprovalDeadline(deadline);started=true;}
   return backend.gql(doc,...actual);
  },args,{writeRepos:t.owner+'/'+t.repo});
  if(!started||native.status!=='linked'||native.parentNumber!==p.number||native.childNumber!==c.number||native.repository!==t.owner+'/'+t.repo||native.receipt?.relationshipVerified!==true||native.receipt.mutationAcknowledged!==true||native.addSubIssue?.issue?.id!==p.id||native.addSubIssue?.subIssue?.id!==c.id)deny('native acknowledgement absent or differs');
  return {ok:true,parentId:p.id,childId:c.id};
 };
 branded.set(plan,Object.freeze({writeOnce,journal}));
 return Object.freeze({subissuePlan:plan,writeOnce,preflight:{verifiedReadOnly:true,projectId:t.projectId,repositoryId:t.repositoryId,expiresAt:proof.expiresAt,auditId:proof.auditId}});
}
