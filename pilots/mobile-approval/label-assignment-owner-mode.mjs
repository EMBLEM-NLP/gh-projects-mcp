import {isAuditedLabelAssignmentBinding} from './audited-label-assignment.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
// Trusted owner-local fixture mode; never registered globally.
export function createExclusiveLabelAssignmentOwnerEntry({assignmentPlan,writeOnce,journal,...config}={}){
 if(!isAuditedLabelAssignmentBinding(assignmentPlan,writeOnce,journal)||assignmentPlan.operation!=='gh_issue_edit')throw Error('Exclusive audited label assignment host binding required');
 const underlying=createPlannedApprovalBridge({...config,plan:assignmentPlan,writeOnce,journal,enableIsolatedLabelAssignment:true});
 const bridge=Object.freeze({...underlying,async request(...a){assignmentPlan.assertPreparationWindow();const result=await underlying.request(...a);assignmentPlan.assertPreparationWindow();return result;}});
 return Object.freeze({operation:assignmentPlan.operation,validate:assignmentPlan.validate,bridge});
}
