import {isAuditedLabelAssignmentBinding} from './audited-label-assignment.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
// Trusted owner-local fixture mode; never registered globally.
export function createExclusiveLabelAssignmentOwnerEntry({assignmentPlan,writeOnce,journal,...config}={}){
 if(!isAuditedLabelAssignmentBinding(assignmentPlan,writeOnce,journal)||assignmentPlan.operation!=='gh_issue_edit')throw Error('Exclusive audited label assignment host binding required');
 const bridge=createPlannedApprovalBridge({...config,plan:assignmentPlan,writeOnce,journal,enableIsolatedLabelAssignment:true});
 return Object.freeze({operation:assignmentPlan.operation,validate:assignmentPlan.validate,bridge});
}
