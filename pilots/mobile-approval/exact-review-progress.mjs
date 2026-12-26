// Optional owner-host observational store. Not an authorization or mutation
// ledger. Exact review UUID, authenticated context, bounded retention; never
// infer a terminal decision from a global diagnostic or another journal row.
const idRE=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const context=c=>typeof c?.principal==='string'&&c.principal.length>0&&typeof c?.audience==='string'&&c.audience.length>0;
const terminal=new Set(['verified','uncertain','denied','unconfirmed','expired']);
const transitions={
 prepared:['decision_received','expired'],
 decision_received:['signed_verified','denied','unconfirmed'],
 signed_verified:['journal_claimed','unconfirmed'],
 journal_claimed:['executing','readback','uncertain','unconfirmed'],
 executing:['readback','uncertain','unconfirmed'],
 readback:['verified','uncertain','unconfirmed']
};
export function createExactReviewProgress({now=Date.now,maxEntries=128,retentionMs=900000}={}){
 if(typeof now!=='function'||!Number.isSafeInteger(maxEntries)||maxEntries<1||maxEntries>256||!Number.isSafeInteger(retentionMs)||retentionMs<60000||retentionMs>3600000)throw Error('bounded review progress configuration required');
 const rows=new Map();
 const timestamp=()=>{const t=now();if(!Number.isSafeInteger(t)||t<0)throw Error('invalid review progress clock');return t;};
 const update=(r,stage,t)=>{r.stage=stage;r.sequence++;r.observedAt=Math.max(r.observedAt,t);};
 function sweep(t){
  for(const [id,r] of rows){
   if(r.stage==='prepared'&&t>=r.expiresAt)update(r,'expired',t);
   if(t>=Math.max(r.expiresAt,r.observedAt)+retentionMs)rows.delete(id);
  }
 }
 function matched(c,id){
  if(!context(c)||typeof id!=='string'||!idRE.test(id))return null;
  const r=rows.get(id);
  return r&&r.principal===c.principal&&r.audience===c.audience?r:null;
 }
 return Object.freeze({
  prepare(c){
   const t=timestamp();sweep(t);
   if(!context(c)||typeof c.id!=='string'||!idRE.test(c.id)||!Number.isSafeInteger(c.expiresAt)||c.expiresAt<=t||rows.has(c.id)||rows.size>=maxEntries)return false;
   rows.set(c.id,{id:c.id,principal:c.principal,audience:c.audience,stage:'prepared',sequence:1,observedAt:t,expiresAt:c.expiresAt});return true;
  },
  transition(c,stage){
   const t=timestamp();sweep(t);const r=matched(c,c?.id);
   if(!r||terminal.has(r.stage))return false;
   if(r.stage===stage)return true;
   if(!transitions[r.stage]?.includes(stage))return false;
   update(r,stage,t);return true;
  },
  get(c,id){
   const t=timestamp();sweep(t);const r=matched(c,id);
   if(!r)return null;
   return Object.freeze({id:r.id,stage:r.stage,sequence:r.sequence,observedAt:r.observedAt,expiresAt:r.expiresAt,terminal:terminal.has(r.stage)});
  }
 });
}
