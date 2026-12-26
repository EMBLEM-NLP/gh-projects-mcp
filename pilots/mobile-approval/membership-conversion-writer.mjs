import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
// Host-only, exact-ID transport. Never register as an independent connector tool.
// Must run exclusively inside the already-claimed passkey-approved planned bridge.
const fail=m=>{throw Error('Exact membership transport denied: '+m)};
const node=(v,p)=>typeof v==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(v);
export const MEMBERSHIP_MUTATION='mutation ExactMembership($project:ID!,$content:ID!){addProjectV2ItemById(input:{projectId:$project,contentId:$content}){item{id}}}';
export const CONVERSION_MUTATION='mutation ExactConversion($item:ID!,$repository:ID!){convertProjectV2DraftIssueItemToIssue(input:{itemId:$item,repositoryId:$repository}){item{id content{... on Issue{number url}}}}}';
const encode=v=>({content:[{type:'text',text:JSON.stringify(v)}]});
export function createFixedMembershipConversionWriter({plan,target,backend,requireApprovalDeadline=false}={}){
 target=structuredClone(target??{});
 if(typeof backend?.gql!=='function'||typeof plan?.validate!=='function'||typeof plan?.read!=='function'||typeof plan?.decodeAcknowledgement!=='function'||!node(target.projectId,'PVT')||!node(target.repositoryId,'R')||plan.display?.projectId!==target.projectId||plan.display?.repositoryId!==target.repositoryId||target.owner!==target.repoOwner)fail('fixed host provenance required');
 const op=plan.operation;let document,flags;
 if(typeof requireApprovalDeadline!=='boolean'||requireApprovalDeadline&&(op!=='gh_project_draft_convert'||typeof backend?.gqlWithApprovalDeadline!=='function'))fail('conversion deadline-aware native transport required');
 if(op==='gh_project_item_add'&&typeof target.contentId==='string'&&plan.display.contentId===target.contentId){document=MEMBERSHIP_MUTATION;flags=['-f','project='+target.projectId,'-f','content='+target.contentId];}
 else if(op==='gh_project_draft_convert'&&node(target.itemId,'PVTI')&&plan.display.itemId===target.itemId){document=CONVERSION_MUTATION;flags=['-f','item='+target.itemId,'-f','repository='+target.repositoryId];}
 else fail('unsupported fixed operation');
 // Defense in depth only; the durable journal remains the cross-restart lock.
 let attempted=false;
 return async(name,args,approvalDeadline)=>{
  if(requireApprovalDeadline)assertApprovalDeadline(approvalDeadline);
  if(attempted||name!==op)fail('operation already attempted or not configured');
  plan.validate(name,args);
  const pre=await plan.read();
  if(pre?.before!==true)fail('approved baseline changed');
  if(attempted)fail('operation already attempted');
  attempted=true;
  if(requireApprovalDeadline)assertApprovalDeadline(approvalDeadline);
  const native=await (requireApprovalDeadline?backend.gqlWithApprovalDeadline(document,flags,approvalDeadline):backend.gql(document,...flags));
  if(!native?.data||native.errors?.length)return {ok:false};
  const item=op==='gh_project_item_add'?native.data.addProjectV2ItemById?.item:native.data.convertProjectV2DraftIssueItemToIssue?.item;
  // Keep raw native acknowledgement shape. Planned bridge must decode and
  // independently confirm through plan.read; no further write is attempted.
  return encode(item??null);
 };
}

