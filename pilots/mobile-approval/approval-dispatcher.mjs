// Trusted host registry. Only pre-configured canaries may create review routes.
// Bridges retain their existing exact intent keys, credential store and journal.
const reject=m=>{throw Error('Approval dispatcher denied: '+m)};
const validId=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{16,128}$/.test(s);
export function createApprovalDispatcher({entries,origin,now=Date.now,maxPending=32,maxTtlMs=180000}={}){
 const u=new URL(origin);
 if(u.protocol!=='https:'||u.origin!==origin||!Array.isArray(entries)||!entries.length||entries.length>40||!Number.isSafeInteger(maxPending)||maxPending<1||!Number.isSafeInteger(maxTtlMs)||maxTtlMs<1||maxTtlMs>180000)reject('invalid host configuration');
 const routes=new Map(),byOperation=new Map();let inflight=0,deciding=false;
 for(const {operation,validate,bridge} of entries){
  if(typeof operation!=='string'||!/^gh_[a-z_]+$/.test(operation)||typeof validate!=='function'||![bridge?.request,bridge?.review,bridge?.decide].every(f=>typeof f==='function'))reject('invalid entry');
  const group=byOperation.get(operation)??[];group.push(Object.freeze({validate,bridge}));byOperation.set(operation,group);
 }
 function sweep(){for(const [id,r] of routes)if(now()>=r.expires)routes.delete(id);}
 function route(id){sweep();if(!validId(id)||!routes.has(id))reject('review unavailable');return routes.get(id);}
 return Object.freeze({
  operations:Object.freeze([...byOperation.keys()]),
  async request(session,name,args){
   if(deciding)reject('another operator decision is in progress');
   sweep();if(routes.size+inflight>=maxPending)reject('pending limit');
   const matches=[];
   for(const e of byOperation.get(name)??[]){try{const exact=e.validate(name,structuredClone(args));if(exact&&typeof exact==='object'&&!Array.isArray(exact))matches.push({e,exact:structuredClone(exact)});}catch{}}
   if(matches.length!==1)reject('unregistered or ambiguous exact action');
   const {e,exact}=matches[0];inflight++;
   try{
    const r=await e.bridge.request(session,name,exact);
    sweep();const expires=typeof r?.expiresAt==='string'?Date.parse(r.expiresAt):r?.expiresAt;
    if(r?.status!=='awaiting-operator-review'||r.mutated!==false||!validId(r.id)||!Number.isFinite(expires)||expires<=now()||expires-now()>maxTtlMs||r.approvalUrl!==origin+'/approval/'+r.id||routes.has(r.id))reject('malformed or conflicting review');
    routes.set(r.id,{bridge:e.bridge,expires});
    return r;
   }finally{inflight--;}
  },
  async review(session,id){return route(id).bridge.review(session,id);},
  async decide(session,id,value){
   if(deciding)reject('another operator decision is in progress');
   const record=route(id);deciding=true;
   try{
    // The bridge authenticates the operator and atomically consumes approval.
    // Serial decisions prevent two independent before-state checks overlapping.
    const result=await record.bridge.decide(session,id,value);
    if(routes.get(id)===record)routes.delete(id);
    return result;
   }catch(error){
    // Retire only a consumed review, never automatically reissue it. Unknown
    // lifecycle or unauthenticated/invalid choice remains locked until expiry.
    try{if(record.bridge.isPending?.(id)===false&&routes.get(id)===record)routes.delete(id);}catch{}
    throw error;
   }finally{deciding=false;}
  }
 });
}
