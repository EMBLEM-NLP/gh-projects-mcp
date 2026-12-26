// Candidate mobile approval orchestration. No HTTP listener, enrollment or
// live GitHub route is exported. Context is supplied by authenticated host code.
import {createExactWriteGate} from '../../lib/exact-write-gate.mjs';
const deny=m=>{throw Error('Mobile approval denied: '+m)};
const match=(c,a)=>c?.principal===a?.principal&&c?.audience===a?.audience;
const isContext=c=>typeof c?.principal==='string'&&c.principal.length>0&&typeof c?.audience==='string'&&c.audience.length>0;
const rpOrigin=(origin,rpID)=>{
 let u;try{u=new URL(origin)}catch{return false}
 return u.protocol==='https:'&&u.origin===origin&&u.hostname===rpID&&!u.username&&!u.password;
};
export function createMobileApprovalWorkflow({origin,rpID,getCredential,commitCounter,resolveScope,invoke,generateAuthenticationOptions,verifyAuthenticationResponse,now=Date.now,ttlMs=60_000,offlineCandidateOperation,isolatedConversionPlan,isolatedLabelPlan,isolatedLabelAssignmentPlan,isolatedDateFieldPlan,isolatedSubissueLinkPlan,isolatedDisposableLifecyclePlan,reviewProgress}={}){
 if(!rpOrigin(origin,rpID)||![getCredential,commitCounter,resolveScope,invoke,generateAuthenticationOptions,verifyAuthenticationResponse].every(f=>typeof f==='function'))deny('trusted HTTPS origin, credential store and verifier required');
 if(reviewProgress!==undefined&&![reviewProgress.prepare,reviewProgress.transition,reviewProgress.get].every(f=>typeof f==='function'))deny('trusted review progress observer required');
 // Diagnostics cannot authorize, widen scope or turn a failed write into success.
 const progress=(c,stage)=>{try{reviewProgress?.transition(c,stage);}catch{}};
 const progressAvailable=c=>{try{return reviewProgress?.get(c,c.id)!=null;}catch{return false;}};
 const pending=new Map();
 const limit=128;
 const challengeFor=c=>Buffer.from(c.digest,'hex').toString('base64url');
 const copy=v=>JSON.parse(JSON.stringify(v));
 const storeKey=c=>({principal:c.principal,audience:c.audience});
 const gate=createExactWriteGate({now,ttlMs,maxPending:limit,resolveScope,includeReviewContext:reviewProgress!==undefined,invoke:reviewProgress===undefined?invoke:(name,args,deadline,identity)=>invoke(name,args,deadline,stage=>progress(identity,stage)),offlineCandidateOperation,isolatedConversionPlan,isolatedLabelPlan,isolatedLabelAssignmentPlan,isolatedDateFieldPlan,isolatedSubissueLinkPlan,isolatedDisposableLifecyclePlan,verifyDecision:async(assertion,c)=>{
  const credential=await getCredential(storeKey(c));
  if(!credential||assertion?.id!==credential.id||assertion?.type!=='public-key')return false;
  const result=await verifyAuthenticationResponse({response:assertion,expectedChallenge:challengeFor(c),expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true,credential:{id:credential.id,publicKey:credential.publicKey,counter:credential.counter,transports:credential.transports}});
  if(result?.verified!==true||result.authenticationInfo?.userVerified!==true||!Number.isSafeInteger(result.authenticationInfo.newCounter)||result.authenticationInfo.newCounter<0)return false;
  // Counter is durably compare-and-swapped by the trusted credential store.
  // It cannot grant access when the store is unavailable or raced.
  const committed=await commitCounter(storeKey(c),credential.id,credential.counter,result.authenticationInfo.newCounter)===true;if(committed)progress(c,'signed_verified');return committed;
 }});
 function checked(context,id){
  if(!isContext(context))deny('unverified context');
  const v=pending.get(id);
  if(!v||!match(context,v.challenge)||now()>=v.challenge.expiresAt)deny('unknown, expired or wrong account');
  return v;
 }
 async function submit(context,name,args){
  if(!isContext(context))deny('unverified context');
  for(const [id,v] of pending)if(now()>=v.challenge.expiresAt)pending.delete(id);
  if(pending.size>=limit)deny('review queue full');
  const c=await gate.begin(context,name,args);
  const credential=await getCredential(storeKey(c));
  if(!credential||typeof credential.id!=='string')deny('owner passkey not enrolled');
  const options=await generateAuthenticationOptions({rpID,challenge:Buffer.from(c.digest,'hex'),allowCredentials:[{id:credential.id,transports:credential.transports}],userVerification:'required',timeout:Math.max(1,c.expiresAt-now())});
  if(options.challenge!==challengeFor(c)||now()>=c.expiresAt)deny('challenge mismatch or expired');
  pending.set(c.id,{challenge:c,options:copy(options)});try{reviewProgress?.prepare(c);}catch{}
  return {id:c.id,status:'awaiting-operator-review',expiresAt:c.expiresAt};
 }
 function review(context,id){
  const {challenge:c,options}=checked(context,id);
  return copy({id:c.id,name:c.name,arguments:c.arguments,principal:c.principal,audience:c.audience,scopeFingerprint:c.scopeFingerprint,digest:c.digest,expiresAt:c.expiresAt,options,...(progressAvailable(c)?{progressAvailable:true}:{})});
 }
 async function decide(context,id,{decision,assertion}={}){
  const {challenge:c}=checked(context,id);
  if(!['approve','deny'].includes(decision))deny('explicit choice required');
  pending.delete(id); // claim before any awaits, even on failed verification
  progress(c,'decision_received');
  if(decision==='deny'){
   // Consume the underlying guard challenge without invoking its backend.
   try{await gate.execute(c.id,context,c.name,c.arguments,null)}catch{}
   progress(c,'denied');return {status:'denied',mutated:false};
  }
  try{
   const result=await gate.execute(c.id,context,c.name,c.arguments,assertion);
   progress(c,result?.status==='verified'?'verified':result?.status==='uncertain'?'uncertain':'unconfirmed');
   return {status:'executed',result};
  }catch(error){progress(c,'unconfirmed');throw error;}
 }
 // Trusted host lifecycle probe only; no authorization or reissue.
 function isPending(id){const v=pending.get(id);return !!v&&now()<v.challenge.expiresAt;}
 return Object.freeze({submit,review,decide,isPending});
}
