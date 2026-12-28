import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,verify,randomUUID} from 'node:crypto';
import {assertApprovalDeadline,mintApprovalDeadline} from '../lib/approval-deadline.mjs';
import {mintSyntheticProjectMetadataScope,createSyntheticProjectMetadataNativeTransport,prepareSyntheticProjectMetadataPlan,isSyntheticProjectMetadataBinding,syntheticProjectMetadataApprovalClock,syntheticProjectInventoryDigest,DESCRIPTION_MUTATION,REPOSITORY_LINK_MUTATION} from '../pilots/mobile-approval/synthetic-project-metadata-link.mjs';

const E='gh_project_edit',L='gh_project_link',sha='a'.repeat(64),ts='2026-12-26T00:00:00Z',afterTs='2026-12-26T00:00:01Z';
const coll=nodes=>({totalCount:nodes.length,pageInfo:{hasNextPage:false,endCursor:null},nodes});
const repo=(id,name)=>({id,nameWithOwner:'SYNTHETIC/fixture-'+name,visibility:'PRIVATE',archived:false});
function baseline(op){
 return {complete:true,syntheticOnly:true,project:{id:'PVT_FIXTURE_p',owner:'SYNTHETIC',ownerType:'Organization',number:1,visibility:'PRIVATE',closed:false,isTemplate:false,title:'fixture project',shortDescription:'old description',readme:'unchanged',updatedAt:ts},targetRepository:op===L?repo('R_FIXTURE_target','target'):null,
 repositories:coll([repo('R_FIXTURE_existing','existing')]),teams:coll([{id:'TEAM_FIXTURE',slug:'fixture-team'}]),items:coll([{id:'PVTI_FIXTURE_1',archived:false,content:{id:'I_FIXTURE_1',title:'unchanged'},fieldValues:coll([{id:'FV_FIXTURE',value:'Todo'}])},{id:'PVTI_FIXTURE_2',archived:true,content:{id:'I_FIXTURE_2',title:'archive control'},fieldValues:coll([])}]),
 fields:coll([{id:'FIELD_FIXTURE',name:'Status',options:[{id:'TODO',name:'Todo'}]}]),views:coll([{id:'VIEW_FIXTURE',name:'fixture view',layout:'TABLE',filter:''}]),workflows:coll([{id:'W_FIXTURE',name:'Auto-add to project',enabled:false},{id:'W_CONTROL',name:'Item added',enabled:true}]),statusUpdates:coll([{id:'STATUS_FIXTURE',body:'unchanged'}]),collaborators:coll([{id:'U_FIXTURE',role:'ADMIN'}]),controls:coll([{id:'CONTROL_FIXTURE',complete:true,value:'unchanged'}])};
}
const args=op=>op===E?{owner:'SYNTHETIC',number:1,description:'new description'}:{owner:'SYNTHETIC',number:1,repo:'SYNTHETIC/fixture-target'};
const fixed=(op,inv)=>({operation:op,owner:'SYNTHETIC',number:1,projectId:'PVT_FIXTURE_p',baselineDigest:syntheticProjectInventoryDigest(inv),...(op===E?{oldDescription:'old description',newDescription:'new description'}:{repositoryId:'R_FIXTURE_target',repo:'SYNTHETIC/fixture-target'})});
async function setup(op,{kind='ok',mutateInitial,replaceScope,verifyScopePatch,prepareOptions}={}){
 let inv=baseline(op),wall=1000,mono=0,state=null,calls=0,reads=0,decisionMode=kind;
 mutateInitial?.(inv);
 const target={...fixed(op,inv),...replaceScope};
 const journal={async state(){return state;},async claim(){if(state!==null)return false;state='claimed';if(decisionMode==='expireAtClaim'){wall+=180001;mono+=180001;}return true;},async finish(key,value){if(state!=='claimed')return false;state=value;return true;}};
 let proofFingerprint;const expiresAt=601000;
 const trustedScope=await mintSyntheticProjectMetadataScope({fixedScope:target,now:()=>wall,monotonicNow:()=>mono,verifyScope:async (scope,fingerprint)=>{proofFingerprint=fingerprint;return {verified:true,syntheticOnly:true,qualificationOnly:true,productionExcluded:true,fixedScope:scope,scopeFingerprint:fingerprint,auditId:sha,expiresAt,...verifyScopePatch};}});
 const readState=async()=>{
  reads++;
  if(state==='claimed'&&decisionMode==='expireDuringRead'){wall+=180001;mono+=180001;decisionMode='expired';}
  if(state==='claimed'&&decisionMode==='claimDrift'){state='uncertain';}
  if(state==='claimed'&&decisionMode==='preconditionDrift')return {...structuredClone(inv),controls:coll([{id:'CONTROL_FIXTURE',complete:true,value:'changed'}])};
  if(state==='claimed'&&decisionMode==='rollback'){wall-=10;decisionMode='rolledback';}
  return structuredClone(inv);
 };
 const verifyAudit=async({scopeFingerprint,inventoryDigest,target:seen})=>({verified:true,syntheticOnly:true,productionExcluded:true,scopeFingerprint,inventoryDigest,auditId:sha,operation:seen.operation,expiresAt,workflowTriggersVerified:true,noExternalReceivers:true,pollingReviewed:true,noAccessChange:kind!=='auditPermissionFail'});
 const dispatch=async(doc,flags,deadline)=>{
  if(decisionMode==='lateDispatch'){wall+=180001;mono+=180001;}
  assertApprovalDeadline(deadline);assert.equal(await journal.state(),'claimed');assert.equal(doc,op===E?DESCRIPTION_MUTATION:REPOSITORY_LINK_MUTATION);assert.deepEqual(flags,op===E?['-f','project=PVT_FIXTURE_p','-f','description=new description']:['-f','project=PVT_FIXTURE_p','-f','repository=R_FIXTURE_target']);calls++;
  if(decisionMode!=='drop'){
   inv.project.updatedAt=afterTs;
   if(op===E)inv.project.shortDescription='new description';else{inv.repositories.nodes.push(structuredClone(inv.targetRepository));inv.repositories.totalCount++;}
  }
  if(decisionMode==='controlDrift')inv.items.nodes[1].content.title='unexpected';
  if(decisionMode==='workflowDrift')inv.workflows.nodes[1].enabled=false;
  if(decisionMode==='permissionDrift')inv.collaborators.nodes[0].role='READ';
  if(decisionMode==='lost')throw Error('synthetic lost acknowledgement');
  const wrong=decisionMode==='wrongAck';const data=op===E?{updateProjectV2:{projectV2:{id:wrong?'PVT_FIXTURE_other':target.projectId,shortDescription:target.newDescription}}}:{linkProjectV2ToRepository:{repository:{id:wrong?'R_FIXTURE_other':target.repositoryId}}};
  return {data,...(decisionMode==='malformed'?{errors:{}}:decisionMode==='nullErrors'?{errors:null}:decisionMode==='arrayErrors'?{errors:[{}]}:{})};
 };
 const backend=createSyntheticProjectMetadataNativeTransport({trustedScope,journal,dispatch});
 const prepared=await prepareSyntheticProjectMetadataPlan({trustedScope,target,readState,verifyAudit,backend,journal,...prepareOptions});
 const {plan,writeOnce}=prepared;const approvalClock=syntheticProjectMetadataApprovalClock(plan,writeOnce,journal,trustedScope);
 const keys=generateKeyPairSync('ed25519'),pending=new Map();
 // Test-only signed receipt harness. This is NOT the runtime WebAuthn host.
 const payload=(c,decision)=>Buffer.from(JSON.stringify({challenge:c,decision}));
 const request=async()=>{if(state!==null)throw Error('claimed');plan.assertPreparationWindow();const r=await plan.read();if(!r.before)throw Error('not baseline');const c={id:randomUUID(),operation:op,args:args(op),fingerprint:r.fingerprint,expiresAt:approvalClock()+180000};pending.set(c.id,structuredClone(c));return c;};
 const signed=(c,decision)=>sign(null,payload(c,decision),keys.privateKey);
 const decide=async(c,decision,signature)=>{
  const saved=pending.get(c.id);if(!saved)throw Error('consumed');pending.delete(c.id);
  if(approvalClock()>=saved.expiresAt||JSON.stringify(c)!==JSON.stringify(saved)||!verify(null,payload(saved,decision),keys.publicKey,signature))throw Error('invalid or expired signed receipt');
  if(decision==='deny')return 'denied';if(decision!=='approve')throw Error('unknown decision');
  const before=await plan.read();if(!before.before||before.fingerprint!==saved.fingerprint)throw Error('changed precondition');
  const deadline=mintApprovalDeadline(saved.expiresAt,approvalClock);if(!await journal.claim(plan.intentKey))throw Error('claim consumed');
  let ack=null,after=false;try{ack=await writeOnce(saved.operation,saved.args,deadline);}catch{}try{after=(await plan.read()).after===true;}catch{}
  const result=ack?.ok===true&&after?'verified':'uncertain';if(!await journal.finish(plan.intentKey,result))return 'uncertain';return result;
 };
 return {plan,writeOnce,prepared,trustedScope,target,backend,journal,request,signed,decide,inventory:()=>structuredClone(inv),calls:()=>calls,reads:()=>reads,state:()=>state,advance:v=>{wall+=v;mono+=v;},advanceWall:v=>{wall+=v;},advanceMonotonic:v=>{mono+=v;},setWall:v=>{wall=v;},approvalClock,setMode:v=>decisionMode=v,proofFingerprint};
}
for(const op of [E,L]){
 test(op+' signed deny, approve once, exact collateral readback and replay refusal',async()=>{
  const f=await setup(op);const original=f.inventory(),deny=await f.request();assert.equal(await f.decide(deny,'deny',f.signed(deny,'deny')),'denied');assert.equal(f.calls(),0);assert.deepEqual(f.inventory(),original);await assert.rejects(f.decide(deny,'deny',f.signed(deny,'deny')),/consumed/);
  const c=await f.request();assert.equal(await f.decide(c,'approve',f.signed(c,'approve')),'verified');assert.equal(f.state(),'verified');assert.equal(f.calls(),1);
  const expected=structuredClone(original);expected.project.updatedAt=afterTs;if(op===E)expected.project.shortDescription='new description';else{expected.repositories.nodes.push(expected.targetRepository);expected.repositories.totalCount++;}
  assert.deepEqual(f.inventory(),expected);await assert.rejects(f.decide(c,'approve',f.signed(c,'approve')),/consumed/);await assert.rejects(f.request(),/claimed/);
 });
 test(op+' expired or altered/forged signed review never claims or dispatches',async()=>{
  const a=await setup(op),c=await a.request();a.advance(180000);await assert.rejects(a.decide(c,'approve',a.signed(c,'approve')),/expired/);assert.equal(a.state(),null);assert.equal(a.calls(),0);
  const b=await setup(op),d=await b.request(),changed={...d,args:{...d.args,number:2}};await assert.rejects(b.decide(changed,'approve',b.signed(changed,'approve')),/invalid/);assert.equal(b.calls(),0);
  const e=await setup(op),g=await e.request();await assert.rejects(e.decide(g,'approve',Buffer.alloc(64)),/invalid/);assert.equal(e.calls(),0);
 });
 for(const kind of ['expireAtClaim','expireDuringRead','lateDispatch','claimDrift','preconditionDrift','rollback']){
  test(op+' '+kind+' fails closed with no fake dispatch',async()=>{
   const f=await setup(op,{kind}),c=await f.request();assert.equal(await f.decide(c,'approve',f.signed(c,'approve')),'uncertain');assert.equal(f.calls(),0);assert.equal(f.state(),'uncertain');await assert.rejects(f.request(),/claimed/);
  });
 }
 for(const kind of ['malformed','nullErrors','arrayErrors','wrongAck','lost','drop','controlDrift','workflowDrift','permissionDrift']){
  test(op+' '+kind+' returns durable uncertainty and refuses replay',async()=>{
   const f=await setup(op,{kind}),c=await f.request();assert.equal(await f.decide(c,'approve',f.signed(c,'approve')),'uncertain');assert.equal(f.calls(),1);assert.equal(f.state(),'uncertain');await assert.rejects(f.decide(c,'approve',f.signed(c,'approve')),/consumed/);await assert.rejects(f.request(),/claimed/);
  });
 }
 test(op+' exact writer rejects extra arguments, forged deadline and absent claim before native read',async()=>{
  const f=await setup(op),n=f.reads(),deadline=mintApprovalDeadline(100000,()=>1000);
  await assert.rejects(f.writeOnce(op,{...args(op),visibility:'PUBLIC'},deadline),/arguments changed/);
  await assert.rejects(f.writeOnce(op,args(op),{expiresAt:100000}),/deadline expired/);
  await assert.rejects(f.writeOnce(op,args(op),deadline),/durable claim required/);
  assert.equal(f.reads(),n);assert.equal(f.calls(),0);
  assert.equal(isSyntheticProjectMetadataBinding(f.plan,f.writeOnce,f.journal,f.trustedScope),true);
  assert.equal(isSyntheticProjectMetadataBinding({...f.plan},f.writeOnce,f.journal,f.trustedScope),false);
 });
 test(op+' concurrent approvals for same exact scope produce at most one claimed native call',async()=>{
  const f=await setup(op),a=await f.request(),b=await f.request();const r=await Promise.allSettled([f.decide(a,'approve',f.signed(a,'approve')),f.decide(b,'approve',f.signed(b,'approve'))]);assert.equal(r.filter(x=>x.status==='fulfilled'&&x.value==='verified').length,1);assert.equal(f.calls(),1);assert.equal(f.state(),'verified');
 });
}
test('synthetic-only scope, branded transport and exact metadata/repo controls are required',async()=>{
 await assert.rejects(setup(E,{replaceScope:{owner:'PRODUCTION'}}),/synthetic-only exact scope/);
 await assert.rejects(setup(E,{replaceScope:{visibility:'PUBLIC'}}),/synthetic-only exact scope/);
 await assert.rejects(setup(L,{replaceScope:{repo:'OTHER/fixture-target'}}),/same-owner/);
 await assert.rejects(setup(L,{replaceScope:{team:'fixture-team'}}),/synthetic-only exact scope/);
 await assert.rejects(setup(L,{verifyScopePatch:{syntheticOnly:false}}),/fresh independent synthetic audit/);
 await assert.rejects(setup(E,{prepareOptions:{backend:{gql:()=>{throw Error('never')}}}}),/trusted synthetic scope/);
 const f=await setup(E);assert.throws(()=>createSyntheticProjectMetadataNativeTransport({trustedScope:{...f.trustedScope},journal:f.journal,dispatch:()=>{throw Error('never')}}),/branded synthetic native transport/);
});
test('incomplete inventory, existing target, public target, enabled auto-add, empty controls and audit permission uncertainty refuse preflight',async()=>{
 const faults=[[E,x=>{x.items.pageInfo.hasNextPage=true;}],[E,x=>{x.fields.totalCount++;}],[E,x=>{x.items.nodes[0].fieldValues.totalCount++;}],[L,x=>{x.repositories.nodes.push(x.targetRepository);x.repositories.totalCount++;}],[L,x=>{x.targetRepository.visibility='PUBLIC';}],[L,x=>{x.workflows.nodes[0].enabled=true;}],[E,x=>{x.controls=coll([]);}],[E,x=>{x.repositories.nodes.push(x.repositories.nodes[0]);x.repositories.totalCount++;}]];
 for(const [op,mutateInitial] of faults)await assert.rejects(setup(op,{mutateInitial}));
 await assert.rejects(setup(E,{kind:'auditPermissionFail'}),/audit differs/);
});

