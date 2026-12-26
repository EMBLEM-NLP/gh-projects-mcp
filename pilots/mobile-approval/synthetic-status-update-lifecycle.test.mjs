import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openCanaryJournal} from './canary-journal.mjs';
import {assertApprovalDeadline,mintApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {prepareSyntheticStatusUpdate,statusSnapshotDigest,claimSyntheticStatusDeadline,requestSyntheticStatusReview,CREATE_STATUS_UPDATE,EDIT_STATUS_UPDATE} from './swarm-fixtures/status-update-exact.mjs';
const C='gh_status_update_create',E='gh_status_update_edit',P='PVT_FIXTURE_P',R='R_FIXTURE_R',S='PSU_FIXTURE_NEW',sha='a'.repeat(64),original='Disposable qualification status update',revised=original+' revised',ts='2026-12-26T00:00:00Z',later='2026-12-26T00:00:01Z';
const row=(id,body,creator='fixture-owner',status='ON_TRACK')=>({id,project:{id:P},creator:{login:creator},body,status,startDate:null,targetDate:null,createdAt:ts,updatedAt:ts});
const args=op=>op===C?{projectId:P,status:'ON_TRACK',body:original}:{statusUpdateId:S,body:revised};
function inventory(){
 const state={synthetic:true,complete:true,workflowScopeVerified:true,project:{id:P,owner:'SYNTHETIC',number:1,visibility:'PRIVATE',closed:false,title:'fixture'},repository:{id:R,owner:'SYNTHETIC',visibility:'PRIVATE'},items:[{id:'PVTI_FIXTURE_A',projectFieldValues:{},fieldValuesPage:{total:0,hasNextPage:false,nextCursor:null}},{id:'PVTI_FIXTURE_B',projectFieldValues:{},fieldValuesPage:{total:0,hasNextPage:false,nextCursor:null}}],fields:[{id:'PVTF_FIXTURE_IMPL',name:'Implemented',dataType:'DATE',isIssueField:false},{id:'PVTF_FIXTURE_COMP',name:'Completed',dataType:'DATE',isIssueField:false}],views:[{id:'PVTV_FIXTURE_A',name:'Control'}],workflows:[{id:'PVW_FIXTURE',enabled:false}],repositoryRecords:[{id:'I_FIXTURE',title:'Control'}],statusUpdates:[row('PSU_FIXTURE_CONTROL','Existing control','other-fixture','AT_RISK')],access:[{id:'U_FIXTURE',role:'ADMIN'}],repositories:[{id:R}],teams:[],labels:[{id:'L_FIXTURE',name:'Control'}]};
 state.inventoryPages={};for(const [key,v] of Object.entries(state))if(Array.isArray(v))state.inventoryPages[key]={total:v.length,hasNextPage:false,nextCursor:null};return state;
}
async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'status-update-synthetic-'));let journal=openCanaryJournal(dir);
 t.after(()=>{journal.close();rmSync(dir,{recursive:true,force:true});});
 let inv=inventory(),wall=1000,mono=0,calls=0,mode='ok',faultStart=0,createKey,receiptGood=true,clockFault=null,preparedIntent=null;
 const read=async()=>{if(mode==='beforeDrift')return {...structuredClone(inv),items:[...inv.items].reverse()};return structuredClone(inv);};
 const readStatusById=async id=>(mode==='lookupMismatch'&&calls>faultStart||mode==='editPreconditionDrift')?row(id,'Wrong independent read'):structuredClone(inv.statusUpdates.find(r=>r.id===id));
 async function prepare(op,overrides={}){
  const scope={operation:op,owner:'SYNTHETIC',number:1,projectId:P,repositoryId:R,actorLogin:'fixture-owner',baselineDigest:statusSnapshotDigest(inv),auditId:sha,auditExpiresAt:wall+600000,...(op===E?{statusUpdateId:S,createIntentKey:createKey,createReceiptSha256:sha}:{}),...overrides.scope};
  const backend={syntheticOnly:true,async prepareDispatch(doc,flags,deadline){
   assertApprovalDeadline(deadline);assert.equal(doc,op===C?CREATE_STATUS_UPDATE:EDIT_STATUS_UPDATE);
   assert.deepEqual(flags,op===C?['-f','project='+P,'-f','body='+original]:['-f','update='+S,'-f','body='+revised]);
   if(mode==='lateDispatch'){wall+=180001;mono+=180001;assertApprovalDeadline(deadline);}
   if(mode==='clockClaimRevoked')clockFault=()=>journal.finish(preparedIntent,'uncertain');
  },simulateDispatch(_doc,_flags){
   calls++;
   if(op===C){inv.statusUpdates.unshift(row(S,original));inv.inventoryPages.statusUpdates.total++;}
   else Object.assign(inv.statusUpdates.find(x=>x.id===S),{body:revised,updatedAt:later});
   const r=structuredClone(inv.statusUpdates.find(x=>x.id===S));
   if(mode==='lost')throw Error('ACK lost');
   if(mode==='collateral')inv.items[1].projectFieldValues={unexpected:true};
   if(mode==='peerDrift')inv.statusUpdates.find(x=>x.id==='PSU_FIXTURE_CONTROL').body='Changed';
   if(mode==='permissionDrift')inv.access[0].role='READ';
   if(mode==='workflowDrift')inv.workflows[0].enabled=true;
   if(mode==='dateDrift')inv.statusUpdates.find(x=>x.id===S).startDate='2026-12-26';
   if(mode==='incomplete')inv.inventoryPages.statusUpdates.hasNextPage=true;
   if(mode==='wrongOwner')r.project.id='PVT_FIXTURE_OTHER';
   if(mode==='wrongId')r.id='PSU_FIXTURE_WRONG';
   if(mode==='expireAck'){wall+=180001;mono+=180001;}
   if(mode==='clockRollback')wall--;
   return {data:{[op===C?'createProjectV2StatusUpdate':'updateProjectV2StatusUpdate']:{statusUpdate:r}},...(mode==='badErrors'?{errors:null}:{})};
  }};
  const prepared=await prepareSyntheticStatusUpdate({scope,readState:read,readStatusById,now:()=>{if(clockFault){const fn=clockFault;clockFault=null;fn();}return wall;},monotonicNow:()=>mono,journal,backend,approvalPublicKey:keys.publicKey,verifyAudit:async request=>({request,verified:mode!=='audit',productionExcluded:true,noExternalReceivers:true,workflowTriggersReviewed:true,quarantinePreserved:true}),verifyCreateReceipt:async request=>({request,verified:receiptGood,receiptBytesVerified:receiptGood}),...overrides.options});preparedIntent=prepared.plan.intentKey;return prepared;
 }
 const keys=generateKeyPairSync('ed25519');
 const payload=(p,decision)=>Buffer.from(JSON.stringify({proposal:p,decision}));
 const signed=(p,decision)=>sign(null,payload(p,decision),keys.privateKey);
 async function request(f){return requestSyntheticStatusReview(f.plan,f.writer,journal);}
 async function decide(f,p,decision,sig=signed(p,decision)){
  const deadline=await claimSyntheticStatusDeadline(f.plan,f.writer,journal,p,decision,sig);
  if(decision==='deny'){assert.equal(deadline,null);return 'denied';}
  let result=false;
  try{const ack=await f.writer(p.op,p.args,deadline);assertApprovalDeadline(deadline);result=ack.ok===true&&(await f.plan.read()).after===true;assertApprovalDeadline(deadline);}catch{result=false;}
  const completed=await journal.finish(f.plan.intentKey,result?'verified':'uncertain');if(!completed)result=false;
  if(result&&p.op===C)createKey=f.plan.intentKey;
  return result?'verified':'uncertain';
 }
 return {prepare,request,decide,signed,inv:()=>structuredClone(inv),calls:()=>calls,setMode:x=>{mode=x;faultStart=calls;},advance:x=>{wall+=x;mono+=x;},advanceWall:x=>wall+=x,advanceMono:x=>mono+=x,setReceipt:x=>receiptGood=x,mutate:fn=>fn(inv),state:f=>journal.state(f.plan.intentKey),restart:()=>{journal.close();journal=openCanaryJournal(dir)},journal:()=>journal};
}
async function created(t){const f=await fixture(t),c=await f.prepare(C),p=await f.request(c);assert.equal(await f.decide(c,p,'approve'),'verified');return f;}
test('separate signed create and body-only edit; denial, exact one call, peer and control preservation',async t=>{
 const f=await fixture(t),before=f.inv(),c=await f.prepare(C),p=await f.request(c);
 assert.equal(await f.decide(c,p,'deny'),'denied');assert.deepEqual(f.inv(),before);assert.equal(f.calls(),0);
 const approve=await f.request(c);assert.equal(await f.decide(c,approve,'approve'),'verified');assert.equal(f.calls(),1);
 const made=f.inv();assert.deepEqual({...made,statusUpdates:made.statusUpdates.filter(x=>x.id!==S),inventoryPages:before.inventoryPages},before);
 const e=await f.prepare(E),ep=await f.request(e);
 await assert.rejects(f.decide(e,approve,'approve'),/consumed/);
 assert.equal(await f.decide(e,ep,'approve'),'verified');assert.equal(f.calls(),2);
 const expected=structuredClone(made);Object.assign(expected.statusUpdates[0],{body:revised,updatedAt:later});assert.deepEqual(f.inv(),expected);
 await assert.rejects(f.request(e));await assert.rejects(f.prepare(C));await assert.rejects(f.prepare(E));
});
for(const mode of ['lost','collateral','peerDrift','permissionDrift','workflowDrift','dateDrift','incomplete','wrongOwner','wrongId','expireAck','clockRollback','badErrors','lookupMismatch','lateDispatch'])for(const op of [C,E])test(op+' '+mode+' safe uncertainty, no retry',async t=>{
 const f=op===C?await fixture(t):await created(t),x=await f.prepare(op),p=await f.request(x),n=f.calls();f.setMode(mode);
 assert.equal(await f.decide(x,p,'approve'),'uncertain');assert.equal(f.calls(),n+(mode==='lateDispatch'?0:1));assert.equal(await f.state(x),'uncertain');await assert.rejects(f.request(x));await assert.rejects(f.decide(x,p,'approve'));
});
test('wrong scope, unsupported title, existing fixture, incomplete inventory, unauthorized edit and stale receipt',async t=>{
 const f=await fixture(t);await assert.rejects(f.prepare(C,{scope:{owner:'PRODUCTION'}}));await assert.rejects(f.prepare(C,{scope:{title:'Title not in native schema'}}));await assert.rejects(f.prepare(E));
 f.mutate(x=>x.inventoryPages.items.hasNextPage=true);await assert.rejects(f.prepare(C));f.mutate(x=>x.inventoryPages.items.hasNextPage=false);
 const p=await f.prepare(C);await assert.rejects(p.writer(C,{...args(C),title:'Wrong'},mintApprovalDeadline(10000,()=>1000)));assert.equal(f.calls(),0);
 const c=await f.request(p);assert.equal(await f.decide(p,c,'approve'),'verified');f.setReceipt(false);await assert.rejects(f.prepare(E),/receipt proof/);f.setReceipt(true);await assert.rejects(f.prepare(E,{scope:{createIntentKey:'b'.repeat(64)}}));assert.equal(f.calls(),1);
});
test('forged, expired, altered and foreign deadlines never dispatch',async t=>{
 const f=await fixture(t),x=await f.prepare(C),p=await f.request(x);await assert.rejects(f.decide(x,p,'approve',Buffer.alloc(64)),/forged/);
 const q=await f.request(x);await assert.rejects(f.decide(x,{...q,args:{...q.args,body:'Changed'}},'approve'));
 const b=await f.request(x);f.advance(180000);await assert.rejects(f.decide(x,b,'approve'),/expired/);
 await assert.rejects(x.writer(C,args(C),mintApprovalDeadline(1000000,()=>1000)),/exact synthetic deadline/);assert.equal(f.calls(),0);
});
test('monotonic rollback and forward reanchor permanently consume review time',async t=>{
 const f=await fixture(t),x=await f.prepare(C);const p=await f.request(x);f.advanceWall(100000);assert.equal(x.now(),101000);f.advanceMono(80000);await assert.rejects(f.decide(x,p,'approve'),/expired/);assert.equal(f.calls(),0);
 const q=await f.prepare(C);f.advanceMono(-1);assert.throws(()=>q.now(),/rollback/);f.advanceMono(2);assert.throws(()=>q.now(),/invalidated/);
});
test('duplicate concurrent create claims and same on persistent restart refuse',async t=>{
 const f=await fixture(t),a=await f.prepare(C),b=await f.prepare(C),pa=await f.request(a),pb=await f.request(b);
 const outcomes=await Promise.allSettled([f.decide(a,pa,'approve'),f.decide(b,pb,'approve')]);assert.equal(outcomes.filter(x=>x.value==='verified').length,1);assert.equal(f.calls(),1);
 f.restart();f.mutate(x=>{x.statusUpdates=x.statusUpdates.filter(v=>v.id!==S);x.inventoryPages.statusUpdates.total--;});await assert.rejects(f.prepare(C),/prior claim/);assert.equal(f.calls(),1);
});

