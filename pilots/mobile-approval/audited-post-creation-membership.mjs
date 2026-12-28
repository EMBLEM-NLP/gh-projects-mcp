// Source-only, unregistered membership of one newly verified disposable issue.
// Trusted owner-local adapter supplies complete query-faithful observations,
// current-grant/source/route verification and immutable historical receipt proof.
// No connector registration, token access, listener or automatic retry here.
import {createHash} from 'node:crypto';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {isMembershipDispatchAuthority,membershipDispatchBindingDigest} from './membership-dispatch-authority.mjs';
import {MEMBERSHIP_MUTATION} from './membership-conversion-writer.mjs';
import {decodeMembershipAcknowledgement,confirmMembershipOrConversion} from './membership-conversion-plan.mjs';
const deny=m=>{throw Error('Post-creation membership denied: '+m);};
const stable=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b)=>stable(a)===stable(b),hash=v=>createHash('sha256').update(stable(v)).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const id=(x,p)=>typeof x==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(x);
const text=x=>typeof x==='string'&&x.length>0&&x.length<=1024;
const uniq=(a,k='id')=>Array.isArray(a)&&a.every(x=>text(x?.[k]))&&new Set(a.map(x=>x[k])).size===a.length;
const sorted=a=>[...a].sort((x,y)=>x.id.localeCompare(y.id));
const op='gh_project_item_add',ttl=180000;
const brands=new WeakMap();
const time=now=>{const x=now();if(!Number.isSafeInteger(x)||x<0)deny('trusted clock invalid');return x;};
function anchored(w,m){let lastW=time(w),lastM=time(m),aw=lastW,am=lastM,closed=false;return()=>{if(closed)deny('clock invalidated');try{const nw=time(w),nm=time(m);if(nw<lastW||nm<lastM)deny('clock rollback');const projected=aw+nm-am;if(!Number.isSafeInteger(projected))deny('clock overflow');lastW=nw;lastM=nm;if(nw>projected){aw=nw;am=nm;}return Math.max(nw,projected);}catch(e){closed=true;throw e;}};}
export const postCreationMembershipDigest=hash;
export const isPostCreationMembershipBinding=(plan,writer,journal)=>brands.get(plan)?.writer===writer&&brands.get(plan)?.journal===journal&&brands.has(plan);
export function postCreationMembershipTiming(plan,writer,journal){if(!isPostCreationMembershipBinding(plan,writer,journal))deny('exclusive binding required');return brands.get(plan).timing;}
function checkTarget(t){
 const keys=['owner','repo','number','projectId','repositoryId','issueId','issueNumber','title','body','createIntentKey','createReceiptSha256','baselineDigest','controlIds','controlItemIds','statusFieldId','titleFieldId','todoOptionId','implementedFieldId','completedFieldId'];
 if(!eq(Object.keys(t??{}).sort(),keys.sort())||!(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(t.owner??''))||!/^[A-Za-z0-9_.-]{1,100}$/.test(t.repo??'')||!Number.isSafeInteger(t.number)||t.number<1||!id(t.projectId,'PVT')||!id(t.repositoryId,'R')||!id(t.issueId,'I')||!Number.isSafeInteger(t.issueNumber)||t.issueNumber<1||![t.title,t.body,t.statusFieldId,t.titleFieldId,t.todoOptionId].every(text)||![t.createIntentKey,t.createReceiptSha256,t.baselineDigest].every(digest)||!id(t.implementedFieldId,'PVTF')||!id(t.completedFieldId,'PVTF')||new Set([t.statusFieldId,t.titleFieldId,t.implementedFieldId,t.completedFieldId]).size!==4||!Array.isArray(t.controlIds)||t.controlIds.length!==3||new Set(t.controlIds).size!==3||!t.controlIds.every(x=>id(x,'I'))||t.controlIds.includes(t.issueId)||!Array.isArray(t.controlItemIds)||t.controlItemIds.length!==2||new Set(t.controlItemIds).size!==2||!t.controlItemIds.every(x=>id(x,'PVTI')))deny('exact disposable fixture coordinates required');
 return structuredClone(t);
}
const url=t=>'https://github.com/'+t.owner+'/'+t.repo+'/issues/'+t.issueNumber;
const expectedCreate=t=>({verified:true,operation:'gh_issue_create',intentKey:t.createIntentKey,receiptSha256:t.createReceiptSha256,repositoryId:t.repositoryId,issueId:t.issueId,issueNumber:t.issueNumber,url:url(t),title:t.title,body:t.body});
const expectedFields=(s,t)=>{
 const status=s.fields.find(x=>x.id===t.statusFieldId),title=s.fields.find(x=>x.id===t.titleFieldId),todo=status?.options?.filter(x=>x.id===t.todoOptionId&&x.name==='Todo');
 if(status?.name!=='Status'||status.dataType!=='SINGLE_SELECT'||status.isIssueField!==false||!uniq(status.options)||todo?.length!==1||!text(todo[0].color)||title?.name!=='Title'||title.dataType!=='TITLE'||title.isIssueField!==false)deny('exact native Title/Todo definitions unavailable');
 return {[t.statusFieldId]:{type:'ProjectV2ItemFieldSingleSelectValue',name:'Todo',optionId:t.todoOptionId,color:todo[0].color},[t.titleFieldId]:{type:'ProjectV2ItemFieldTextValue',text:t.title}};
};
function validateState(s,t){
 if(s?.complete!==true||s.workflowScopeVerified!==true||s.project?.id!==t.projectId||s.project.owner!==t.owner||s.project.number!==t.number||s.project.visibility!=='PRIVATE'||s.project.closed!==false||s.repository?.id!==t.repositoryId||s.repository.owner!==t.owner||s.repository.name!==t.repo||s.repository.visibility!=='PRIVATE'||s.repository.archived!==false||s.repository.hasIssuesEnabled!==true||!['repositoryRecords','items','fields','views','workflows','issueFacts','labelCatalog','statusUpdates'].every(k=>uniq(s[k]))||s.repositoryRecords.length!==4||![2,3].includes(s.items.length)||s.issueFacts.length!==4||s.views.length!==2||s.workflows.length!==6||s.workflows.some(w=>w.enabled!==true)||s.items.some(i=>i.archived!==false||!i.projectFieldValues||typeof i.projectFieldValues!=='object'||Array.isArray(i.projectFieldValues)))deny('complete bounded four-issue/private-project inventory required');
 if(!eq(sorted(s.repositoryRecords).map(r=>r.id).sort(),[...t.controlIds,t.issueId].sort())||new Set(s.repositoryRecords.map(r=>r.number)).size!==4||s.repositoryRecords.some(r=>r.kind!=='ISSUE'||r.repositoryId!==t.repositoryId||r.state!=='OPEN'||r.url!=='https://github.com/'+t.owner+'/'+t.repo+'/issues/'+r.number||!Array.isArray(r.labels)||!Array.isArray(r.assignees)||r.assignees.length||r.milestone!==null))deny('repository record drift');
 const newIssue=s.repositoryRecords.find(r=>r.id===t.issueId);
 if(newIssue.number!==t.issueNumber||newIssue.title!==t.title||newIssue.body!==t.body||newIssue.url!==url(t)||!eq(newIssue.labels,[]))deny('created issue identity/body or metadata changed');
 if(!eq(s.issueFacts.map(f=>f.id).sort(),[...t.controlIds,t.issueId].sort()))deny('exact issue facts incomplete');
 for(const r of s.repositoryRecords){
  const f=s.issueFacts.find(x=>x.id===r.id),placements=s.items.filter(i=>i.content.id===r.id).map(i=>({projectId:t.projectId,itemId:i.id,archived:false}));
  if(!f||f.complete!==true||f.state!=='OPEN'||f.stateReason!==null||f.closedAt!==null||f.relationshipsEmpty!==true||!eq(f.placements,placements)||placements.length>1)deny('exact issue lifecycle or placement changed');
 }
 for(const [field,name] of [[t.implementedFieldId,'Implemented'],[t.completedFieldId,'Completed']]){
  const f=s.fields.filter(x=>x.name===name);if(f.length!==1||f[0].id!==field||f[0].dataType!=='DATE'||f[0].isIssueField!==false)deny('both DATE identities required');
  if(s.items.some(i=>Object.hasOwn(i.projectFieldValues,field)&&!eq(i.projectFieldValues[field],{type:'ProjectV2ItemFieldDateValue',date:null})))deny('DATE values must remain blank');
 }
 const expected=expectedFields(s,t),controls=s.items.filter(i=>i.content.id!==t.issueId),added=s.items.filter(i=>i.content.id===t.issueId);
 if(!eq(controls.map(i=>i.id),t.controlItemIds)||controls.some(i=>!t.controlIds.includes(i.content.id)||!eq(i.content,s.repositoryRecords.find(r=>r.id===i.content.id))||!eq(i.projectFieldValues[t.statusFieldId],expected[t.statusFieldId]))||new Set(s.items.map(i=>i.content.id)).size!==s.items.length||added.length>1)deny('original ordered Todo items changed');
 if(added.length&&(added[0].id===t.controlItemIds[0]||added[0].id===t.controlItemIds[1]||!id(added[0].id,'PVTI')||!eq(added[0].content,newIssue)||!eq(added[0].projectFieldValues,expected)))deny('new membership has unexpected fields');
 return {state:structuredClone(s),added:added[0]??null};
}
// Native readState is the trusted owner's full reader: complete repository,
// items with all field values, views, six workflows, issue facts/placements,
// label catalog, status updates, fresh source/receiver proof. It is invoked
// twice, not cached, and every field outside exactly one new item+placement is
// pinned to the independently reviewed canonical baseline.
export async function prepareAuditedPostCreationMembership({target,readState,verifyHistoricalCreate,verifyCurrentAudit,assertPinnedCurrent,nativeBackend,journal,now=Date.now,monotonicNow=()=>Math.floor(performance.now()),delay}={}){
 const t=checkTarget(target);
 if(![readState,verifyHistoricalCreate,verifyCurrentAudit,assertPinnedCurrent,nativeBackend?.gqlWithApprovalDeadline,journal?.state,journal?.claim,journal?.finish,now,monotonicNow].every(f=>typeof f==='function'))deny('trusted owner-only capabilities required');
 const clock=anchored(now,monotonicNow),start=clock(),fingerprint=hash(['post-create-membership-v1',t]),intentKey=hash([op,t.projectId,t.issueId]);
 if(t.createIntentKey===intentKey)deny('distinct historical and current intents required');
 const proof=await verifyCurrentAudit(structuredClone(t),fingerprint);
 if(proof?.verified!==true||proof.qualificationOnly!==true||proof.productionExcluded!==true||proof.operation!==op||proof.scopeFingerprint!==fingerprint||!digest(proof.auditId)||!Number.isSafeInteger(proof.expiresAt)||proof.expiresAt-start<780000||proof.expiresAt-start>1200000||proof.eventReview?.operationEvent!=='projects_v2_item'||proof.eventReview.exactItemAddedTodo!==true||proof.eventReview.noExternalReceivers!==true||proof.eventReview.noRepositoryAutoAdd!==true||proof.eventReview.noAutoArchive!==true||proof.eventReview.issueStatusSyncDisabled!==true||proof.eventReview.pollingReviewed!==true)deny('fresh event-specific membership audit required');
 if(!isMembershipDispatchAuthority(journal,{intentKey,scopeFingerprint:fingerprint,auditId:proof.auditId,expiresAt:proof.expiresAt}))deny('separate durable membership dispatch authority required');
 const approvalFingerprint=hash([fingerprint,membershipDispatchBindingDigest(journal)]);
 const expires=proof.expiresAt,live=(margin=0)=>{const n=clock();if(n>=expires-margin)deny('membership audit/window closed');if(assertPinnedCurrent(Object.freeze({auditId:proof.auditId,scopeFingerprint:fingerprint,operation:op,intentKey}))!==true)deny('current source/grant/session/route unavailable');if(clock()>=expires-margin)deny('membership audit/window closed');return n;};
 const history=async()=>{live();if(await journal.state(t.createIntentKey)!=='verified'||!eq(await verifyHistoricalCreate(structuredClone(t)),expectedCreate(t)))deny('verified created issue receipt missing or changed');live();};
 await history();if(await journal.state(intentKey)!==null)deny('membership already claimed');
 async function pair(){await history();const a=validateState(await readState(),t);live();const b=validateState(await readState(),t);live();if(!eq(a,b))deny('two complete independent native observations disagree');return b;}
 let before=clock(),a=await pair(),mid=clock(),b=await pair(),end=clock();
 if(!eq(a,b)||a.added||hash(a.state)!==t.baselineDigest)deny('current exact pre-membership baseline drift');
 const base=a.state,worst=Math.max(mid-before,end-mid),decisionBudgetMs=3*worst+30000,prepareBudgetMs=Math.ceil(1.5*worst)+15000,prepareBefore=expires-300000-prepareBudgetMs;
 if(decisionBudgetMs>ttl||clock()+120000>=prepareBefore-120000)deny('insufficient measured approval or owner setup margin');
 const args=Object.freeze({owner:t.owner,number:t.number,url:url(t)});
 function validate(name,value){if(name!==op||!eq(value,args))deny('outside exact approved membership arguments');return args;}
 async function read(){const {state,added}=await pair();if(!added){if(!eq(base,state))deny('pre-membership control drift');return {before:true,after:false,fingerprint:approvalFingerprint,itemId:null};}
  const expected=structuredClone(base),index=state.items.findIndex(i=>i.id===added.id);expected.items.splice(index,0,added);expected.issueFacts.find(f=>f.id===t.issueId).placements=[{projectId:t.projectId,itemId:added.id,archived:false}];
  if(!eq(state,expected))deny('collateral native state changed');
  return{before:false,after:true,fingerprint:approvalFingerprint,itemId:added.id};}
 const display=Object.freeze({operation:op,owner:t.owner,number:t.number,repository:t.owner+'/'+t.repo,projectId:t.projectId,repositoryId:t.repositoryId,contentId:t.issueId,url:url(t),title:t.title,body:t.body,expectedProjectFieldValues:structuredClone(expectedFields(base,t)),expected:'One new Project membership only; Todo; both DATE fields blank; originals unchanged'});
 const plan=Object.freeze({operation:op,intentKey,display,validate,read,decodeAcknowledgement:decodeMembershipAcknowledgement,confirmAcknowledgement:opts=>confirmMembershipOrConversion({...opts,operation:op,...(delay?{delay}:{})})});
 let attempted=false;
 const writer=async(name,value,deadline)=>{
  validate(name,value);assertApprovalDeadline(deadline);if(attempted||await journal.state(intentKey)!=='claimed')deny('exact durable claim required');
  if(!(await read()).before)deny('approved pre-membership baseline changed');
  // All awaits finish before the final synchronous guarded dispatch.
  if(await journal.state(intentKey)!=='claimed')deny('exact claim unavailable');
  if(attempted)deny('membership attempt already consumed');
  live();assertApprovalDeadline(deadline);journal.consumeDispatch(intentKey,deadline);attempted=true;live();assertApprovalDeadline(deadline);
  // Only true deadline-aware backend method is accepted. The owner adapter
  // must enforce the original deadline inside its actual bounded native child.
  const r=await nativeBackend.gqlWithApprovalDeadline(MEMBERSHIP_MUTATION,['-f','project='+t.projectId,'-f','content='+t.issueId],deadline);
  if(r?.errors?.length||!id(r?.data?.addProjectV2ItemById?.item?.id,'PVTI'))return{ok:false};
  return {content:[{type:'text',text:JSON.stringify(r.data.addProjectV2ItemById.item)}]};
 };
 const timing=Object.freeze({sourceNow:now,now:clock,approvalTtlMs:ttl,auditExpiresAt:expires,prepareBefore,setupBy:prepareBefore-120000,prepareBudgetMs,decisionBudgetMs,assertPrepare(){live();if(clock()>=prepareBefore)deny('prepare window closed');}});
 brands.set(plan,{writer,journal,timing});
 return Object.freeze({plan,writer,timing,preflight:Object.freeze({verifiedReadOnly:true,operation:op,noProposal:true,noNativeMutation:true,decisionBudgetMs,prepareBudgetMs,prepareBefore,setupBy:timing.setupBy,auditExpiresAt:expires})});
}
