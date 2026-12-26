// Explicit trusted host-only registration of one branded DATE mode.
import {isAuditedDateBinding} from './audited-date-plan.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
export function createExclusiveDateOwnerEntry({datePlan,writeOnce,journal,origin,rpID,principal,audience,authenticateCaller,authenticateOperator,getCredential,commitCounter,generateAuthenticationOptions,verifyAuthenticationResponse,now=Date.now,ttlMs=180000,reviewProgress}={}){
 if(!isAuditedDateBinding(datePlan,writeOnce,journal)||datePlan.operation!=='gh_project_item_edit')throw Error('Exclusive audited DATE host binding required');
 const bridge=createPlannedApprovalBridge({origin,rpID,principal,audience,journal,authenticateCaller,authenticateOperator,writeOnce,getCredential,commitCounter,generateAuthenticationOptions,verifyAuthenticationResponse,now,ttlMs,reviewProgress,plan:datePlan});
 const scoped=datePlan.assertPreparationWindow?Object.freeze({...bridge,async request(...args){datePlan.assertPreparationWindow();const result=await bridge.request(...args);datePlan.assertPreparationWindow();return result;}}):bridge;
 return Object.freeze({operation:datePlan.operation,validate:datePlan.validate,bridge:scoped});
}