test('edit direct node identity drift before claim refuses, no new mutation',async t=>{
 const f=await created(t),e=await f.prepare(E),p=await f.request(e);f.setMode('editPreconditionDrift');
 await assert.rejects(f.decide(e,p,'approve'),/independent edit precondition drift/);assert.equal(f.calls(),1);assert.equal(await f.state(e),null);
});
test('complete readback must keep exact ACK including the final update timestamp',async t=>{
 const f=await created(t),e=await f.prepare(E),p=await f.request(e);assert.equal(await f.decide(e,p,'approve'),'verified');
 f.mutate(x=>x.statusUpdates.find(r=>r.id===S).updatedAt='2026-12-26T00:00:02Z');
 assert.equal((await e.plan.read()).after,false);assert.equal(f.calls(),2);
});

for(const op of [C,E])for(const fault of ['ok','lost'])test(op+' same claimed intent and identical branded deadline concurrent writers dispatch once: '+fault,async t=>{
 const f=op===C?await fixture(t):await created(t),x=await f.prepare(op),n=f.calls();
 const p=await f.request(x),deadline=await claimSyntheticStatusDeadline(x.plan,x.writer,f.journal(),p,'approve',f.signed(p,'approve'));
 f.setMode(fault);
 const both=await Promise.allSettled([x.writer(op,args(op),deadline),x.writer(op,args(op),deadline)]);
 assert.equal(f.calls(),n+1);
 assert.equal(both.filter(r=>r.status==='fulfilled').length,fault==='ok'?1:0);
 await assert.rejects(x.writer(op,args(op),deadline));assert.equal(f.calls(),n+1);
 assert(await f.journal().finish(x.plan.intentKey,fault==='ok'?'verified':'uncertain'));
});
test('missing collateral and incomplete nested DATE controls refuse before dispatch',async t=>{
 const faults=[
  x=>{for(const [key,v] of Object.entries(x))if(Array.isArray(v)){x[key]=[];x.inventoryPages[key].total=0;}},
  x=>{x.views=[];x.inventoryPages.views.total=0;},
  x=>{x.workflows[0].enabled=true;},
  x=>{x.workflows.push({id:'PVW_FIXTURE_ENABLED',enabled:true});x.inventoryPages.workflows.total++;},
  x=>{x.items.reverse();},
  x=>{x.fields[0].id='PVTF_FIXTURE_WRONG';},
  x=>{x.fields[1].dataType='TEXT';},
  x=>{x.fields[0].name='implemented';},
  x=>{x.fields[1].isIssueField=true;},
  x=>{x.fields.push({...x.fields[1],id:'PVTF_FIXTURE_DUP'});x.inventoryPages.fields.total++;},
  x=>{x.items[0].projectFieldValues.PVTF_FIXTURE_COMP={type:'ProjectV2ItemFieldDateValue',date:'2026-12-26'};x.items[0].fieldValuesPage.total=1;},
  x=>{x.items[0].projectFieldValues.PVTF_FIXTURE_IMPL=null;x.items[0].fieldValuesPage.total=1;},
  x=>{x.items[1].fieldValuesPage.hasNextPage=true;},
  x=>{x.items[1].fieldValuesPage.total=1;},
  x=>{delete x.items[1].projectFieldValues;},
  x=>{x.items[1].projectFieldValues.PVTF_FIXTURE_UNKNOWN='not a known field';x.items[1].fieldValuesPage.total=1;}
 ];
 for(const mutate of faults){const f=await fixture(t);f.mutate(mutate);await assert.rejects(f.prepare(C));assert.equal(f.calls(),0);}
});

