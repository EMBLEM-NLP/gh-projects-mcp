// Isolated host-side approval grant candidate. No MCP tool registration.
// The integration must obtain an authenticated principal and a verified approval
// from trusted host infrastructure, never from model-controlled tool arguments.
import {callerSnapshot,hostString,snapshotData} from './host-evidence.mjs';
import {createHash, randomUUID} from 'node:crypto';
import {mintApprovalDeadline} from './approval-deadline.mjs';
import {existingRoutineWrites, prepareProjectOperation} from './project-operation-policy.mjs';
import {isAuditedDisposableLifecyclePlan,isAuditedIssueCreationClock} from '../pilots/mobile-approval/audited-disposable-issue-lifecycle.mjs';
import {isAuditedSubissueLinkPlan} from '../pilots/mobile-approval/audited-subissue-link.mjs';
import {isAuditedDateFieldPlan} from '../pilots/mobile-approval/audited-date-field-create.mjs';
import {isAuditedLabelAssignmentPlan} from '../pilots/mobile-approval/audited-label-assignment.mjs';
import {isAuditedLabelPlan} from '../pilots/mobile-approval/audited-label-host.mjs';
import {isAuditedIsolatedConversionPlan} from '../pilots/mobile-approval/audited-draft-conversion-host.mjs';
// Conversion remains locked by default. A trusted fixture host may opt in to
// one exact, independently read-back-qualified draft conversion plan.
const offlineCandidate='gh_project_draft_convert';
const denied = reason => { throw new Error('Exact write denied: '+reason); };
function canonical(v) {
  if(v===null || typeof v==='boolean' || typeof v==='string' || (typeof v==='number'&&Number.isFinite(v))) return JSON.stringify(v);
  if(Array.isArray(v)) return '['+v.map(canonical).join(',')+']';
  if(v && typeof v==='object' && (Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null))
    return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
  return denied('non-JSON input');
}
const hash=v=>createHash('sha256').update(canonical(v)).digest('hex');
function exact(context,name,args,allowed,isolatedLabelPlan,isolatedLabelAssignmentPlan,isolatedDateFieldPlan,isolatedSubissueLinkPlan,isolatedDisposableLifecyclePlan){
  const caller=callerSnapshot(context);
  if(!caller) denied('unverified caller context');
  if(!allowed.has(name)) denied('operation locked');
  canonical(args); // reject non-JSON data before normalization
  const exclusive=isolatedDisposableLifecyclePlan??isolatedSubissueLinkPlan??isolatedDateFieldPlan??isolatedLabelAssignmentPlan??isolatedLabelPlan;
  const proposal=exclusive?{name,arguments:exclusive.validate(name,args),mode:'approval-required'}:prepareProjectOperation(name,args);
  if(proposal.mode!=='approval-required') denied('not an eligible write');
  return Object.freeze({...caller,name:proposal.name,arguments:proposal.arguments});
}
export function createExactWriteGate({resolveScope,verifyDecision,invoke,now=Date.now,ttlMs=60_000,maxPending=256,offlineCandidateOperation,isolatedConversionPlan,isolatedLabelPlan,isolatedLabelAssignmentPlan,isolatedDateFieldPlan,isolatedSubissueLinkPlan,isolatedDisposableLifecyclePlan,includeReviewContext=false}={}) {
  if(typeof includeReviewContext!=='boolean')denied('invalid trusted progress context setting');
  if(offlineCandidateOperation!==undefined&&offlineCandidateOperation!==offlineCandidate) denied('unsupported offline candidate');
  if(isolatedConversionPlan!==undefined&&(!isAuditedIsolatedConversionPlan(isolatedConversionPlan)||offlineCandidateOperation!==undefined))denied('isolated conversion capability unavailable');
  if(isolatedLabelPlan!==undefined&&(!isAuditedLabelPlan(isolatedLabelPlan)||isolatedConversionPlan!==undefined||offlineCandidateOperation!==undefined))denied('isolated label capability unavailable');
  if(isolatedLabelAssignmentPlan!==undefined&&(!isAuditedLabelAssignmentPlan(isolatedLabelAssignmentPlan)||isolatedLabelPlan!==undefined||isolatedConversionPlan!==undefined||offlineCandidateOperation!==undefined))denied('isolated label assignment capability unavailable');
  if(isolatedDateFieldPlan!==undefined&&(!isAuditedDateFieldPlan(isolatedDateFieldPlan)||isolatedLabelAssignmentPlan!==undefined||isolatedLabelPlan!==undefined||isolatedConversionPlan!==undefined||offlineCandidateOperation!==undefined))denied('isolated DATE field capability unavailable');
  if(isolatedSubissueLinkPlan!==undefined&&(!isAuditedSubissueLinkPlan(isolatedSubissueLinkPlan)||isolatedDateFieldPlan!==undefined||isolatedLabelAssignmentPlan!==undefined||isolatedLabelPlan!==undefined||isolatedConversionPlan!==undefined||offlineCandidateOperation!==undefined))denied('isolated subissue link capability unavailable');
  if(isolatedDisposableLifecyclePlan!==undefined&&(!isAuditedDisposableLifecyclePlan(isolatedDisposableLifecyclePlan)||isolatedSubissueLinkPlan!==undefined||isolatedDateFieldPlan!==undefined||isolatedLabelAssignmentPlan!==undefined||isolatedLabelPlan!==undefined||isolatedConversionPlan!==undefined||offlineCandidateOperation!==undefined))denied('isolated disposable lifecycle capability unavailable');
  if(isolatedDisposableLifecyclePlan?.operation==='gh_issue_create'&&!isAuditedIssueCreationClock(isolatedDisposableLifecyclePlan,now,ttlMs))denied('exact issue-create approval clock or deadline unavailable');
  const allowed=new Set(isolatedDisposableLifecyclePlan?[isolatedDisposableLifecyclePlan.operation]:isolatedSubissueLinkPlan?['gh_subissue_link']:isolatedDateFieldPlan?['gh_project_field_create']:isolatedLabelAssignmentPlan?['gh_issue_edit']:isolatedLabelPlan?['gh_label_ensure']:isolatedConversionPlan?[offlineCandidate]:existingRoutineWrites);
  if(offlineCandidateOperation===offlineCandidate)allowed.add(offlineCandidate);
  if(typeof resolveScope!=='function'||typeof verifyDecision!=='function'||typeof invoke!=='function') denied('trusted host integration missing');
  if(!Number.isSafeInteger(ttlMs)||ttlMs<1||ttlMs>300_000||!Number.isSafeInteger(maxPending)||maxPending<1||maxPending>1024) denied('invalid capacity or expiry');
  const pending=new Map();
  const instance=randomUUID();
  async function scope(action) {
    const s=snapshotData(await resolveScope(action),['allowed','fingerprint']);
    if(s?.allowed!==true||!hostString(s.fingerprint)) denied('scope not verified');
    return s.fingerprint;
  }
  let last=0,clockFailed=false;
  const current=()=>{
    if(clockFailed)denied('invalid time');
    let t;
    try{t=now();}catch{clockFailed=true;denied('invalid time');}
    if(!Number.isSafeInteger(t)||t<last){clockFailed=true;denied('invalid time');}
    last=t;
    return t;
  };
  function prune(t){for(const [id,c] of pending) if(c.expiresAt<=t)pending.delete(id);}
  // Keep reservations until the callback settles. A timeout alone cannot
  // cancel an outstanding provider or safely free its dispatch slot.
  let inFlight=0;
  async function begin(context,name,args){
    prune(current());
    if(pending.size+inFlight>=maxPending)denied('challenge capacity');
    inFlight++;
    try{return await prepare(context,name,args);}finally{inFlight--;}
  }
  async function prepare(context,name,args){
    const a=exact(context,name,args,allowed,isolatedLabelPlan,isolatedLabelAssignmentPlan,isolatedDateFieldPlan,isolatedSubissueLinkPlan,isolatedDisposableLifecyclePlan);
    if(isolatedConversionPlan)isolatedConversionPlan.validate(name,a.arguments);
    const scopeFingerprint=await scope(a);
    const issuedAt=current();
    prune(issuedAt);
    if(pending.size>=maxPending)denied('challenge capacity');
    const expiresAt=issuedAt+ttlMs;
    if(!Number.isSafeInteger(expiresAt))denied('invalid expiry');
    const id=randomUUID();
    const challenge=Object.freeze({id,instance,issuedAt,expiresAt,principal:a.principal,audience:a.audience,name:a.name,arguments:a.arguments,scopeFingerprint,digest:hash({id,instance,issuedAt,expiresAt,...a,scopeFingerprint})});
    pending.set(id,challenge);
    return challenge;
  }
  async function execute(challengeId,context,name,args,receipt){
    const c=pending.get(challengeId);
    if(!c)denied('unknown or consumed challenge');
    // Claim before any asynchronous operation. No second attempt, even if
    // scope, approval, acknowledgement, or the backend fails.
    pending.delete(challengeId);
    inFlight++;
    try{return await consume(c,context,name,args,receipt);}finally{inFlight--;}
  }
  async function consume(c,context,name,args,receipt){
    const a=exact(context,name,args,allowed,isolatedLabelPlan,isolatedLabelAssignmentPlan,isolatedDateFieldPlan,isolatedSubissueLinkPlan,isolatedDisposableLifecyclePlan);
    if(isolatedConversionPlan)isolatedConversionPlan.validate(name,a.arguments);
    if(current()>=c.expiresAt||hash({principal:a.principal,audience:a.audience,name:a.name,arguments:a.arguments})!==hash({principal:c.principal,audience:c.audience,name:c.name,arguments:c.arguments})) denied('expired or changed action');
    if(receipt==null)denied('approval missing');
    // Callback must validate a real trusted host decision for c.digest and
    // authenticated principal, including denial/expiry. A client bool is not proof.
    if(await verifyDecision(receipt,c)!==true)denied('approval not verified');
    if(current()>=c.expiresAt||await scope(a)!==c.scopeFingerprint||current()>=c.expiresAt)denied('scope changed or approval expired');
    const deadline=mintApprovalDeadline(c.expiresAt,current);
    return includeReviewContext?invoke(c.name,c.arguments,deadline,Object.freeze({id:c.id,principal:c.principal,audience:c.audience})):invoke(c.name,c.arguments,deadline); // exactly one invocation, original expiry; no automatic retry
  }
  return Object.freeze({begin,execute});
}
