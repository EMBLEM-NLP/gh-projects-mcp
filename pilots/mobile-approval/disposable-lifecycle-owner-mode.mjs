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
 const readClock=()=>{try{return window.now();}catch{if(phase!=='unconfirmed')phase='closed';return null;}};
 function preparationStatus(){
  const now=readClock();
  const available=phase==='idle'&&now!==null&&now<window.prepareBefore;
  const pending=phase==='pending'&&now!==null&&pendingExpiresAt>now&&underlying.isPending(pendingId)===true;
  const diagnostic=available?'NOT_STARTED':phase==='preparing'?'PREPARE_REVALIDATING':phase==='unconfirmed'?'PREPARE_OUTCOME_UNCONFIRMED':pending?'REVIEW_PREPARED':phase==='pending'?'REVIEW_UNAVAILABLE':'PREPARE_WINDOW_CLOSED';
  // Advisory only. No review URL, approval, mutation, or trusted browser input.
  return Object.freeze({diagnostic,available,serverNow:now,auditExpiresAt:window.auditExpiresAt,prepareBefore:window.prepareBefore,prepareBudgetMs:window.prepareBudgetMs,decisionBudgetMs:window.decisionBudgetMs,approvalTtlMs:window.approvalTtlMs,pendingExpiresAt:pending?pendingExpiresAt:null});
 }
 const bridge=Object.freeze({...underlying,async request(...args){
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
 return Object.freeze({operation:plan.operation,validate:plan.validate,bridge,...(issueCreate?{preparationStatus}:{})});
}
