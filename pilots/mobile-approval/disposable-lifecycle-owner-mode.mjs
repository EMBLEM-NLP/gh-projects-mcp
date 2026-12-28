// Unregistered, host-only one-action owner ceremony. No listener or connector.
import {isAuditedDisposableLifecycleBinding,auditedIssueCreationTiming} from './audited-disposable-issue-lifecycle.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
export function createExclusiveDisposableLifecycleOwnerEntry({plan,writer,journal,...config}={}){
 if(!isAuditedDisposableLifecycleBinding(plan,writer,journal)||!['gh_issue_create','gh_issue_close'].includes(plan.operation))throw Error('Exclusive audited disposable lifecycle binding required');
 const issueCreate=plan.operation==='gh_issue_create';
 const window=issueCreate?auditedIssueCreationTiming(plan,writer,journal):null;
 if(issueCreate&&(config.ttlMs!==window.approvalTtlMs||config.now!==window.sourceNow))throw Error('Exact original decision window and trusted clock required');
 const underlying=createPlannedApprovalBridge({...config,...(issueCreate?{now:window.now}:{}),plan,writeOnce:writer,journal,enableIsolatedDisposableLifecycle:true});
 let prepared=false,phase='idle',pendingExpiresAt=null,pendingId=null;
 const readClock=()=>{try{return window.now();}catch{if(['idle','preparing','pending'].includes(phase))phase='closed';return null;}};
 function preparationStatus(){
  const now=readClock();
  const available=phase==='idle'&&now!==null&&now<window.prepareBefore;
  const pending=phase==='pending'&&now!==null&&pendingExpiresAt>now&&underlying.isPending(pendingId)===true;
  const diagnostic=available?'NOT_STARTED':phase==='preparing'?'PREPARE_REVALIDATING':phase==='unconfirmed'?'PREPARE_OUTCOME_UNCONFIRMED':phase==='deciding'?'DECISION_IN_PROGRESS':phase==='verified'?'DECISION_VERIFIED':phase==='denied'?'DECISION_DENIED':phase==='decision-unconfirmed'?'DECISION_OUTCOME_UNCONFIRMED':pending?'REVIEW_PREPARED':phase==='pending'?'REVIEW_UNAVAILABLE':'PREPARE_WINDOW_CLOSED';
  // Advisory only. No review URL, approval, mutation, or trusted browser input.
  return Object.freeze({diagnostic,available,serverNow:now,auditExpiresAt:window.auditExpiresAt,prepareBefore:window.prepareBefore,prepareBudgetMs:window.prepareBudgetMs,decisionBudgetMs:window.decisionBudgetMs,approvalTtlMs:window.approvalTtlMs,pendingExpiresAt:pending?pendingExpiresAt:null});
 }
 // Deliberately independent of pending review timers. Exact journal evidence is
 // the only confirmation of a verified native result. Advisory status never
 // opens a new review or grants a decision.
 async function readExactIntentState(){
  try{const state=await journal.state(plan.intentKey);return state===null||['claimed','verified','uncertain'].includes(state)?state:'unavailable';}catch{return 'unavailable';}
 }
 async function decisionStatus(){
  const intentState=await readExactIntentState(),s=preparationStatus();
  if(intentState==='verified'){prepared=true;phase='verified';return Object.freeze({...s,diagnostic:'DECISION_VERIFIED',available:false,pendingExpiresAt:null,intentState});}
  if(intentState==='claimed'||intentState==='uncertain'||intentState==='unavailable'){
   prepared=true;
   if(phase!=='deciding')phase='decision-unconfirmed';
   const diagnostic=intentState==='claimed'&&(phase==='deciding'||phase==='decision-unconfirmed')?'DECISION_IN_PROGRESS_OR_UNCONFIRMED':'DECISION_OUTCOME_UNCONFIRMED';
   return Object.freeze({...s,diagnostic,available:false,pendingExpiresAt:null,intentState});
  }
  if(phase==='verified'&&intentState===null){prepared=true;phase='decision-unconfirmed';return Object.freeze({...s,diagnostic:'DECISION_OUTCOME_UNCONFIRMED',available:false,pendingExpiresAt:null,intentState});}
  const expired=phase==='pending'&&s.serverNow!==null&&pendingExpiresAt!==null&&s.serverNow>=pendingExpiresAt&&s.pendingExpiresAt===null;
  return Object.freeze({...s,diagnostic:expired?'REVIEW_EXPIRED_UNCLAIMED':s.diagnostic,intentState});
 }
 const bridge=Object.freeze({...underlying,async decide(session,id,value){
  if(!issueCreate)return underlying.decide(session,id,value);
  if(phase!=='pending'||id!==pendingId)throw Error('Exact pending issue decision unavailable');
  phase='deciding';
  try{
   const result=await underlying.decide(session,id,value),state=await readExactIntentState();
   phase=result?.status==='executed'&&state==='verified'?'verified':result?.status==='denied'&&state===null?'denied':'decision-unconfirmed';
   return result;
  }catch(error){phase='decision-unconfirmed';throw error;}
 },async request(...args){
  if(prepared)throw Error('Single preparation consumed');
  if(issueCreate&&!preparationStatus().available){prepared=true;phase='closed';throw Error('Preparation window closed before review; fresh independent audit required');}
  plan.assertPreparationWindow();prepared=true;
  if(!issueCreate){const result=await underlying.request(...args);plan.assertPreparationWindow();return result;}
  phase='preparing';
  try{
   const result=await underlying.request(...args);plan.assertPreparationWindow();
   const now=readClock();
   if(now===null||result?.mutated!==false||result?.status!=='awaiting-operator-review'||!Number.isSafeInteger(result.expiresAt)||result.expiresAt<=now||result.expiresAt>now+window.approvalTtlMs||result.expiresAt>window.auditExpiresAt)throw Error('Review preparation acknowledgement unconfirmed');
   pendingExpiresAt=result.expiresAt;pendingId=result.id;phase='pending';return result;
  }catch(error){phase='unconfirmed';throw error;}
 }});
 return Object.freeze({operation:plan.operation,validate:plan.validate,bridge,...(issueCreate?{preparationStatus,decisionStatus}:{})});
}
