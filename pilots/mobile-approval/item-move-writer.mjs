// Native, host-only fixed project-item position writer. Never register directly.
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
const fail=m=>{throw Error('Exact item move transport denied: '+m)};
const node=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(v);
// Official GitHub GraphQL Projects reference: updateProjectV2ItemPosition,
// UpdateProjectV2ItemPositionInput.afterId, payload.items (new order).
export const MOVE_MUTATION='mutation ExactItemMove($project:ID!,$item:ID!,$anchor:ID!){updateProjectV2ItemPosition(input:{projectId:$project,itemId:$item,afterId:$anchor}){items(first:50){totalCount pageInfo{hasNextPage endCursor} nodes{id}}}}';
export function createFixedItemMoveWriter({plan,target,backend,journal}={}){
 target=structuredClone(target??{});const {projectId,itemId,afterItemId}=target;
 if(plan?.operation!=='gh_project_item_move'||![plan.validate,plan.read,plan.decodeAcknowledgement,plan.confirmAcknowledgement,backend?.gqlWithApprovalDeadline,journal?.state].every(v=>typeof v==='function')||!node(projectId,'PVT')||!node(itemId,'PVTI')||!node(afterItemId,'PVTI')||itemId===afterItemId||plan.display?.projectId!==projectId||plan.display?.itemId!==itemId||plan.display?.afterItemId!==afterItemId)fail('fixed host scope required');
 const flags=['-f','project='+projectId,'-f','item='+itemId,'-f','anchor='+afterItemId];let attempted=false;
 return async(name,args,approvalDeadline)=>{
  if(attempted||name!==plan.operation)fail('operation already attempted or not configured');
  assertApprovalDeadline(approvalDeadline);
  plan.validate(name,args);
  if(await journal.state(plan.intentKey)!=='claimed')fail('exact durable item move claim required');
  if((await plan.read())?.before!==true)fail('approved baseline changed');
  if(await journal.state(plan.intentKey)!=='claimed')fail('exact durable item move claim changed');
  if(attempted)fail('operation already attempted');
  assertApprovalDeadline(approvalDeadline);
  attempted=true;
  const native=await backend.gqlWithApprovalDeadline(MOVE_MUTATION,flags,approvalDeadline);
  if(!native?.data||typeof native.data!=='object'||Array.isArray(native.data)||Object.hasOwn(native,'errors')&&(!Array.isArray(native.errors)||native.errors.length))return{ok:false};
  return{content:[{type:'text',text:JSON.stringify(native.data.updateProjectV2ItemPosition?.items??null)}]};
 };
}
