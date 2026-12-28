// The shared host must opt into only this branded owner-local entry. No
// connector proposal route, enrollment, listener or actual service here.
import {isAuditedViewCreateBinding,auditedViewCreateSummary,auditedViewCreateClock} from './audited-view-create-host.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
export function createExclusiveViewCreateOwnerAction({plan,writer,journal,...config}={}){
 if(!isAuditedViewCreateBinding(plan,writer,journal)||plan.operation!=='gh_project_view_create')throw Error('Exclusive audited view-create owner binding required');
 const d=plan.display;
 const expectedArguments=plan.validate(plan.operation,{owner:d.owner,number:d.number,views:[{name:d.newView,layout:'table',visibleFieldIds:[...d.visibleFieldIds]}]});
 const underlying=createPlannedApprovalBridge({...config,now:auditedViewCreateClock(plan,writer,journal),plan,writeOnce:writer,journal});
 const bridge=Object.freeze({...underlying,async request(...args){plan.assertPreparationWindow();const result=await underlying.request(...args);plan.assertPreparationWindow();return result;}});
 const entry=Object.freeze({operation:plan.operation,validate:plan.validate,bridge});
 // Only derive security-relevant text from the branded host record.
 const description=Object.freeze({id:'view-create',...auditedViewCreateSummary(plan,writer,journal),visibleFieldIds:d.visibleFieldIds});
 return Object.freeze({id:'view-create',description,entry,expectedArguments,intentKey:plan.intentKey});
}
