import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createExactWriteGate} from '../lib/exact-write-gate.mjs';
const actor={principal:'fixture-user',audience:'fixture-app'};
const args={projectId:'PVT-fixture',itemId:'PVTI-fixture',fieldId:'PVTSSF-fixture',valueType:'single_select',value:'in-progress'};
const tool='gh_project_item_edit';
const fixture=(options={})=>{
 let time=1000, count=0, fingerprint='verified-owner/project/item/field';
 // This key and signed receipt exist only in fake-data test code; the real
 // host verifier has not been integrated. Never accept this format from MCP.
 const sign=(c,decision='approve')=>({decision,signature:createHmac('sha256','fixture-only-secret').update(c.digest+':'+decision).digest('hex')});
 const gate=createExactWriteGate({now:()=>time,ttlMs:100,maxPending:2,
  resolveScope:async()=>({allowed:true,fingerprint}),
  verifyDecision:async(r,c)=>r?.decision==='approve'&&r.signature===sign(c).signature,
  invoke:async()=>{count++;if(options.lostAck)throw Error('fake acknowledgement lost');return {ok:true,synthetic:true};}});
 return {gate,sign,count:()=>count,advance:()=>{time+=101;},changeScope:()=>{fingerprint='changed'},begin:()=>gate.begin(actor,tool,args),execute:(c,r,ctx=actor,name=tool,a=args)=>gate.execute(c.id,ctx,name,a,r)};
};
test('missing trusted host callbacks refuse startup',()=>assert.throws(()=>createExactWriteGate(),/trusted host/));
test('all locked or candidate writes denied before scope or dispatch',async()=>{const f=fixture();for(const name of ['gh_project_delete','gh_project_create','gh_subissue_link']) await assert.rejects(f.gate.begin(actor,name,args),/locked/);assert.equal(f.count(),0)});
test('missing receipt denies and consumes challenge',async()=>{const f=fixture(),c=await f.begin();await assert.rejects(f.execute(c,null),/missing/);await assert.rejects(f.execute(c,f.sign(c)),/consumed/);assert.equal(f.count(),0)});
test('denial cannot mutate',async()=>{const f=fixture(),c=await f.begin();await assert.rejects(f.execute(c,f.sign(c,'deny')),/not verified/);assert.equal(f.count(),0)});
test('untrusted boolean or forged signature cannot mutate',async()=>{const f=fixture();for(const r of [true,{decision:'approve',signature:'bogus'}]){const c=await f.begin();await assert.rejects(f.execute(c,r),/not verified/)}assert.equal(f.count(),0)});
test('approved exact action applies once; replay fails',async()=>{const f=fixture(),c=await f.begin();assert.deepEqual(await f.execute(c,f.sign(c)),{ok:true,synthetic:true});await assert.rejects(f.execute(c,f.sign(c)),/consumed/);assert.equal(f.count(),1)});
test('other principal, audience, item, value or operation rejects',async()=>{const f=fixture();for(const [ctx,name,a] of [[{...actor,principal:'other'},tool,args],[{...actor,audience:'other'},tool,args],[actor,tool,{...args,itemId:'other'}],[actor,tool,{...args,value:'other'}],[actor,'gh_project_item_move',args]]){const c=await f.begin();await assert.rejects(f.execute(c,f.sign(c),ctx,name,a));}assert.equal(f.count(),0)});
test('expired challenge rejects',async()=>{const f=fixture(),c=await f.begin();f.advance();await assert.rejects(f.execute(c,f.sign(c)),/expired/);assert.equal(f.count(),0)});
test('changed scope after approval rejects',async()=>{const f=fixture(),c=await f.begin();f.changeScope();await assert.rejects(f.execute(c,f.sign(c)),/scope changed/);assert.equal(f.count(),0)});
test('different challenge or restarted registry rejects old receipt',async()=>{const f=fixture(),c=await f.begin(),g=fixture(),d=await g.begin();await assert.rejects(g.execute(c,f.sign(c)),/unknown/);await assert.rejects(g.execute(d,f.sign(c)),/not verified/);assert.equal(g.count(),0)});
test('concurrent replay invokes fake backend only once',async()=>{const f=fixture(),c=await f.begin(),r=f.sign(c);const settled=await Promise.allSettled([f.execute(c,r),f.execute(c,r)]);assert.equal(settled.filter(x=>x.status==='fulfilled').length,1);assert.equal(f.count(),1)});
test('lost acknowledgement cannot replay',async()=>{const f=fixture({lostAck:true}),c=await f.begin(),r=f.sign(c);await assert.rejects(f.execute(c,r),/acknowledgement lost/);await assert.rejects(f.execute(c,r),/consumed/);assert.equal(f.count(),1)});
test('capacity limit and expiry cleanup',async()=>{const f=fixture();await f.begin();await f.begin();await assert.rejects(f.begin(),/capacity/);f.advance();await f.begin();assert.equal(f.count(),0)});

test('each of seven existing routine operations needs exact grant; deny, allow once, replay denied',async()=>{
 const byName={gh_project_draft_edit:{itemId:'fixture-item',title:'fixture'},gh_project_item_add:{owner:'fixture',number:1,url:'https://github.com/fixture/repo/issues/1'},gh_project_item_create:{owner:'fixture',number:1,title:'fixture'},gh_project_item_edit:args,gh_project_item_move:{projectId:'fixture-project',itemId:'fixture-item'},gh_project_view_create:{owner:'fixture',number:1,views:[{name:'Fixture view',layout:'board'}]},gh_project_view_edit:{owner:'fixture',number:1,viewName:'Fixture view',name:'Renamed fixture'}};
 for(const [name,a] of Object.entries(byName)){
  const f=fixture();let c=await f.gate.begin(actor,name,a);
  await assert.rejects(f.gate.execute(c.id,actor,name,a,f.sign(c,'deny')),/not verified/);assert.equal(f.count(),0,name);
  c=await f.gate.begin(actor,name,a);const r=f.sign(c);await f.gate.execute(c.id,actor,name,a,r);assert.equal(f.count(),1,name);
  await assert.rejects(f.gate.execute(c.id,actor,name,a,r),/consumed/);assert.equal(f.count(),1,name);
 }
});