test('separate plan handles cannot mint two permits for one durable claim',async t=>{
 const f=await fixture(t),a=await f.prepare(C),b=await f.prepare(C);
 const pa=await f.request(a),pb=await f.request(b);
 const both=await Promise.allSettled([claimSyntheticStatusDeadline(a.plan,a.writer,f.journal(),pa,'approve',f.signed(pa,'approve')),claimSyntheticStatusDeadline(b.plan,b.writer,f.journal(),pb,'approve',f.signed(pb,'approve'))]);
 assert.equal(both.filter(r=>r.status==='fulfilled').length,1);
 const index=both.findIndex(r=>r.status==='fulfilled'),good=[a,b][index],other=[b,a][index],deadline=both[index].value;
 await assert.rejects(other.writer(C,args(C),deadline),/exact synthetic deadline/);
 await good.writer(C,args(C),deadline);assert.equal(f.calls(),1);
 assert(await f.journal().finish(good.plan.intentKey,'verified'));
});

for(const op of [C,E])test(op+' final clock callback revokes real temporary journal claim before primitive',async t=>{
 const f=op===C?await fixture(t):await created(t),x=await f.prepare(op),p=await f.request(x),n=f.calls();f.setMode('clockClaimRevoked');
 assert.equal(await f.decide(x,p,'approve'),'uncertain');assert.equal(await f.state(x),'uncertain');assert.equal(f.calls(),n);
});
test('direct public unsigned permit, foreign plan and denied signature refuse admission',async t=>{
 const f=await fixture(t),a=await f.prepare(C),b=await f.prepare(C),pa=await f.request(a),pb=await f.request(b);
 await assert.rejects(claimSyntheticStatusDeadline(a.plan,a.writer,f.journal(),a.now()+180000));
 await assert.rejects(claimSyntheticStatusDeadline(a.plan,a.writer,f.journal(),pb,'approve',f.signed(pb,'approve')));
 await assert.rejects(claimSyntheticStatusDeadline(a.plan,a.writer,f.journal(),pa,'approve',undefined),/forged/);
 assert.equal(await f.state(a),null);assert.equal(f.calls(),0);
 const denied=await f.request(a);assert.equal(await claimSyntheticStatusDeadline(a.plan,a.writer,f.journal(),denied,'deny',f.signed(denied,'deny')),null);
 await assert.rejects(claimSyntheticStatusDeadline(a.plan,a.writer,f.journal(),denied,'approve',f.signed(denied,'approve')),/consumed/);
 assert.equal(await f.state(a),null);
});
