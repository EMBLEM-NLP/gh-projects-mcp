// Candidate mobile approval orchestration. No HTTP listener, enrollment or
// live GitHub route is exported. Context is supplied by authenticated host code.
import {types} from 'node:util';
import {createExactWriteGate} from '../../lib/exact-write-gate.mjs';
const deny=m=>{throw Error('Mobile approval denied: '+m)};
// Private enrollment continuity only. Never put key bytes into the challenge,
// progress stream or response. The host still owns enrollment and revocation.
function enrolledKey(key){
 if(types.isUint8Array(key)&&key.byteLength>0&&key.byteLength<=4096)return Buffer.from(key);
 // Do not retain a provider wrapper or call a provider-defined comparator.
 if(!types.isProxy(key)&&types.isKeyObject(key)){
  const snapshot=structuredClone(key);
  if(types.isKeyObject(snapshot)&&snapshot.type==='public')return snapshot;
 }
 deny('unavailable enrollment');
}
const match=(c,a)=>c?.principal===a?.principal&&c?.audience===a?.audience;
import {callerSnapshot} from '../../lib/host-evidence.mjs';
const rpOrigin=(origin,rpID)=>{
 let u;try{u=new URL(origin)}catch{return false}
 return u.protocol==='https:'&&u.origin===origin&&u.hostname===rpID&&!u.username&&!u.password;
};
export function createMobileApprovalWorkflow({origin,rpID,getCredential,commitCounter,resolveScope,invoke,generateAuthenticationOptions,verifyAuthenticationResponse,now=Date.now,ttlMs=60_000,offlineCandidateOperation,isolatedConversionPlan,isolatedLabelPlan,isolatedLabelAssignmentPlan,isolatedDateFieldPlan,isolatedSubissueLinkPlan,isolatedDisposableLifecyclePlan,reviewProgress}={}){
 if(!rpOrigin(origin,rpID)||![getCredential,commitCounter,resolveScope,invoke,generateAuthenticationOptions,verifyAuthenticationResponse].every(f=>typeof f==='function'))deny('trusted HTTPS origin, credential store and verifier required');
 if(reviewProgress!==undefined&&![reviewProgress.prepare,reviewProgress.transition,reviewProgress.get].every(f=>typeof f==='function'))deny('trusted review progress observer required');
 // Diagnostics cannot authorize, widen scope or turn a failed write into success.
 const observe=fn=>{
  try{
   const value=fn();
   if(typeof value?.then==='function'){Promise.resolve(value).catch(()=>{});return;}
   return value;
  }catch{}
 };
 const progress=(c,stage)=>{observe(()=>reviewProgress?.transition(c,stage));};
 const progressAvailable=c=>observe(()=>reviewProgress?.get(c,c.id))!=null;
 let last=0,failed=false;
 function current(){
  if(failed)deny('invalid clock');
  let t;
  try{t=now();}catch{failed=true;deny('invalid clock');}
  if(!Number.isSafeInteger(t)||t<last){failed=true;deny('invalid clock');}
  last=t;return t;
 }
 const live=c=>{const t=current();return t>=c.issuedAt&&t<c.expiresAt;};
 const pending=new Map();
 const limit=128;
 const challengeFor=c=>Buffer.from(c.digest,'hex').toString('base64url');
 const copy=v=>JSON.parse(JSON.stringify(v));
 const storeKey=c=>({principal:c.principal,audience:c.audience});
 const gate=createExactWriteGate({now:isolatedDisposableLifecyclePlan?.operation==='gh_issue_create'?now:current,ttlMs,maxPending:limit,resolveScope,includeReviewContext:reviewProgress!==undefined,invoke:reviewProgress===undefined?invoke:(name,args,deadline,identity)=>invoke(name,args,deadline,stage=>progress(identity,stage)),offlineCandidateOperation,isolatedConversionPlan,isolatedLabelPlan,isolatedLabelAssignmentPlan,isolatedDateFieldPlan,isolatedSubissueLinkPlan,isolatedDisposableLifecyclePlan,verifyDecision:async(binding,c)=>{
  const {assertion,credentialId,reviewKey}=binding;
  if(!live(c))return false;
  const credential=await getCredential(storeKey(c));
  if(!live(c)||!credential||credential.id!==credentialId||assertion?.id!==credentialId||(assertion.rawId!==undefined&&assertion.rawId!==credentialId)||assertion?.type!=='public-key')return false;
  const publicKey=enrolledKey(credential.publicKey);
  if(Buffer.isBuffer(publicKey)!==Buffer.isBuffer(reviewKey)||!reviewKey.equals(publicKey))return false;
  const counter=credential.counter;
  if(!Number.isSafeInteger(counter)||counter<0||counter>0xffffffff)return false;
  const result=await verifyAuthenticationResponse({response:assertion,expectedChallenge:challengeFor(c),expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true,credential:{id:credentialId,publicKey,counter,transports:credential.transports}});
  const info=result?.authenticationInfo,next=info?.newCounter;
  if(result?.verified!==true||info?.userVerified!==true||
     (info.credentialID!==undefined&&info.credentialID!==credentialId)||
     !Number.isSafeInteger(next)||next<0||next>0xffffffff||((counter||next)&&next<=counter)||!live(c))return false;
  // Counter is durably compare-and-swapped by the trusted credential store.
  // It cannot grant access when the store is unavailable or raced.
  const committed=await commitCounter(storeKey(c),credentialId,counter,next)===true;
  if(!committed||!live(c))return false;
  progress(c,'signed_verified');return live(c);
 }});
 function checked(context,id){
  context=callerSnapshot(context);
  if(!context)deny('unverified context');
  const v=pending.get(id);
  if(!v||!match(context,v.challenge))deny('unknown, expired or wrong account');
  if(!live(v.challenge)){pending.delete(id);deny('unknown, expired or wrong account');}
  return v;
 }
 let preparing=0;
 async function submit(context,name,args){
  context=callerSnapshot(context);
  if(!context)deny('unverified context');
  for(const [id,v] of pending)if(!live(v.challenge))pending.delete(id);
  if(pending.size+preparing>=limit)deny('review queue full');
  preparing++;
  try{return await prepare(context,name,args);}finally{preparing--;}
 }
 async function prepare(context,name,args){
  const c=await gate.begin(context,name,args);
  const credential=await getCredential(storeKey(c));
  const credentialId=credential?.id;
  if(!live(c)||typeof credentialId!=='string'||!credentialId)deny('owner passkey not enrolled');
  const reviewKey=enrolledKey(credential.publicKey);
  const options=await generateAuthenticationOptions({rpID,challenge:Buffer.from(c.digest,'hex'),allowCredentials:[{id:credentialId,transports:credential.transports}],userVerification:'required',timeout:Math.max(1,c.expiresAt-current())});
  if(options.challenge!==challengeFor(c)||!live(c))deny('challenge mismatch or expired');
  pending.set(c.id,{challenge:c,credentialId,reviewKey,options:copy(options)});observe(()=>reviewProgress?.prepare(c));
  return {id:c.id,status:'awaiting-operator-review',expiresAt:c.expiresAt};
 }
 function review(context,id){
  const {challenge:c,options}=checked(context,id);
  return copy({id:c.id,name:c.name,arguments:c.arguments,principal:c.principal,audience:c.audience,scopeFingerprint:c.scopeFingerprint,digest:c.digest,expiresAt:c.expiresAt,options,...(progressAvailable(c)?{progressAvailable:true}:{})});
 }
 async function decide(context,id,{decision,assertion}={}){
  context=callerSnapshot(context);
  const {challenge:c,credentialId,reviewKey}=checked(context,id);
  if(!['approve','deny'].includes(decision))deny('explicit choice required');
  pending.delete(id); // claim before any awaits, even on failed verification
  progress(c,'decision_received');
  if(decision==='deny'){
   // Consume the underlying guard challenge without invoking its backend.
   try{await gate.execute(c.id,context,c.name,c.arguments,null)}catch{}
   progress(c,'denied');return {status:'denied',mutated:false};
  }
  try{
   const result=await gate.execute(c.id,context,c.name,c.arguments,{assertion,credentialId,reviewKey});
   progress(c,result?.status==='verified'?'verified':result?.status==='uncertain'?'uncertain':'unconfirmed');
   return {status:'executed',result};
  }catch(error){progress(c,'unconfirmed');throw error;}
 }
 // Trusted host lifecycle probe only; no authorization or reissue.
 function isPending(id){
  const v=pending.get(id);
  if(!v)return false;
  try{if(live(v.challenge))return true;}catch{}
  pending.delete(id);return false;
 }
 return Object.freeze({submit,review,decide,isPending});
}