for(const op of [E,L]){
 test(op+' wall rollback then catch-up permanently invalidates exact scope and signed review',async()=>{
  const f=await setup(op),c=await f.request();
  f.advanceWall(-10);assert.throws(()=>f.approvalClock(),/moved backwards/);
  f.advanceWall(100);f.advanceMonotonic(100);
  assert.throws(()=>f.approvalClock(),/invalidated/);await assert.rejects(f.plan.read(),/invalidated/);
  await assert.rejects(f.decide(c,'approve',f.signed(c,'approve')),/invalidated/);assert.equal(f.calls(),0);assert.equal(f.state(),null);
 });
 test(op+' monotonic rollback and invalid clock sample each permanently latch',async()=>{
  const f=await setup(op);f.advance(100);assert.equal(f.approvalClock(),1100);f.advanceMonotonic(-1);assert.throws(()=>f.approvalClock(),/moved backwards/);f.advanceMonotonic(200);assert.throws(()=>f.approvalClock(),/invalidated/);assert.equal(f.calls(),0);
  const g=await setup(op);g.setWall(NaN);assert.throws(()=>g.approvalClock(),/invalid trusted time/);g.setWall(2000);assert.throws(()=>g.approvalClock(),/invalidated/);assert.equal(g.calls(),0);
 });
 test(op+' forward wall jump reanchors elapsed signed approval budget even if wall stalls',async()=>{
  const f=await setup(op);f.advanceWall(100000);assert.equal(f.approvalClock(),101000);const c=await f.request();
  assert.equal(c.expiresAt,281000);f.advanceMonotonic(179999);assert.equal(f.approvalClock(),280999);f.advanceMonotonic(1);assert.equal(f.approvalClock(),281000);
  await assert.rejects(f.decide(c,'approve',f.signed(c,'approve')),/expired/);assert.equal(f.state(),null);assert.equal(f.calls(),0);
 });
 test(op+' forward wall jump and subsequent wall stall consume the audit budget',async()=>{
  const f=await setup(op);f.advanceWall(200000);assert.equal(f.approvalClock(),201000);f.advanceMonotonic(400000);
  assert.equal(f.approvalClock(),601000);await assert.rejects(f.plan.read(),/audit expired/);assert.equal(f.calls(),0);
 });
 test(op+' approval clock cannot be obtained from copied or unrelated plans',async()=>{
  const f=await setup(op),g=await setup(op);assert.equal(syntheticProjectMetadataApprovalClock(f.plan,f.writeOnce,f.journal,f.trustedScope),f.approvalClock);
  assert.throws(()=>syntheticProjectMetadataApprovalClock({...f.plan},f.writeOnce,f.journal,f.trustedScope),/binding required/);
  assert.throws(()=>syntheticProjectMetadataApprovalClock(f.plan,g.writeOnce,f.journal,f.trustedScope),/binding required/);
 });
}
