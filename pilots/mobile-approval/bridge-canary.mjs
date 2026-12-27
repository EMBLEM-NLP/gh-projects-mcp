// Status-only connector integration candidate. No network listener or live backend.
// Host callbacks must be supplied by authenticated transport and exact GitHub reads.
// Never register the operator decision API as a model-facing tool.
import {callerSnapshot,snapshotData} from '../../lib/host-evidence.mjs';
import {createHash} from 'node:crypto';
import {types} from 'node:util';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {createMobileApprovalWorkflow} from './workflow.mjs';
import {prepareProjectOperation} from '../../lib/project-operation-policy.mjs';
const deny=m=>{throw Error('Canary bridge denied: '+m)};
const op='gh_project_item_edit';
const keys=['projectId','itemId','fieldId','valueType','value'];
const nonempty=v=>typeof v==='string'&&v.length>0&&v.length<=1024;
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
// Pilot-only additional restriction. This commitment never establishes identity.
// Use a fresh host-bound instance per caller session. The transport must also
// enforce continuity synchronously at its own final send boundary.
export function createBoundStatusApprovalBridge(config,expected,observe){
 if(typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected)||typeof observe!=='function')deny('host binding required');
 return buildStatusBridge(config,()=>{
  const observed=observe();
  if(types.isPromise(observed))observed.catch(()=>{}); // Fail closed on asynchronous evidence.
  if(observed!==expected)deny('host binding unavailable or changed');
  return expected;
 });
}
export function createStatusApprovalBridge(config={}){return buildStatusBridge(config);}
function buildStatusBridge({origin,rpID,principal,audience,target,journal,authenticateCaller,authenticateOperator,readCurrent,writeOnce,getCredential,commitCounter,generateAuthenticationOptions,verifyAuthenticationResponse,now=Date.now,ttlMs=60_000,reviewProgress}={},binding){
 const u=new URL(origin);
 if(u.origin!==origin||u.protocol!=='https:'||u.hostname!==rpID||!nonempty(principal)||!nonempty(audience)||typeof journal?.claim!=='function'||typeof journal?.finish!=='function'||typeof journal?.state!=='function'||![authenticateCaller,authenticateOperator,readCurrent,writeOnce,getCredential,commitCounter,generateAuthenticationOptions,verifyAuthenticationResponse].every(f=>typeof f==='function'))deny('trusted host configuration required');
 const {owner,projectId,itemId,fieldId,from,to}=target??{};
 if(![owner,projectId,itemId,fieldId,from,to].every(nonempty)||from===to)deny('fixed disposable target required');
 const exact=Object.freeze({projectId,itemId,fieldId,valueType:'single_select',value:to});
 const ctx=Object.freeze({principal,audience});
 // Deliberately independent of review/request/session IDs and process lifetime.
 const intentKey=hash(['status-canary-v1',owner,projectId,itemId,fieldId,from,to]);
 const same=c=>c?.principal===principal&&c?.audience===audience;
 async function verified(auth,session){if(!same(callerSnapshot(await auth(session))))deny('authenticated host context required');return ctx;}
 function exactArgs(name,raw){
  if(name!==op)deny('only status canary eligible');
  const a=prepareProjectOperation(name,raw).arguments;
  if(Object.keys(a).length!==keys.length||!keys.every(k=>a[k]===exact[k]))deny('target or value differs from approved canary');
  return exact;
 }
 async function read(){
  const v=await readCurrent({owner,projectId,itemId,fieldId});
  if(v?.owner!==owner||v.projectId!==projectId||v.itemId!==itemId||v.fieldId!==fieldId||v.valueType!=='single_select'||!Array.isArray(v.optionIds)||!v.optionIds.includes(from)||!v.optionIds.includes(to)||!nonempty(v.value))deny('independent scope read unavailable');
  return v;
 }
 async function resolveScope(a){
  if(!same(a))deny('wrong caller');
  exactArgs(a.name,a.arguments);
  const v=await read();
  if(v.value!==from)deny('precondition no longer matches');
  const scope=[principal,audience,owner,projectId,itemId,fieldId,from,to];
  if(binding)scope.push('host-binding-v1',binding());
  return {allowed:true,fingerprint:hash(scope)};
 }
 // Only this callback is able to invoke the backend through the consumed
 // WebAuthn gate. Any uncertain result is terminal, even if readback matches.
 async function invoke(name,a,approvalDeadline,report=()=>{}){
  exactArgs(name,a);assertApprovalDeadline(approvalDeadline);
  if(await journal.claim(intentKey)!==true)deny('intent already claimed or journal unavailable');report('journal_claimed');
  let ack=false;
  try{
   assertApprovalDeadline(approvalDeadline);
   report('executing');
   if(await journal.state(intentKey)!=='claimed')deny('status claim unavailable');
   binding?.();
   assertApprovalDeadline(approvalDeadline);
   const r=snapshotData(await writeOnce(name,a,approvalDeadline),['ok','itemId'],true);
   ack=r?.ok===true&&r.itemId===itemId;
  }catch{}
  let observed=null;
  try{report('readback');const v=await read();binding?.();observed=v.value;}catch{}
  const result=ack&&observed===to?'verified':'uncertain';
  let persisted=false;try{persisted=await journal.finish(intentKey,result)===true&&await journal.state(intentKey)===result;}catch{}
  return {status:persisted?result:'uncertain',observed,retryAllowed:false};
 }
 const flow=createMobileApprovalWorkflow({origin,rpID,now,ttlMs,getCredential,commitCounter,resolveScope,invoke,generateAuthenticationOptions,verifyAuthenticationResponse,reviewProgress});
 return Object.freeze({
  isPending:id=>flow.isPending(id),
  // Called only by the trusted connector handler after transport authentication.
  async request(session,name,args){const c=await verified(authenticateCaller,session);if(await journal.state(intentKey)!==null)deny('intent already claimed or journal unavailable');const p=await flow.submit(c,name,exactArgs(name,args));return {...p,approvalUrl:origin+'/approval/'+p.id,mutated:false};},
  async review(session,id){const c=await verified(authenticateOperator,session);const review=flow.review(c,id);return {...review,display:target.title&&target.fromName&&target.toName?{owner,projectNumber:target.number,draftTitle:target.title,currentStatus:target.fromName,requestedStatus:target.toName}:undefined};},
  async decide(session,id,decision){const c=await verified(authenticateOperator,session);const r=await flow.decide(c,id,decision);if(r.status==='denied')return r;return {status:r.result.status==='verified'?'executed':'uncertain',readback:r.result.observed,retryAllowed:false};}
 });
}
