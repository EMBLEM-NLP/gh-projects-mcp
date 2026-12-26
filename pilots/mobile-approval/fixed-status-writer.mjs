// Offline candidate for trusted owner host composition. No listener, connector,
// tokens, enrollment or approval issuance. Bind this exact writer before reuse.
import {createHash} from 'node:crypto';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
const reject=m=>{throw Error('Fixed status writer denied: '+m)};
const non=v=>typeof v==='string'&&v.length>0&&v.length<=1024;
export const STATUS_MUTATION='mutation ExactStatusSet($project:ID!,$item:ID!,$field:ID!,$option:String!){updateProjectV2ItemFieldValue(input:{projectId:$project,itemId:$item,fieldId:$field,value:{singleSelectOptionId:$option}}){projectV2Item{id}}}';
const operation='gh_project_item_edit';
// Same key as the status bridge, independent of process/review IDs.
export function createFixedStatusWriter({target,readCurrent,backend,journal}={}){
 const {owner,projectId,itemId,fieldId,from,to}=target??{};
 if(![owner,projectId,itemId,fieldId,from,to].every(non)||from===to||typeof readCurrent!=='function'||typeof backend?.gql!=='function'||typeof journal?.state!=='function')reject('trusted fixed status binding required');
 const intentKey=createHash('sha256').update(JSON.stringify(['status-canary-v1',owner,projectId,itemId,fieldId,from,to])).digest('hex');
 const expected=Object.freeze({projectId,itemId,fieldId,valueType:'single_select',value:to});
 let nativeStarted=false;
 return async(name,args,deadline)=>{
  if(name!==operation||!args||Object.keys(args).length!==Object.keys(expected).length||Object.keys(expected).some(k=>!Object.hasOwn(args,k)||args[k]!==expected[k]))reject('exact arguments required');
  assertApprovalDeadline(deadline);
  if(await journal.state(intentKey)!=='claimed')reject('durable status claim required');
  const fresh=await readCurrent({owner,projectId,itemId,fieldId});
  if(fresh?.owner!==owner||fresh.projectId!==projectId||fresh.itemId!==itemId||fresh.fieldId!==fieldId||fresh.valueType!=='single_select'||fresh.value!==from||!Array.isArray(fresh.optionIds)||!fresh.optionIds.includes(from)||!fresh.optionIds.includes(to))reject('status precondition changed after claim');
  // The native GhCliBackend/GitHubApiBackend gql method is synchronous;
  // no await, queue or retry may intervene between this check and dispatch.
  assertApprovalDeadline(deadline);
  if(nativeStarted)reject('native status invocation already consumed');
  nativeStarted=true;
  const r=await backend.gql(STATUS_MUTATION,'-f','project='+projectId,'-f','item='+itemId,'-f','field='+fieldId,'-f','option='+to);
  if(r?.errors?.length||r?.data?.updateProjectV2ItemFieldValue?.projectV2Item?.id!==itemId)reject('native status acknowledgement identity mismatch');
  return {ok:true,itemId};
 };
}
