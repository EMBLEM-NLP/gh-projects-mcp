// Source-only, unregistered exact issue-create and completed-close qualification.
// Host supplies a complete bounded native reader and independently audited scope.
// No generic MCP route, production enablement, automatic membership or closure.
import {createHash} from 'node:crypto';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
const reject=m=>{throw Error('Disposable issue lifecycle denied: '+m)};
const stable=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b)=>stable(a)===stable(b),hash=x=>createHash('sha256').update(stable(x)).digest('hex');
const str=x=>typeof x==='string'&&x.length>0&&x.length<=1024;
// Disposable text only: no mentions, issue references, URLs or markup that
// might notify users or create relationships outside fixture scope.
const fixtureText=x=>str(x)&&/^[A-Za-z0-9 ,.:;!?()_-]+$/.test(x)&&!/(?:https?|www)\b/i.test(x);
const id=(x,p)=>typeof x==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(x);
const stamp=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(x)&&Number.isFinite(Date.parse(x));
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uniq=x=>Array.isArray(x)&&x.every(v=>str(v?.id))&&new Set(x.map(v=>v.id)).size===x.length;
const byId=x=>[...x].sort((a,b)=>a.id.localeCompare(b.id));
const scopes=new WeakMap(),plans=new WeakMap(),nativeTransports=new WeakMap();
const clock=now=>{const n=now();if(!Number.isSafeInteger(n)||n<0)reject('invalid trusted clock');return n;};
// The issue-create scope, preparation, review, signature, claim and native
// transport share one permanently latched clock. A wall-clock rollback cannot
// restore an old approval even if the wall clock later catches up.
function anchoredIssueClock(sourceNow,monotonicNow,start){
 let wall=start,mono=clock(monotonicNow),anchorWall=start,anchorMono=mono,failed=false;
 return ()=>{
  if(failed)reject('issue-create trusted clock invalidated');
  try{
   const nextWall=clock(sourceNow),nextMono=clock(monotonicNow);
   if(nextWall<wall||nextMono<mono)reject('issue-create clock rollback');
   const elapsed=nextMono-anchorMono,projected=anchorWall+elapsed;
   if(!Number.isSafeInteger(projected))reject('issue-create clock overflow');
   wall=nextWall;mono=nextMono;
   // A stalled or slowly advancing wall clock cannot extend the elapsed budget.
   if(nextWall>projected){anchorWall=nextWall;anchorMono=nextMono;return nextWall;}
   return projected;
  }catch(error){failed=true;throw error;}
 };
}
export const CREATE_ISSUE_MUTATION='mutation ExactCreateDisposableIssue($repository:ID!,$title:String!,$body:String!){createIssue(input:{repositoryId:$repository,title:$title,body:$body}){issue{id number title body url state stateReason closedAt repository{id}}}}';
export const CLOSE_ISSUE_MUTATION='mutation ExactCloseDisposableIssue($issue:ID!){closeIssue(input:{issueId:$issue,stateReason:COMPLETED}){issue{id number title body url state stateReason closedAt repository{id}}}}';
export const lifecycleSnapshotDigest=x=>hash(x);
export const isAuditedDisposableLifecyclePlan=p=>plans.has(p);
export const isAuditedDisposableLifecycleBinding=(p,w,j)=>plans.get(p)?.writer===w&&plans.get(p)?.journal===j&&plans.has(p);
// Only a genuine create plan can expose its own measured preparation budget.
export function auditedIssueCreationTiming(plan,writer,journal){
 const record=plans.get(plan);
 if(!isAuditedDisposableLifecycleBinding(plan,writer,journal)||plan.operation!=='gh_issue_create'||!record.timing)reject('exact measured issue-create authority required');
 return record.timing;
}
export function isAuditedIssueCreationClock(plan,now,ttlMs){
 const timing=plans.get(plan)?.timing;
 return plan?.operation==='gh_issue_create'&&!!timing&&timing.now===now&&timing.approvalTtlMs===ttlMs;
}
const ops=['gh_issue_create','gh_issue_close'];
function scopeShape(s){
 const x=structuredClone(s??{}),create=x.operation===ops[0],close=x.operation===ops[1];
 const fields=['operation','owner','repo','projectId','number','repositoryId','title','body','controlIds','controlItemIds','baselineDigest','statusFieldId','todoOptionId','doneOptionId'];
 if(close)fields.push('issueId','issueNumber','projectItemId','createIntentKey','membershipIntentKey');
 if(!create&&!close||!eq(Object.keys(x).sort(),fields.sort())||!(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(x.owner??''))||!/^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/.test(x.repo??'')||!id(x.projectId,'PVT')||!id(x.repositoryId,'R')||!Number.isSafeInteger(x.number)||x.number<1||!fixtureText(x.title)||!fixtureText(x.body)||!sha(x.baselineDigest)||!str(x.statusFieldId)||!str(x.todoOptionId)||!str(x.doneOptionId)||x.todoOptionId===x.doneOptionId||!Array.isArray(x.controlIds)||x.controlIds.length!==3||!x.controlIds.every(y=>id(y,'I'))||new Set(x.controlIds).size!==3||!Array.isArray(x.controlItemIds)||x.controlItemIds.length!==2||!x.controlItemIds.every(y=>id(y,'PVTI'))||new Set(x.controlItemIds).size!==2)reject('exact isolated fixture scope required');
 if(close&&(!id(x.issueId,'I')||x.controlIds.includes(x.issueId)||!id(x.projectItemId,'PVTI')||x.controlItemIds.includes(x.projectItemId)||!Number.isSafeInteger(x.issueNumber)||x.issueNumber<1||!sha(x.createIntentKey)||!sha(x.membershipIntentKey)||x.createIntentKey===x.membershipIntentKey))reject('close requires separate disposable issue and membership receipts');
 return x;
}
export async function mintDisposableLifecycleScope({fixedScope,verifyScope,now=Date.now,monotonicNow=()=>Math.floor(performance.now())}={}){
 const fixed=scopeShape(fixedScope);if(typeof verifyScope!=='function'||typeof now!=='function'||typeof monotonicNow!=='function')reject('trusted independent audit required');
 const fingerprint=hash(['disposable-issue-lifecycle-v1',fixed]);
 const scopeClock=fixed.operation==='gh_issue_create'?anchoredIssueClock(now,monotonicNow,clock(now)):now;
 const p=await verifyScope(structuredClone(fixed),fingerprint),t=clock(scopeClock);
 if(p?.verified!==true||p.qualificationOnly!==true||p.productionExcluded!==true||!eq(p.scope,fixed)||p.scopeFingerprint!==fingerprint||!sha(p.auditId)||!Number.isSafeInteger(p.expiresAt)||p.expiresAt-t<300000||p.expiresAt-t>1200000)reject('fresh bounded audit required');
 const cap=Object.freeze({kind:'disposable-lifecycle-scope-v1'});scopes.set(cap,{fixed,fingerprint,auditId:p.auditId,expiresAt:p.expiresAt,sourceNow:now,now:scopeClock});return cap;
}
// Fixed native transport factory. NativeBackend is an already-authenticated
// host-owned GhCliBackend/GitHubApiBackend, not selected by review arguments.
// Require the same opaque scope, durable claim and original approval deadline
// immediately before the one native mutation. Never retry an uncertain call.
export function createDisposableLifecycleNativeTransport({trustedScope,nativeBackend,journal}={}){
 const scope=scopes.get(trustedScope);if(!scope||typeof nativeBackend?.gql!=='function'||typeof journal?.state!=='function')reject('trusted native lifecycle transport required');
 const t=scope.fixed,create=t.operation===ops[0],key=hash([t.operation,t.repositoryId,...(create?[t.title,t.body]:[t.issueId,'COMPLETED'])]);
 const doc=create?CREATE_ISSUE_MUTATION:CLOSE_ISSUE_MUTATION,flags=create?['-f','repository='+t.repositoryId,'-f','title='+t.title,'-f','body='+t.body]:['-f','issue='+t.issueId];
 let consumed=false;
 const transport=Object.freeze({async gqlWithApprovalDeadline(d,a,deadline){
  if(consumed||d!==doc||!eq(a,flags)||await journal.state(key)!=='claimed')reject('native lifecycle transport outside exact claimed intent');
  if(consumed||clock(scope.now)>=scope.expiresAt)reject('native lifecycle transport consumed or expired');assertApprovalDeadline(deadline);consumed=true;
  return nativeBackend.gql(doc,...flags);
 }});
 nativeTransports.set(transport,Object.freeze({trustedScope,journal}));return transport;
}
export async function prepareDisposableLifecyclePlan({trustedScope,target,readState,verifyAudit,verifyPrerequisites,backend,journal,delay=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const scope=scopes.get(trustedScope),t=scopeShape(target),binding=nativeTransports.get(backend);if(!scope||!eq(scope.fixed,t)||binding?.trustedScope!==trustedScope||binding?.journal!==journal||![readState,verifyAudit,backend?.gqlWithApprovalDeadline,journal?.state,journal?.claim,journal?.finish,delay].every(f=>typeof f==='function'))reject('opaque exact host scope and branded deadline transport required');
 const create=t.operation===ops[0],now=scope.now,live=(margin=0)=>{if(scope.expiresAt-clock(now)<=margin)reject('audit expired or inadequate review window');};live(299999);
 const prereq=async()=>{
  if(create)return;
  if(typeof verifyPrerequisites!=='function'||await journal.state(t.createIntentKey)!=='verified'||await journal.state(t.membershipIntentKey)!=='verified')reject('independent verified creation and membership handoff required');
  const r=await verifyPrerequisites(structuredClone(t));
  if(!r||r.createVerified!==true||r.membershipVerified!==true||r.repositoryId!==t.repositoryId||r.projectId!==t.projectId||r.issueId!==t.issueId||r.issueNumber!==t.issueNumber||r.projectItemId!==t.projectItemId||r.title!==t.title||r.body!==t.body||r.createIntentKey!==t.createIntentKey||r.membershipIntentKey!==t.membershipIntentKey)reject('verified prerequisite receipts changed or unavailable');
 };await prereq();
 const args=Object.freeze(create?{owner:t.owner,repo:t.repo,title:t.title,body:t.body}:{owner:t.owner,repo:t.repo,number:t.issueNumber,reason:'completed',confirm:true});
 const validate=(n,a)=>{if(n!==t.operation||!eq(a,args))reject('outside exact approved arguments');return args;};
 const issueUrl=n=>'https://github.com/'+t.owner+'/'+t.repo+'/issues/'+n;
 // The actual host must compose the membership/conversion native reader with
 // complete native issue facts, label catalogue, status updates and audit UI.
 // No callback or evidence is accepted from caller-provided tool arguments.
 async function collect(){
  live();await prereq();const s=await readState();
  if(s?.complete!==true||s.workflowScopeVerified!==true||s.project?.id!==t.projectId||s.project.owner!==t.owner||s.project.number!==t.number||s.project.visibility!=='PRIVATE'||s.project.closed!==false||s.repository?.id!==t.repositoryId||s.repository.owner!==t.owner||s.repository.name!==t.repo||s.repository.visibility!=='PRIVATE'||s.repository.archived!==false||s.repository.hasIssuesEnabled!==true||!['repositoryRecords','items','fields','views','workflows','issueFacts','labelCatalog','statusUpdates'].every(k=>uniq(s[k]))||s.repositoryRecords.length>=30||s.items.length>=50||s.repositoryRecords.some(r=>r.kind!=='ISSUE')||s.items.some(i=>i.archived!==false||!i.projectFieldValues||!i.content?.id))reject('complete bounded private fixture inventory required');
  const records=byId(s.repositoryRecords),facts=byId(s.issueFacts);
  if(records.some((r,i)=>!id(r.id,'I')||r.repositoryId!==t.repositoryId||r.url!==issueUrl(r.number)||!Number.isSafeInteger(r.number)||!['OPEN','CLOSED'].includes(r.state)||!Array.isArray(r.labels)||!Array.isArray(r.assignees)||!Object.hasOwn(r,'milestone')||facts[i]?.id!==r.id||facts[i].complete!==true||facts[i].state!==r.state||!Array.isArray(facts[i].placements))||facts.length!==records.length)reject('issue facts incomplete or mismatched');
  for(const r of records){const f=facts.find(x=>x.id===r.id),placements=s.items.filter(x=>x.content.id===r.id).map(x=>({projectId:t.projectId,itemId:x.id,archived:false}));if(placements.length>1||!eq(f.placements,placements)||s.items.some(x=>x.content.id===r.id&&!eq(x.content,r)))reject('native issue and Project placements disagree');}
  if(!t.controlIds.every(i=>records.some(r=>r.id===i))||!t.controlItemIds.every(i=>s.items.some(r=>r.id===i&&t.controlIds.includes(r.content.id)))||s.items.filter(i=>t.controlIds.includes(i.content.id)).length!==2)reject('control preservation required');
  const d=s.fields.find(f=>f.id===t.statusFieldId&&f.name==='Status'&&f.dataType==='SINGLE_SELECT'&&f.isIssueField===false),todo=d?.options?.find(o=>o.id===t.todoOptionId&&o.name==='Todo'),done=d?.options?.find(o=>o.id===t.doneOptionId&&o.name==='Done');
  if(!str(todo?.color)||!str(done?.color))reject('exact Todo and Done option definitions required');
  const proof=await verifyAudit({target:structuredClone(t),scopeFingerprint:scope.fingerprint,state:structuredClone(s)});
  if(proof?.verified!==true||proof.auditId!==scope.auditId||proof.scopeFingerprint!==scope.fingerprint||proof.noExternalReceivers!==true||proof.noRepositoryAutoAdd!==true||proof.noAutoArchive!==true||proof.issueStatusSyncDisabled!==true||proof.exactItemAddedTodo!==true||proof.exactItemClosedDone!==true||proof.autoCloseNoAdditionalEffect!==true||proof.noExtraPlacementOrRelationship!==true||proof.operationEvent!==(create?'issues.opened':'issues.closed')||proof.pollingReviewed!==true)reject('independent event/automation audit unavailable or changed');
  live();return {...s,repositoryRecords:records,issueFacts:facts};
 }
 async function readTwice(){const x=await collect(),y=await collect();if(!eq(x,y))reject('independent complete inventories disagree');return y;}
 const baselineStart=clock(now),base=await readTwice(),baselineEnd=clock(now);
 if(hash(base)!==t.baselineDigest)reject('exact pinned baseline changed');
 let timing;
 if(create){
  const firstDuration=baselineEnd-baselineStart,repeatStart=clock(now),repeat=await readTwice(),repeatEnd=clock(now);
  const secondDuration=repeatEnd-repeatStart;
  if(firstDuration<0||repeatStart<baselineEnd||secondDuration<0||!eq(repeat,base))reject('independent preparation measurements invalid');
  const worst=Math.max(firstDuration,secondDuration),decisionBudgetMs=3*worst+30000,prepareBudgetMs=Math.ceil(1.5*worst)+15000;
  if(!Number.isSafeInteger(decisionBudgetMs)||decisionBudgetMs>180000||!Number.isSafeInteger(prepareBudgetMs))reject('measured issue-create approval budget exceeds fixed decision window');
  const prepareBefore=scope.expiresAt-300000-prepareBudgetMs;
  if(prepareBefore<=repeatEnd)reject('insufficient audited preparation window');
  timing=Object.freeze({auditExpiresAt:scope.expiresAt,prepareBefore,prepareBudgetMs,decisionBudgetMs,approvalTtlMs:180000,sourceNow:scope.sourceNow,now});
 }
 const record=x=>x.repositoryRecords.find(r=>r.id===t.issueId),item=x=>x.items.find(i=>i.id===t.projectItemId),fact=x=>x.issueFacts.find(f=>f.id===t.issueId);
 const openClean=(r,f)=>r?.state==='OPEN'&&r.title===t.title&&r.body===t.body&&r.milestone===null&&eq(r.labels,[])&&eq(r.assignees,[])&&f?.state==='OPEN'&&f.stateReason===null&&f.closedAt===null&&f.relationshipsEmpty===true;
 const status=(x,name,option)=>x?.projectFieldValues?.[t.statusFieldId]?.name===name&&x.projectFieldValues[t.statusFieldId].optionId===option;
 if(create){if(base.repositoryRecords.length!==3||base.items.length!==2||base.repositoryRecords.some(r=>r.title===t.title))reject('creation requires exact three controls and unique title');}
 else if(base.repositoryRecords.length!==4||base.items.length!==3||!openClean(record(base),fact(base))||item(base)?.content.id!==t.issueId||record(base)?.number!==t.issueNumber||!eq(fact(base)?.placements,[{projectId:t.projectId,itemId:t.projectItemId,archived:false}])||!status(item(base),'Todo',t.todoOptionId))reject('close requires new empty open member, Todo, distinct from controls');
 const intentKey=hash([t.operation,t.repositoryId,...(create?[t.title,t.body]:[t.issueId,'COMPLETED'])]),fingerprint=hash([scope.fingerprint,base]);
 if(await journal.state(intentKey)!==null)reject('intent already claimed');
 function after(s){
  if(create){const extras=s.repositoryRecords.filter(r=>!t.controlIds.includes(r.id));if(extras.length!==1||!id(extras[0].id,'I')||!Number.isSafeInteger(extras[0].number)||base.repositoryRecords.some(x=>x.number===extras[0].number))return null;
   const r=extras[0],f=s.issueFacts.find(x=>x.id===r.id);if(!openClean(r,f)||!eq(f.placements,[]))return null;
   const stripped={...s,repositoryRecords:s.repositoryRecords.filter(x=>x.id!==r.id),issueFacts:s.issueFacts.filter(x=>x.id!==r.id)};return eq(stripped,base)?r:null;
  }
  const r=record(s),f=fact(s),i=item(s);if(r?.state!=='CLOSED'||f?.state!=='CLOSED'||f.stateReason!=='COMPLETED'||(!stamp(f.closedAt)||Date.parse(f.closedAt)>clock(now))||!status(i,'Done',t.doneOptionId)||i.content.id!==r.id)return null;
  const expected=structuredClone(base);record(expected).state='CLOSED';item(expected).content.state='CLOSED';fact(expected).state='CLOSED';fact(expected).stateReason='COMPLETED';fact(expected).closedAt=f.closedAt;
  const opt=expected.fields.find(x=>x.id===t.statusFieldId).options.find(x=>x.id===t.doneOptionId);item(expected).projectFieldValues[t.statusFieldId]={type:'ProjectV2ItemFieldSingleSelectValue',name:'Done',optionId:opt.id,color:opt.color};
  return eq(expected,s)?{...r,closedAt:f.closedAt}:null;
 }
 async function read(){const s=await readTwice(),r=after(s);return {before:eq(s,base),after:!!r,fingerprint,issue:r?{id:r.id,number:r.number,url:r.url,closedAt:r.closedAt??null}:null};}
 const display=Object.freeze({operation:t.operation,owner:t.owner,number:t.number,repository:t.owner+'/'+t.repo,repositoryId:t.repositoryId,projectId:t.projectId,title:t.title,body:t.body,...(create?{expected:'One new unassigned open issue, no Project membership'}:{issueNumber:t.issueNumber,issueId:t.issueId,projectItemId:t.projectItemId,expected:'Close as completed; expected Item closed workflow changes only this item Todo to Done; dates unchanged'})});
 const plan=Object.freeze({operation:t.operation,intentKey,display,validate,read,assertPreparationWindow:()=>live(299999),verifyAcknowledgement(a,s){return a?.ok===true&&s?.after===true&&a.issueId===s.issue.id&&a.number===s.issue.number&&a.url===s.issue.url&&a.closedAt===s.issue.closedAt;}});
 let attempted=false;
 const writer=async(n,a,deadline)=>{
  validate(n,a);live();assertApprovalDeadline(deadline);if(attempted||await journal.state(intentKey)!=='claimed')reject('durable fresh intent claim required');if(!(await read()).before||attempted||await journal.state(intentKey)!=='claimed')reject('baseline or claim changed');live();assertApprovalDeadline(deadline);const dispatchAt=clock(now);attempted=true;
  const doc=create?CREATE_ISSUE_MUTATION:CLOSE_ISSUE_MUTATION,flags=create?['-f','repository='+t.repositoryId,'-f','title='+t.title,'-f','body='+t.body]:['-f','issue='+t.issueId];
  const raw=await backend.gqlWithApprovalDeadline(doc,flags,deadline),v=raw?.data?.[create?'createIssue':'closeIssue']?.issue;
  if(raw?.errors?.length||!id(v?.id,'I')||v.repository?.id!==t.repositoryId||!Number.isSafeInteger(v.number)||v.url!==issueUrl(v.number)||v.title!==t.title||v.body!==t.body||v.state!==(create?'OPEN':'CLOSED')||v.stateReason!==(create?null:'COMPLETED')||(create?v.closedAt!==null:v.id!==t.issueId||v.number!==t.issueNumber||!stamp(v.closedAt)||Date.parse(v.closedAt)>clock(now)||Date.parse(v.closedAt)<dispatchAt-60000))return {ok:false};
  for(const ms of [0,1000,2500,5000]){if(ms)await delay(ms);try{const s=await read(),ack={ok:true,issueId:v.id,number:v.number,url:v.url,closedAt:v.closedAt};if(plan.verifyAcknowledgement(ack,s))return ack;}catch{}}
  return {ok:false};
 };
 plans.set(plan,{writer,journal,timing});return Object.freeze({plan,writer,journal});
}
