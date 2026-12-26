// Unregistered, host-only one-action owner ceremony. No listener or connector.
import {isAuditedDisposableLifecycleBinding} from './audited-disposable-issue-lifecycle.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
export function createExclusiveDisposableLifecycleOwnerEntry({plan,writer,journal,...config}={}){
 if(!isAuditedDisposableLifecycleBinding(plan,writer,journal)||!['gh_issue_create','gh_issue_close'].includes(plan.operation))throw Error('Exclusive audited disposable lifecycle binding required');
 const underlying=createPlannedApprovalBridge({...config,plan,writeOnce:writer,journal,enableIsolatedDisposableLifecycle:true});
 let prepared=false;
 const bridge=Object.freeze({...underlying,async request(...args){if(prepared)throw Error('Single preparation consumed');plan.assertPreparationWindow();prepared=true;const result=await underlying.request(...args);plan.assertPreparationWindow();return result;}});
 return Object.freeze({operation:plan.operation,validate:plan.validate,bridge});
}
