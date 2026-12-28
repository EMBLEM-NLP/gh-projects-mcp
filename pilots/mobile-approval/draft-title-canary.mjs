// Narrow second write candidate: draft issue title only. Body, status and
// control item must remain unchanged. Never add a draft by inferring identity.
import {callerSnapshot} from '../../lib/host-evidence.mjs';
import {createHash} from 'node:crypto';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {prepareProjectOperation} from '../../lib/project-operation-policy.mjs';
import {createMobileApprovalWorkflow} from './workflow.mjs';
import {confirmDraftCreationAcknowledgement} from './draft-creation-receipt.mjs';
import {isAuditedDisposableLifecycleBinding} from './audited-disposable-issue-lifecycle.mjs';
import {isAuditedSubissueLinkBinding} from './audited-subissue-link.mjs';
import {isAuditedDateFieldBinding} from './audited-date-field-create.mjs';
import {isAuditedLabelAssignmentBinding} from './audited-label-assignment.mjs';
import {isAuditedLabelBinding} from './audited-label-host.mjs';
import {isAuditedIsolatedConversionBinding} from './audited-draft-conversion-host.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const str=v=>typeof v==='string'&&v.length>0&&v.length<=4096;
const deny=m=>{throw Error('Draft title canary denied: '+m)};
const op='gh_project_draft_edit';
function parse(r){if(r?.isError||r?.content?.length!==1||r.content[0]?.type!=='text'||Buffer.byteLength(r.content[0].text)>131072)deny('incomplete read');return JSON.parse(r.content[0].text);}
export function createDraftTitlePlan({target,callRead}={}){
 const {owner,number,projectId,itemId,draftId,fromTitle,toTitle,bodyHash,status,control}=target??{};
 if(![owner,projectId,itemId,draftId,fromTitle,toTitle,status,bodyHash,control?.itemId,control?.title,control?.status,control?.bodyHash].every(str)||!Number.isSafeInteger(number)||number<1||fromTitle===toTitle||itemId===control.itemId||typeof callRead!=='function'||!(/^[a-f0-9]{64}$/.test(bodyHash))||!(/^[a-f0-9]{64}$/.test(control.bodyHash)))deny('fixed private draft and control required');
 const exact=Object.freeze({itemId,title:toTitle});
 const intentKey=hash(['draft-title-v1',owner,projectId,itemId,draftId,fromTitle,toTitle,bodyHash]);
 const display=Object.freeze({owner,projectNumber:number,draftTitle:fromTitle,requestedTitle:toTitle,body:'unchanged',status});
 function validate(name,args){if(name!==op)deny('not draft title edit');const a=prepareProjectOperation(name,args).arguments;if(Object.keys(a).length!==2||a.itemId!==itemId||a.title!==toTitle)deny('different target/title or extra arguments');return exact;}
 async function read(){
  const snap=parse(await callRead('gh_project_snapshot',{owner,number,limit:10})),p=snap?.project,i=snap?.items;
  if(p?.id!==projectId||p.owner!==owner||p.number!==number||p.visibility!=='PRIVATE'||p.closed!==false||i?.hasNextPage!==false||i.returnedCount!==2||i.githubConnectionTotalCount!==2||i.nodes?.length!==2)deny('private two-item scope not confirmed');
  const draft=i.nodes.find(x=>x.id===itemId),other=i.nodes.find(x=>x.id===control.itemId);
  if(draft?.type!=='DRAFT_ISSUE'||draft.archived!==false||draft.content?.id!==draftId||draft.status?.name!==status||other?.type!=='ISSUE'||other.archived!==false||other.content?.title!==control.title||other.status?.name!==control.status)deny('identity or control changed');
  const rows=parse(await callRead('gh_project_item_list',{owner,number,limit:10}));
  if(!Array.isArray(rows)||rows.length!==2)deny('legacy records incomplete');
  const d=rows.find(x=>x.id===itemId),c=rows.find(x=>x.id===control.itemId);
  if(d?.content?.type!=='DraftIssue'||d.content.id!==draftId||d.content.title!==draft.content.title||d.title!==draft.content.title||d.status!==status||typeof d.content.body!=='string'||hash(d.content.body)!==bodyHash||c?.content?.type!=='Issue'||c.title!==control.title||c.status!==control.status||typeof c.content.body!=='string'||hash(c.content.body)!==control.bodyHash)deny('body/status/control readback mismatch');
  const title=d.title;if(![fromTitle,toTitle].includes(title))deny('unexpected title');
  return {before:title===fromTitle,after:title===toTitle,fingerprint:hash([owner,number,projectId,itemId,draftId,fromTitle,toTitle,bodyHash,status,control.itemId,control.title,control.status,control.bodyHash])};
 }
 return Object.freeze({intentKey,display,validate,read});
}
export function createPlannedApprovalBridge({origin,rpID,principal,audience,plan,journal,authenticateCaller,authenticateOperator,writeOnce,getCredential,commitCounter,generateAuthenticationOptions,verifyAuthenticationResponse,now=Date.now,ttlMs=180000,enableOfflineConversion=false,enableIsolatedConversion=false,enableIsolatedLabel=false,enableIsolatedLabelAssignment=false,enableIsolatedDateField=false,enableIsolatedSubissueLink=false,enableIsolatedDisposableLifecycle=false,reviewProgress}={}){
 if(!str(principal)||!str(audience)||![plan?.validate,plan?.read,journal?.claim,journal?.finish,journal?.state,authenticateCaller,authenticateOperator,writeOnce].every(f=>typeof f==='function'))deny('trusted host configuration required');
 const membership=plan.operation==='gh_project_item_add'||plan.operation==='gh_project_draft_convert'||plan.operation==='gh_project_item_move';
 if(membership&&![plan.decodeAcknowledgement,plan.confirmAcknowledgement].every(f=>typeof f==='function'))deny('operation-specific acknowledgement callbacks required');
 if(typeof enableOfflineConversion!=='boolean'||enableOfflineConversion&&plan.operation!=='gh_project_draft_convert')deny('offline conversion requires an exact conversion plan');
 if(typeof enableIsolatedConversion!=='boolean'||enableIsolatedConversion&&(enableOfflineConversion||!isAuditedIsolatedConversionBinding(plan,writeOnce,journal)))deny('isolated conversion capability required');
 if(typeof enableIsolatedLabel!=='boolean'||enableIsolatedLabel&&(enableOfflineConversion||enableIsolatedConversion||!isAuditedLabelBinding(plan,writeOnce,journal)))deny('isolated label capability required');
 if(typeof enableIsolatedLabelAssignment!=='boolean'||enableIsolatedLabelAssignment&&(enableOfflineConversion||enableIsolatedConversion||enableIsolatedLabel||!isAuditedLabelAssignmentBinding(plan,writeOnce,journal)))deny('isolated label assignment capability required');
 if(typeof enableIsolatedDateField!=='boolean'||enableIsolatedDateField&&(enableOfflineConversion||enableIsolatedConversion||enableIsolatedLabel||enableIsolatedLabelAssignment||!isAuditedDateFieldBinding(plan,writeOnce,journal)))deny('isolated DATE field capability required');
 if(typeof enableIsolatedSubissueLink!=='boolean'||enableIsolatedSubissueLink&&(enableOfflineConversion||enableIsolatedConversion||enableIsolatedLabel||enableIsolatedLabelAssignment||enableIsolatedDateField||!isAuditedSubissueLinkBinding(plan,writeOnce,journal)))deny('isolated subissue link capability required');
 if(typeof enableIsolatedDisposableLifecycle!=='boolean'||enableIsolatedDisposableLifecycle&&(enableOfflineConversion||enableIsolatedConversion||enableIsolatedLabel||enableIsolatedLabelAssignment||enableIsolatedDateField||enableIsolatedSubissueLink||!isAuditedDisposableLifecycleBinding(plan,writeOnce,journal)))deny('isolated disposable issue lifecycle capability required');
 const offlineCandidateOperation=enableOfflineConversion?'gh_project_draft_convert':undefined;
 const ctx=Object.freeze({principal,audience}),same=c=>c?.principal===principal&&c?.audience===audience;
 async function auth(fn,session){if(!same(callerSnapshot(await fn(session))))deny('authenticated caller required');return ctx;}
 const workflow=createMobileApprovalWorkflow({origin,rpID,now,ttlMs,getCredential,commitCounter,generateAuthenticationOptions,verifyAuthenticationResponse,reviewProgress,offlineCandidateOperation,isolatedConversionPlan:enableIsolatedConversion?plan:undefined,isolatedLabelPlan:enableIsolatedLabel?plan:undefined,isolatedLabelAssignmentPlan:enableIsolatedLabelAssignment?plan:undefined,isolatedDateFieldPlan:enableIsolatedDateField?plan:undefined,isolatedSubissueLinkPlan:enableIsolatedSubissueLink?plan:undefined,isolatedDisposableLifecyclePlan:enableIsolatedDisposableLifecycle?plan:undefined,
  resolveScope:async a=>{if(!same(a))deny('wrong caller');plan.validate(a.name,a.arguments);const s=await plan.read();if(!s.before)deny('operation precondition no longer matches');return{allowed:true,fingerprint:s.fingerprint};},
  invoke:async(name,args,approvalDeadline,report=()=>{})=>{plan.validate(name,args);assertApprovalDeadline(approvalDeadline);if(await journal.claim(plan.intentKey,approvalDeadline)!==true)deny('already claimed');report('journal_claimed');const readback=()=>{report('readback');return plan.read();};let ack=null,verified=false;try{assertApprovalDeadline(approvalDeadline);report('executing');ack=await writeOnce(name,args,approvalDeadline);}catch{}if(plan.operation==='gh_project_item_create'){try{verified=(await confirmDraftCreationAcknowledgement({ack,read:readback})).verified===true;}catch{}}else if(membership){try{const decoded=plan.decodeAcknowledgement(ack);if(decoded?.ok===true)verified=(await plan.confirmAcknowledgement({ack:decoded,read:readback})).verified===true;}catch{}}else if(enableIsolatedLabel||enableIsolatedDateField||enableIsolatedDisposableLifecycle){try{verified=plan.verifyAcknowledgement(ack,await readback())===true;}catch{}}else{let after=false;try{after=(await readback()).after===true;}catch{}verified=ack?.ok===true&&after;}try{if(await journal.finish(plan.intentKey,verified?'verified':'uncertain')!==true)verified=false;}catch{verified=false;}return{status:verified?'verified':'uncertain',retryAllowed:false};}});
 return Object.freeze({
  isPending:id=>workflow.isPending(id),
  async request(session,n,a){const c=await auth(authenticateCaller,session);if(await journal.state(plan.intentKey)!==null)deny('already claimed');const r=await workflow.submit(c,n,plan.validate(n,a));return{...r,approvalUrl:origin+'/approval/'+r.id,mutated:false};},
  async review(session,id){const c=await auth(authenticateOperator,session);return{...workflow.review(c,id),display:plan.display};},
  async decide(session,id,v){const c=await auth(authenticateOperator,session);const r=await workflow.decide(c,id,v);return r.status==='denied'?r:{status:r.result.status==='verified'?'executed':'uncertain',retryAllowed:false};}
 });
}
export const createDraftTitleApprovalBridge=createPlannedApprovalBridge;
export const hashDraftBody=hash;
