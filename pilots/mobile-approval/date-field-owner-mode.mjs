import {isAuditedDateFieldBinding} from './audited-date-field-create.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
// Exclusive owner-local fixture only. No generic connector or MCP registration.
export function createExclusiveDateFieldOwnerEntry({dateFieldPlan,writeOnce,journal,...config}={}){
 if(!isAuditedDateFieldBinding(dateFieldPlan,writeOnce,journal)||dateFieldPlan.operation!=='gh_project_field_create')throw Error('Exclusive audited DATE field host binding required');
 const underlying=createPlannedApprovalBridge({...config,plan:dateFieldPlan,writeOnce,journal,enableIsolatedDateField:true});
 const bridge=Object.freeze({...underlying,async request(...a){dateFieldPlan.assertPreparationWindow();const result=await underlying.request(...a);dateFieldPlan.assertPreparationWindow();return result;}});
 return Object.freeze({operation:dateFieldPlan.operation,validate:dateFieldPlan.validate,bridge});
}
