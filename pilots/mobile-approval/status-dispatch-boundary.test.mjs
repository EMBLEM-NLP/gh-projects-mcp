import {createPublicKey,generateKeyPairSync} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createStatusApprovalBridge} from './bridge-canary.mjs';
import {createFixedStatusWriter} from './fixed-status-writer.mjs';
const target={owner:'fixture',projectId:'P',itemId:'I',fieldId:'F',from:'A',to:'B'};
const op='gh_project_item_edit';
const args={projectId:'P',itemId:'I',fieldId:'F',valueType:'single_select',value:'B'};
const caller={principal:'fixture-user',audience:'fixture-host'};
const read=value=>({...target,valueType:'single_select',optionIds:['A','B'],value});
function setup(fault,testKey){
 let t=100,reads=0,calls=0,counter=0,state=null,lookups=0,claimedReads=0;
 const journal={
  async state(){
   if(state==='claimed'&&++claimedReads===3&&fault==='expireFinal')t=200;
   return state;
  },
  async claim(){if(state!==null)return false;state='claimed';return true;},
  async finish(k,result){if(state!=='claimed')return false;if(fault!=='lostFinish')state=result;return true;}
 };
 function send(){
  calls++;
  const ack={data:{updateProjectV2ItemFieldValue:{projectV2Item:{id:'I'}}}};
  if(fault==='badErrors')ack.errors={};
  if(fault==='deferred')return Promise.resolve(ack);
  return ack;
 }
 const backend={gql:send};
 const fixed=createFixedStatusWriter({target,journal,backend,readCurrent:async()=>{
  if(fault==='revoked')state='uncertain';
  return read('A');
 }});
 if(fault==='swap')backend.gql=()=>{throw Error('unexpected late replacement');};
 const progress={prepare(){if(fault==='observer')return Promise.reject(Error('offline'));},
  get(){if(fault==='observer')return Promise.resolve({});},
  transition(c,stage){
   if(fault==='observer')return Promise.reject(Error('offline'));
   if(fault==='progressExpiry'&&stage==='executing')t=200;
   if(fault==='rollback'&&stage==='signed_verified')t=99;
  }};
 const b=createStatusApprovalBridge({
  ...caller,origin:'https://fixture.invalid',rpID:'fixture.invalid',now:()=>{if(t===null)throw Error("unavailable");return t;},ttlMs:100,
  target,journal,reviewProgress:progress,
  authenticateCaller:()=>fault==='unverified'?{...caller,identityVerified:false}:caller,
  authenticateOperator:()=>fault==='operator'?Object.create(caller):caller,
  getCredential:async()=>{
   lookups++;
   if(lookups===2&&fault==='lookupExpiry')t=200;
   return {publicKey:testKey?testKey(lookups):new Uint8Array([lookups===2&&fault==='keyChange'?2:1]),id:lookups===2&&fault==='replaced'?'other':'fixture',counter:2};
  },
  generateAuthenticationOptions:({challenge})=>({challenge:challenge.toString('base64url')}),
  verifyAuthenticationResponse:async()=>{
   if(fault==='verifyExpiry')t=200;
   return {verified:true,authenticationInfo:{userVerified:true,credentialID:fault==='wrongCredential'?'other':'fixture',
    newCounter:fault==='counter'?2:3}};
  },
  commitCounter:async()=>{counter++;if(fault==='counterExpiry')t=200;return true;},
  readCurrent:async()=>{reads++;return read(reads>2?'B':'A');},
  writeOnce:async(...a)=>{
   if(fault==='missingId'||fault==='foreignId'||fault==='extra'){
    calls++;
    return fault==='missingId'?{ok:true}:fault==='foreignId'?{ok:true,itemId:'foreign'}:{ok:true,itemId:'I',errors:true};
   }
   return fixed(...a);
  }
 });
 return {b,request:()=>b.request(null,op,args),decide:id=>b.decide(null,id,{decision:'approve',
  assertion:{type:'public-key',id:fault==='replaced'?'other':'fixture',rawId:fault==='raw'?'different':undefined}}),
  advance:v=>{t=v;},stats:()=>({calls,counter,state})};
}
test('explicitly unverified caller or inherited operator blocked',async()=>{
 const f=setup('unverified');await assert.rejects(f.request());
 const g=setup('operator');await assert.rejects(g.decide((await g.request()).id));
 for(const v of [f,g])assert.deepEqual(v.stats(),{calls:0,counter:0,state:null});
});
for(const fault of ['keyChange','wrongCredential','raw','replaced','counter','lookupExpiry','verifyExpiry','counterExpiry','rollback']){
 test(fault+' consumes review before dispatch',async()=>{
  const f=setup(fault),{id}=await f.request();
  await assert.rejects(f.decide(id));
  await assert.rejects(f.decide(id));
  assert.deepEqual(f.stats(),{calls:0,counter:['counterExpiry','rollback'].includes(fault)?1:0,state:null});
 });
}
test('expiry observed by lifecycle probe remains terminal after rollback',async()=>{
 const f=setup(),{id}=await f.request();
 f.advance(200);assert.equal(f.b.isPending(id),false);
 f.advance(101);await assert.rejects(f.decide(id));
 assert.equal(f.stats().calls,0);
});
for(const fault of ['progressExpiry','revoked','expireFinal','badErrors','deferred','foreignId','missingId','extra','lostFinish']){
 test(fault+' does not claim success even with matching readback',async()=>{
  const f=setup(fault),{id}=await f.request();
  const r=await f.decide(id);
  assert.deepEqual(r,{status:'uncertain',readback:'B',retryAllowed:false});
  await assert.rejects(f.request());await assert.rejects(f.decide(id));
  assert.deepEqual(f.stats(),{calls:['progressExpiry','revoked','expireFinal'].includes(fault)?0:1,counter:1,
   state:fault==='lostFinish'?'claimed':'uncertain'});
 });
}
for(const fault of ['observer','swap'])test(fault+' does not replace backend or infer asynchronous progress',async()=>{
 const f=setup(fault),{id}=await f.request();
 const review=await f.b.review(null,id);
 assert(!Object.hasOwn(review,'reviewKey'));
 assert.equal(review.progressAvailable,undefined);
 assert.equal((await f.decide(id)).status,'executed');
 assert.deepEqual(f.stats(),{calls:1,counter:1,state:'verified'});
});

