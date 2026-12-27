// Offline candidate for trusted owner host composition. No listener, connector,
// tokens, enrollment or approval issuance. Bind this exact writer before reuse.
import {types} from 'node:util';
import {snapshotData} from '../../lib/host-evidence.mjs';
import {createHash} from 'node:crypto';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
const reject=m=>{throw Error('Fixed status writer denied: '+m)};
const non=v=>typeof v==='string'&&v.length>0&&v.length<=1024;
export const STATUS_MUTATION='mutation ExactStatusSet($project:ID!,$item:ID!,$field:ID!,$option:String!){updateProjectV2ItemFieldValue(input:{projectId:$project,itemId:$item,fieldId:$field,value:{singleSelectOptionId:$option}}){projectV2Item{id}}}';
const operation='gh_project_item_edit';
// Module-local only. Durable exclusivity still requires the host journal.
const consumedDeadlines=new WeakSet();
// Pilot-only pair: the signed scope and final send use one immutable pin and
// one synchronous, side-effect-free host observation. No identity is minted.
export function bindFixedStatusWriter(config,expected,observe){
 if(typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected)||typeof observe!=='function'||
    types.isProxy(observe)||types.isAsyncFunction(observe)||types.isGeneratorFunction(observe))reject('host binding required');
 const binding=Object.freeze(()=>{
  const observed=observe();
  if(types.isPromise(observed))Promise.prototype.then.call(observed,undefined,()=>{});
  if(observed!==expected)reject('host binding unavailable or changed');
  return expected;
 });
 return Object.freeze({binding,writeOnce:buildFixedStatusWriter(config,binding)});
}
export function createFixedStatusWriter(config={}){return buildFixedStatusWriter(config);}
// Same key as the status bridge, independent of process/review IDs.
function buildFixedStatusWriter({target,readCurrent,backend,journal}={},binding){
 const {owner,projectId,itemId,fieldId,from,to}=target??{};
 if(![owner,projectId,itemId,fieldId,from,to].every(non)||from===to||typeof readCurrent!=='function'||!backend||types.isProxy(backend)||typeof journal?.state!=='function')reject('trusted fixed status binding required');
 const gql=backend.gql;
 if(typeof gql!=='function'||types.isAsyncFunction(gql)||(binding&&(types.isProxy(gql)||types.isGeneratorFunction(gql))))reject('synchronous status backend required');
 const send=Function.prototype.bind.call(gql,backend);
 const intentKey=createHash('sha256').update(JSON.stringify(['status-canary-v1',owner,projectId,itemId,fieldId,from,to])).digest('hex');
 const expected=Object.freeze({projectId,itemId,fieldId,valueType:'single_select',value:to});
 let nativeStarted=false;
 return async(name,args,deadline)=>{
  if(name!==operation||!args||Object.keys(args).length!==Object.keys(expected).length||Object.keys(expected).some(k=>!Object.hasOwn(args,k)||args[k]!==expected[k]))reject('exact arguments required');
  assertApprovalDeadline(deadline);
  if(consumedDeadlines.has(deadline))reject('status deadline already consumed');
  consumedDeadlines.add(deadline);
  if(await journal.state(intentKey)!=='claimed')reject('durable status claim required');
  const fresh=await readCurrent({owner,projectId,itemId,fieldId});
  if(fresh?.owner!==owner||fresh.projectId!==projectId||fresh.itemId!==itemId||fresh.fieldId!==fieldId||fresh.valueType!=='single_select'||fresh.value!==from||!Array.isArray(fresh.optionIds)||!fresh.optionIds.includes(from)||!fresh.optionIds.includes(to))reject('status precondition changed after claim');
  if(await journal.state(intentKey)!=='claimed')reject('durable status claim changed during read');
  // Reject expiry during observation and revocation by the final clock read.
  // No further callback or await before entering the captured backend.
  binding?.();
  assertApprovalDeadline(deadline);
  binding?.();
  if(nativeStarted)reject('native status invocation already consumed');
  nativeStarted=true;
  const r=send(STATUS_MUTATION,'-f','project='+projectId,'-f','item='+itemId,'-f','field='+fieldId,'-f','option='+to);
  if(types.isPromise(r)){r.catch(()=>{});reject('asynchronous status acknowledgement');}
  const data=snapshotData(r,['data'],true)?.data;
  const update=snapshotData(data,['updateProjectV2ItemFieldValue'],true)?.updateProjectV2ItemFieldValue;
  const item=snapshotData(update,['projectV2Item'],true)?.projectV2Item;
  if(snapshotData(item,['id'],true)?.id!==itemId)reject('native status acknowledgement identity mismatch');
  return {ok:true,itemId};
 };
}
