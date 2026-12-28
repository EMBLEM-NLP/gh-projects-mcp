// Separate host-only source registration adapter. No listener or production registration.
import {isPostCreationMembershipBinding,postCreationMembershipTiming} from './audited-post-creation-membership.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
const fail=m=>{throw Error('Post-creation membership owner mode denied: '+m);};
export function createExclusivePostCreationMembershipOwnerEntry({plan,writer,journal,admission,assertAdmission,...config}={}){
 if(!isPostCreationMembershipBinding(plan,writer,journal)||plan.operation!=='gh_project_item_add'||admission!==journal||typeof journal?.assertReserved!=='function'||typeof assertAdmission!=='function')fail('exclusive audited membership and separate owner admission required');
 const window=postCreationMembershipTiming(plan,writer,journal);
 if(config.now!==window.sourceNow||config.ttlMs!==window.approvalTtlMs)fail('original trusted clock and approval window required');
 // The owner-local adapter must verify a new current scoped admission independently
 // of prior issue-creation recovery; this source-only constructor grants none.
 const check=()=>{if(journal.assertReserved()!==true||assertAdmission(admission,Object.freeze({operation:plan.operation,intentKey:plan.intentKey,scope:plan.display,origin:config.origin,principal:config.principal,audience:config.audience}))!==true)fail('separate current membership admission unavailable');};
 check();
 const underlying=createPlannedApprovalBridge({...config,now:window.now,plan,journal,writeOnce:async(...args)=>{check();return writer(...args);}});
 let phase='idle',pendingId=null,pendingExpiresAt=null;
 function preparationStatus(){
  let n=null;try{n=window.now();check();}catch{n=null;if(['idle','preparing','pending'].includes(phase))phase='closed';}
  const available=n!==null&&phase==='idle'&&n<window.prepareBefore;
  const pending=n!==null&&phase==='pending'&&pendingExpiresAt>n&&underlying.isPending(pendingId)===true;
  return Object.freeze({available,serverNow:n,diagnostic:available?'NOT_STARTED':pending?'REVIEW_PREPARED':phase.toUpperCase(),auditExpiresAt:window.auditExpiresAt,prepareBefore:window.prepareBefore,prepareBudgetMs:window.prepareBudgetMs,decisionBudgetMs:window.decisionBudgetMs,approvalTtlMs:window.approvalTtlMs,pendingExpiresAt:pending?pendingExpiresAt:null});
 }
 // A host registry must call this sync guard BEFORE marking a bridge started.
 // Any failure after actual bridge IO remains ambiguous and requires quarantine.
 let preinvoke=false;
 function beginPreparation(){
  check();if(preinvoke||!preparationStatus().available)fail('preparation window closed or consumed');window.assertPrepare();preinvoke=true;
 }
 const bridge=Object.freeze({
  isPending:id=>underlying.isPending(id),
  async request(...args){if(!preinvoke||phase!=='idle')fail('one pre-invoked preparation required');check();phase='preparing';try{const r=await underlying.request(...args);window.assertPrepare();check();if(r?.mutated!==false||r?.status!=='awaiting-operator-review'||!Number.isSafeInteger(r.expiresAt)||r.expiresAt<=window.now()||r.expiresAt>window.auditExpiresAt)fail('preparation acknowledgement unconfirmed');pendingId=r.id;pendingExpiresAt=r.expiresAt;phase='pending';return r;}catch(e){phase='unconfirmed';throw e;}},
  async review(session,id){check();if(phase!=='pending'||id!==pendingId)fail('exact pending review unavailable');return underlying.review(session,id);},
  async decide(session,id,value){check();if(phase!=='pending'||id!==pendingId)fail('exact pending review unavailable');phase='deciding';try{const r=await underlying.decide(session,id,value),state=await journal.state(plan.intentKey);phase=r?.status==='executed'&&state==='verified'?'verified':r?.status==='denied'&&state===null?'denied':'unconfirmed';return r;}catch(e){phase='unconfirmed';throw e;}}
 });
 async function decisionStatus(){let state='unavailable';try{state=await journal.state(plan.intentKey);if(state!==null&&!['verified','claimed','uncertain'].includes(state))state='unavailable';}catch{}if(state==='verified')phase='verified';else if(state!==null&&phase!=='deciding'||state===null&&phase==='verified')phase='unconfirmed';return Object.freeze({...preparationStatus(),intentState:state});}
 return Object.freeze({operation:plan.operation,validate:plan.validate,bridge,beginPreparation,preparationStatus,decisionStatus,trustedClock:window.now});
}
