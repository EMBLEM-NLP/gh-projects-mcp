import {test} from 'node:test';import assert from 'node:assert/strict';import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {createApprovalDispatcher} from './approval-dispatcher.mjs';
import {createStatusApprovalBridge} from './bridge-canary.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';

const origin='https://fixture.invalid',rpID='fixture.invalid',principal='owner-fixture',audience='canary-fixture',ctx={principal,audience};
function setup({expireDuringClaim=false}={}){
 const key=generateKeyPairSync('ed25519');let counter=0,time=1000;const ledger=new Map(),writes=[];
 const journal={state:async k=>ledger.get(k)??null,claim:async k=>{if(ledger.has(k))return false;ledger.set(k,'claimed');if(expireDuringClaim)time+=3000;return true;},finish:async(k,v)=>{if(ledger.get(k)!=='claimed')return false;ledger.set(k,v);return true;}};
 const config={origin,rpID,principal,audience,journal,now:()=>time,ttlMs:3000,
  authenticateCaller:async x=>x==='caller'?ctx:null,authenticateOperator:async x=>x==='owner'?ctx:null,
  getCredential:async()=>({id:'fixture',publicKey:key.publicKey,counter}),
  commitCounter:async(_c,id,old,next)=>{if(id!=='fixture'||old!==counter||next!==counter+1)return false;counter=next;return true;},
  generateAuthenticationOptions:async({challenge})=>({challenge:challenge.toString('base64url')}),
  verifyAuthenticationResponse:async({response,expectedChallenge,expectedOrigin,expectedRPID,credential})=>{
   const verified=response.challenge===expectedChallenge&&response.origin===expectedOrigin&&response.rpID===expectedRPID&&verify(null,Buffer.from(JSON.stringify([response.challenge,response.origin,response.rpID,response.counter])),credential.publicKey,Buffer.from(response.signature,'base64url'));
   return{verified,authenticationInfo:{userVerified:verified,newCounter:response.counter}};
  }};
 async function signed(d,id){const {options}=await d.review('owner',id);const c=counter+1;return{id:'fixture',type:'public-key',challenge:options.challenge,origin,rpID,counter:c,signature:sign(null,Buffer.from(JSON.stringify([options.challenge,origin,rpID,c])),key.privateKey).toString('base64url')};}
 const target={owner:'FIXTURE',projectId:'PVT_STATUS',itemId:'PVTI_STATUS',fieldId:'PVTF_STATUS',from:'TODO',to:'IN_PROGRESS'};
 const args={projectId:target.projectId,itemId:target.itemId,fieldId:target.fieldId,valueType:'single_select',value:target.to};let current=target.from;
 const status=createStatusApprovalBridge({...config,target,readCurrent:async()=>({owner:target.owner,projectId:target.projectId,itemId:target.itemId,fieldId:target.fieldId,valueType:'single_select',optionIds:[target.from,target.to],value:current}),writeOnce:async(n,a)=>{assert.deepEqual(a,args);writes.push(n);current=a.value;return{ok:true,itemId:target.itemId};}});
 const dargs={owner:'FIXTURE',number:42,title:'Disposable',body:'fixture'};let created=false;
 const plan={operation:'gh_project_item_create',intentKey:'a'.repeat(64),display:{owner:'FIXTURE'},validate(n,a){if(n!==this.operation||JSON.stringify(a)!==JSON.stringify(dargs))throw Error('exact required');return dargs;},read:async()=>({before:!created,after:created,fingerprint:'fixture-draft',createdItemId:created?'PVTI_CREATED':null})};
 const planned=createPlannedApprovalBridge({...config,plan,writeOnce:async n=>{writes.push(n);created=true;return{ok:false};}});
 function create(entries){return createApprovalDispatcher({origin,now:config.now,maxPending:1,entries:entries??[{operation:'gh_project_item_edit',validate:(n,a)=>{if(n!=='gh_project_item_edit'||JSON.stringify(a)!==JSON.stringify(args))throw Error('scope');return args;},bridge:status},{operation:plan.operation,validate:(n,a)=>plan.validate(n,a),bridge:planned}]});}
 return{d:create(),create,args,dargs,signed,writes,ledger,advance:()=>{time+=3000;}};
}
test('unauthorized decision does not free an exact pending slot; consumed invalid assertion does, without automatic reissue',async()=>{
 const s=setup(),d=s.d,op='gh_project_item_edit';let r=await d.request('caller',op,s.args);
 const expiredAssertion=await s.signed(d,r.id);
 assert.equal((await d.decide('owner',r.id,{decision:'deny'})).status,'denied');
 r=await d.request('caller',op,s.args);
 await assert.rejects(d.decide('stranger',r.id,{decision:'approve',assertion:expiredAssertion}));
 await assert.rejects(d.request('caller',op,s.args),/pending limit/);
 assert.equal((await d.review('owner',r.id)).id,r.id);
 await assert.rejects(d.decide('owner',r.id,{decision:'approve',assertion:expiredAssertion}));
 assert.equal(s.writes.length,0);assert.equal(s.ledger.size,0);
 // No time advance, no external retry; owner explicitly requests a fresh review.
 const next=await d.request('caller',op,s.args);assert.notEqual(next.id,r.id);
 assert.equal((await d.decide('owner',next.id,{decision:'approve',assertion:await s.signed(d,next.id)})).status,'executed');
 assert.deepEqual(s.writes,[op]);assert.deepEqual([...s.ledger.values()],['verified']);
 await assert.rejects(d.request('caller',op,s.args));assert.equal(s.writes.length,1);
});
test('planned bridge failure releases only consumed route; uncertain journal still blocks repeat',async()=>{
 const s=setup(),d=s.d,op='gh_project_item_create';let r=await d.request('caller',op,s.dargs);
 const old=await s.signed(d,r.id);assert.equal((await d.decide('owner',r.id,{decision:'deny'})).status,'denied');
 r=await d.request('caller',op,s.dargs);await assert.rejects(d.decide('owner',r.id,{decision:'invalid'}));
 await assert.rejects(d.request('caller',op,s.dargs),/pending limit/);
 await assert.rejects(d.decide('owner',r.id,{decision:'approve',assertion:old}));
 assert.equal(s.writes.length,0);
 const fresh=await d.request('caller',op,s.dargs);
 assert.equal((await d.decide('owner',fresh.id,{decision:'approve',assertion:await s.signed(d,fresh.id)})).status,'uncertain');
 assert.deepEqual(s.writes,[op]);assert.deepEqual([...s.ledger.values()],['uncertain']);
 await assert.rejects(d.request('caller',op,s.dargs));assert.equal(s.writes.length,1);
});
test('new proposal is blocked throughout active decision even when old review expiry passes',async()=>{
 let time=1000,count=0,release;const wait=new Promise(r=>release=r);const route='fixture_review_0001';
 const bridge={request:async()=>{count++;const id=route+count;return{id,status:'awaiting-operator-review',expiresAt:time+100,approvalUrl:origin+'/approval/'+id,mutated:false};},review:async()=>({}),decide:async()=>{await wait;return{status:'executed'};}};
 const d=createApprovalDispatcher({origin,now:()=>time,maxPending:1,entries:[{operation:'gh_project_item_edit',validate:(_n,a)=>a,bridge}]});
 const r=await d.request('caller','gh_project_item_edit',{});const decision=d.decide('owner',r.id,{decision:'approve'});
 try{time+=100;await assert.rejects(d.request('caller','gh_project_item_edit',{}),/decision is in progress/);assert.equal(count,1);}finally{release();}
 assert.equal((await decision).status,'executed');
 await d.request('caller','gh_project_item_edit',{});assert.equal(count,2);
});
test('missing or failing trusted lifecycle probe retains route fail-closed until expiry',async()=>{
 for(const isPending of [undefined,()=>{throw Error('unavailable');}]){
  let time=1000,count=0;
  const bridge={isPending,request:async()=>{count++;const id='fixture_review_000'+count;return{id,status:'awaiting-operator-review',expiresAt:time+100,approvalUrl:origin+'/approval/'+id,mutated:false};},review:async()=>({}),decide:async()=>{throw Error('ambiguous failure');}};
  const d=createApprovalDispatcher({origin,now:()=>time,maxPending:1,entries:[{operation:'gh_project_item_edit',validate:(_n,a)=>a,bridge}]});
  const r=await d.request('caller','gh_project_item_edit',{});await assert.rejects(d.decide('owner',r.id,{decision:'approve'}));
  await assert.rejects(d.request('caller','gh_project_item_edit',{}),/pending limit/);assert.equal(count,1);
  time+=100;await d.request('caller','gh_project_item_edit',{});assert.equal(count,2);
 }
});

test('generic planned bridge expiry during durable claim consumes intent with zero writes',async()=>{
 const s=setup({expireDuringClaim:true}),d=s.d,op='gh_project_item_create';
 const r=await d.request('caller',op,s.dargs);
 assert.equal((await d.decide('owner',r.id,{decision:'approve',assertion:await s.signed(d,r.id)})).status,'uncertain');
 assert.equal(s.writes.length,0);assert.deepEqual([...s.ledger.values()],['uncertain']);
 await assert.rejects(d.request('caller',op,s.dargs));
 assert.equal(s.writes.length,0);
});