test('thrown clock during review permanently stops the workflow',async()=>{
 const f=setup(),{id}=await f.request();
 f.advance(null);await assert.rejects(f.b.review(null,id));
 f.advance(101);await assert.rejects(f.decide(id));
 assert.equal(f.stats().calls,0);
});
test('expired outstanding credential setups retain capacity until settlement',async()=>{
 let t=0,count=0,release;
 const pending=new Promise(resolve=>{release=resolve;});
 const bridge=createStatusApprovalBridge({...caller,origin:'https://fixture.invalid',rpID:'fixture.invalid',target,
  journal:{state:()=>null,claim:()=>false,finish:()=>false},authenticateCaller:()=>caller,authenticateOperator:()=>caller,
  readCurrent:()=>read('A'),writeOnce:()=>assert.fail(),getCredential:()=>{count++;return pending;},
  commitCounter:()=>false,verifyAuthenticationResponse:()=>false,generateAuthenticationOptions:()=>assert.fail(),
  now:()=>t,ttlMs:1});
 const ask=()=>bridge.request(null,op,args);
 const started=Promise.allSettled(Array.from({length:128},ask));
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(count,128);
 t=2;
 const overflow=assert.rejects(ask(),/queue full/);
 await new Promise(resolve=>setImmediate(resolve));
 release(null);
 await overflow;
 assert.equal(count,128);
 assert((await started).every(r=>r.status==='rejected'));
});

// Separate wrappers model fixture providers which reload the public key.
for(const kind of ['equivalent','different','shadowed'])test('public wrapper '+kind,async()=>{
 const first=generateKeyPairSync('ed25519').publicKey;
 const second=generateKeyPairSync('ed25519').publicKey;
 let touched=false;
 const f=setup('wrapper',n=>{
  const value=n===1||kind==='equivalent'?first:second;
  const k=createPublicKey({key:value.export({format:'der',type:'spki'}),format:'der',type:'spki'});
  if(kind==='shadowed')Object.defineProperty(k,'equals',{value:()=>{touched=true;return true;}});
  return k;
 });
 const {id}=await f.request();
 if(kind==='equivalent'){
  assert.equal((await f.decide(id)).status,'executed');
  assert.equal(f.stats().calls,1);
 }else{
  await assert.rejects(f.decide(id));
  assert.deepEqual(f.stats(),{calls:0,counter:0,state:null});
 }
 assert.equal(touched,false);
});
