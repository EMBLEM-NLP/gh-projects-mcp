// Host-only, source-stage prototype. No connector registration, listener, permit,
// principal selection, enrollment or backend credentials. The existing bridges
// retain all authentication, independent preflight, signed review, and journal logic.
import {createApprovalDispatcher} from './approval-dispatcher.mjs';
const reject=m=>{throw Error('Fixed owner plan registry denied: '+m)};
function canonical(value,depth=0){
 if(depth>16)reject('invalid JSON action');
 if(value===null||typeof value==='boolean'||typeof value==='string'||typeof value==='number'&&Number.isFinite(value))return JSON.stringify(value);
 if(Array.isArray(value)){
  if(value.length>256||Reflect.ownKeys(value).length!==value.length+1)reject('invalid JSON array');
  return '['+Array.from({length:value.length},(_,i)=>{
   const d=Object.getOwnPropertyDescriptor(value,String(i));
   if(!d?.enumerable||!Object.hasOwn(d,'value'))reject('invalid JSON array element');
   return canonical(d.value,depth+1);
  }).join(',')+']';
 }
 if(!value||typeof value!=='object'||![Object.prototype,null].includes(Object.getPrototypeOf(value)))reject('invalid JSON object');
 const keys=Reflect.ownKeys(value);
 if(keys.length>64||keys.some(k=>typeof k!=='string'||['__proto__','constructor','prototype'].includes(k)))reject('invalid JSON keys');
 return '{'+keys.sort().map(k=>{
  const d=Object.getOwnPropertyDescriptor(value,k);
  if(!d.enumerable||!Object.hasOwn(d,'value'))reject('invalid JSON property');
  return JSON.stringify(k)+':'+canonical(d.value,depth+1);
 }).join(',')+'}';
}
function exact(args){
 if(!args||typeof args!=='object'||Array.isArray(args))reject('action object required');
 const s=canonical(args);
 if(Buffer.byteLength(s)>16384)reject('action too large');
 return s;
}
// Startup-only fixed tuples from trusted, already-audited bridge constructors.
// `expectedArguments` is host configuration, not a serializable selector or grant.
export function createFixedOwnerPlanRegistry({plans,origin,now=Date.now,maxTtlMs=180000,proposalQuarantine}={}){
 if(!Array.isArray(plans)||!plans.length||plans.length>40)reject('bounded fixed plans required');
 if(proposalQuarantine!==undefined&&![proposalQuarantine.state,proposalQuarantine.mark].every(f=>typeof f==='function'))reject('trusted quarantine store required');
 let requesting=false,deciding=false,started=false,decisionStarted=false,quarantined=false;
 const isQuarantined=async()=>{
  if(quarantined)return true;
  if(!proposalQuarantine)return false;
  try{if(await proposalQuarantine.state()!==false)quarantined=true;}catch{quarantined=true;}
  return quarantined;
 };
 const quarantine=async()=>{
  quarantined=true;
  // Durable marker is separate from the operation's claim/readback receipt.
  // This prototype never resets it; ambiguous store failure stays closed in memory.
  try{await proposalQuarantine.mark();}catch{}
 };
 const seen=new Set(),entries=[];
 for(const {entry,expectedArguments} of plans){
  const operation=entry?.operation,validator=entry?.validate,bridge=entry?.bridge;
  if(typeof operation!=='string'||!/^gh_[a-z_]+$/.test(operation)||typeof validator!=='function'||![bridge?.request,bridge?.review,bridge?.decide].every(v=>typeof v==='function'))reject('invalid audited entry');
  const validate=validator.bind(entry);
  const request=bridge.request.bind(bridge),decide=bridge.decide.bind(bridge);
  const boundBridge=Object.freeze({request:(...a)=>{started=true;return request(...a);},review:bridge.review.bind(bridge),decide:(...a)=>{decisionStarted=true;return decide(...a);},isPending:typeof bridge.isPending==='function'?bridge.isPending.bind(bridge):undefined});
  const fixed=exact(expectedArguments),key=operation+':'+fixed;
  if(seen.has(key))reject('ambiguous fixed action');
  seen.add(key);
  // Registration must independently agree with the fixed bridge's operation-specific
  // validator; no match based on an untrusted route hint or caller approval flag.
  if(exact(validate(operation,JSON.parse(fixed)))!==fixed)reject('validator normalization disagrees');
  entries.push(Object.freeze({operation,bridge:boundBridge,validate(name,args){
   if(name!==operation||exact(args)!==fixed)reject('fixed action mismatch');
   if(exact(validate(name,JSON.parse(fixed)))!==fixed)reject('validator changed');
   return JSON.parse(fixed);
  }}));
 }
 // Exactly one pending review across every registered route. The dispatcher also
 // serializes decisions, refuses stale review IDs, and retains ambiguous lifecycle.
 const dispatcher=createApprovalDispatcher({entries,origin,now,maxTtlMs,maxPending:1});
 if(!proposalQuarantine)return dispatcher;
 return Object.freeze({operations:dispatcher.operations,isQuarantined,
  review:dispatcher.review,
  async decide(...a){
   if(requesting||deciding)reject('another owner action in progress');
   deciding=true;decisionStarted=false;
   try{
    if(await isQuarantined())reject('ambiguous owner action; session quarantined');
    const result=await dispatcher.decide(...a);
    if(!['executed','denied'].includes(result?.status)){
     // The bridge has already handled the one-shot durable mutation claim
     // and independent readback. Preserve its uncertain receipt, but prohibit
     // any later action (even a distinct scope) until separately reconciled.
     await quarantine();
     if(result?.status!=='uncertain')reject('unrecognized decision acknowledgement; session quarantined');
    }
    return result;
   }catch(error){
    // Unknown/expired review is refused before a bridge decision starts.
    // Anything thrown after invocation cannot prove a safe terminal outcome.
    if(decisionStarted&&!quarantined)await quarantine();
    throw error;
   }finally{deciding=false;decisionStarted=false;}
  },
  async request(...a){
   if(requesting||deciding)reject('pending limit');
   requesting=true;started=false;
   try{
    if(await isQuarantined())reject('ambiguous owner action; session quarantined');
    return await dispatcher.request(...a);
   }catch(error){
    // A proposal may have become pending even if its receipt was lost.
    if(started&&!quarantined)await quarantine();
    throw error;
   }finally{requesting=false;started=false;}
  }});

}
