import {isAuditedSubissueLinkBinding} from './audited-subissue-link.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
export function createExclusiveSubissueLinkOwnerEntry({subissuePlan,writeOnce,journal,...config}={}){
 if(!isAuditedSubissueLinkBinding(subissuePlan,writeOnce,journal)||subissuePlan.operation!=='gh_subissue_link')throw Error('Exclusive audited subissue link binding required');
 const underlying=createPlannedApprovalBridge({...config,plan:subissuePlan,writeOnce,journal,enableIsolatedSubissueLink:true});
 const bridge=Object.freeze({...underlying,async request(...args){subissuePlan.assertPreparationWindow();const review=await underlying.request(...args);subissuePlan.assertPreparationWindow();return review;}});
 return Object.freeze({operation:subissuePlan.operation,validate:subissuePlan.validate,bridge});
}
