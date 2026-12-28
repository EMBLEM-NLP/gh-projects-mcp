import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {createExactWriteGate} from '../lib/exact-write-gate.mjs';
import {createOperatorDecisionVerifier,operatorDecisionBytes} from '../lib/operator-decision-verifier.mjs';

const user={principal:'fixture',audience:'app'};
const op='gh_project_item_edit';
const args={projectId:'P',itemId:'I',fieldId:'F',valueType:'single_select',value:'B'};
function fixture(opts={}){
 let sends=0;
 const g=createExactWriteGate({now:()=>10,ttlMs:100,
  resolveScope:()=>({allowed:true,fingerprint:'scope'}),
  verifyDecision:()=>true,...opts,invoke:()=>{sends++;}});
 return {begin:(who=user,a=args)=>g.begin(who,op,a),
   decide:(c,who=user)=>g.execute(c.id,who,op,args,{}),sends:()=>sends};
}
for(const [label,bad] of Object.entries({
 inherited:Object.create(user),negative:{...user,identityVerified:false},
 blank:{...user,principal:' '},invisible:{...user,audience:'app\u200d'},
 proxy:new Proxy(user,{}),control:{...user,principal:'fixture\n'}
}))test('deny caller '+label+' at issue and consume',async()=>{
 const f=fixture();
 await assert.rejects(f.begin(bad),/context/);
 const c=await f.begin();
 await assert.rejects(f.decide(c,bad),/context/);
 await assert.rejects(f.decide(c),/consumed/);
 assert.equal(f.sends(),0);
});
test('no identity or scope accessor invoked',async()=>{
 let hits=0;
 for(const k of ['principal','audience','identityVerified']){
  await assert.rejects(fixture().begin({...user,get [k](){hits++;return true;}}));
 }
 for(const k of ['allowed','fingerprint']){
  await assert.rejects(fixture({resolveScope:()=>({allowed:true,fingerprint:'x',get [k](){hits++;return 'x';}})}).begin());
 }
 assert.equal(hits,0);
});
test('normalization cannot rebind the caller and scope cannot mutate the envelope',async()=>{
 const ctx={...user,other:'extra'};
 const f=fixture({resolveScope:a=>{
  assert(Object.isFrozen(a));assert(Object.isFrozen(a.arguments));
  assert.throws(()=>{a.principal='foreign';});
  return {allowed:true,fingerprint:'scope'};
 }});
 const c=await f.begin(ctx,{...args,get value(){ctx.principal='foreign';return 'B';}});
 assert.equal(c.principal,user.principal);
 await assert.rejects(f.decide(c,ctx),/changed action/);
 assert.equal(f.sends(),0);
});
for(const stage of ['resolveScope','verifyDecision'])test('hold capacity during '+stage,async()=>{
 let unblock;
 const stalled=new Promise(resolve=>{unblock=resolve;});
 const f=fixture({maxPending:1,[stage]:()=>stalled});
 const active=stage==='resolveScope'?f.begin():f.decide(await f.begin());
 await assert.rejects(f.begin(),/capacity/);
 unblock(stage==='resolveScope'?{allowed:true,fingerprint:'scope'}:false);
 if(stage==='resolveScope')await active;else await assert.rejects(active);
 assert.equal(f.sends(),0);
});
test('observed backwards clock cannot recover into a send',async()=>{
 let t=10;
 const f=fixture({now:()=>t,verifyDecision:()=>{t=9;return true;}});
 const c=await f.begin();
 await assert.rejects(f.decide(c),/invalid time/);
 t=11;
 await assert.rejects(f.begin(),/invalid time/);
 assert.equal(f.sends(),0);
});
test('unsafe challenge expiry rejected',async()=>{
 await assert.rejects(fixture({now:()=>Number.MAX_SAFE_INTEGER-1}).begin(),/expiry/);
});

// Disposable in-memory test material only. No production issuer or enrollment.
const keys=generateKeyPairSync('ed25519');
const trustedKeys=[{keyId:'demo',publicKey:keys.publicKey.export({format:'pem',type:'spki'}),...user}];
const c={id:'challenge',instance:'instance',digest:'a'.repeat(64),...user,issuedAt:10,expiresAt:100};
function fixtureReceipt(decision){
 const r={version:1,keyId:'demo',decision,challengeId:c.id,instance:c.instance,
  digest:c.digest,...user,decidedAt:15,expiresAt:c.expiresAt};
 return {...r,signature:sign(null,operatorDecisionBytes(r),keys.privateKey).toString('base64url')};
}
test('clock cannot substitute a signed denial between validation and verification',()=>{
 const signed=fixtureReceipt('deny');
 const r={...signed,decision:'approve'};
 const verify=createOperatorDecisionVerifier({trustedKeys,now:()=>{r.decision='deny';return 20;}});
 assert.equal(verify(r,c),false);
});
test('strict receipt snapshot rejects hidden/symbol/accessor fields without reading them',()=>{
 const r=fixtureReceipt('approve');
 const verify=createOperatorDecisionVerifier({trustedKeys,now:()=>20});
 assert.equal(verify(r,c),true);
 let hits=0;
 for(const v of [Object.defineProperty({...r},'extra',{value:1}),{...r,[Symbol()]:true},
  {...r,get digest(){hits++;return c.digest;}},new Proxy(r,{})])assert.equal(verify(v,c),false);
 assert.equal(hits,0);
 for(const issuedAt of [undefined,-1,null,NaN,0.1])assert.equal(verify(r,{...c,issuedAt}),false);
});
