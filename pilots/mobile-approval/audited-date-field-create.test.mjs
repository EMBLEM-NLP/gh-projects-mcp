import test from 'node:test';import assert from 'node:assert/strict';
import {createHash,randomBytes,generateKeyPairSync,sign} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {Readable} from 'node:stream';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {createOwnerCanaryHost} from './owner-canary-host.mjs';
import {createExactWriteGate} from '../../lib/exact-write-gate.mjs';
import {prepareAuditedDateFieldCapability,mintDateFieldFixtureScope,isAuditedDateFieldBinding,DATE_FIELD_CREATE_MUTATION} from './audited-date-field-create.mjs';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {openCanaryJournal} from './canary-journal.mjs';import {openCredentialStore} from './credential-store.mjs';
const field={id:'PVTF_title',name:'Title',dataType:'TITLE',isIssueField:false},status={id:'PVTSSF_status',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false};
const view={id:'PVTV_1',name:'View 1',number:1,layout:'TABLE_LAYOUT',filter:'',visibleFields:[field],visibleFieldsComplete:true,sortComplete:true,sortByFields:[],groupByFields:[],groupByFieldsComplete:true,verticalGroupByFields:[],verticalGroupByFieldsComplete:true,updatedAt:'fixture'};
const scope={owner:'FIXTURE-ORG',number:9001,projectId:'PVT_fixture',repositoryId:'R_fixture',repo:'fixture-repository'};
const base={complete:true,workflowScopeVerified:true,project:{id:scope.projectId,owner:scope.owner,number:scope.number,visibility:'PRIVATE',closed:false},repository:{id:scope.repositoryId,owner:scope.owner,name:scope.repo,visibility:'PRIVATE',archived:false,hasIssuesEnabled:true},fields:[field,status],views:[view,{...view,id:'PVTV_2',name:'Renamed',number:2}],items:[{id:'PVTI_1',archived:false,projectFieldValues:{PVTSSF_status:{type:'ProjectV2ItemFieldSingleSelectValue',name:'Todo'}}},{id:'PVTI_3',archived:false,projectFieldValues:{PVTSSF_status:{type:'ProjectV2ItemFieldSingleSelectValue',name:'Todo'}}}],repositoryRecords:[{id:'I_1',labels:[]},{id:'I_2',labels:[]},{id:'I_3',labels:[{id:'LA_verified',name:'canary-label-qualification-v1'}]}],workflows:[{id:'WF_1'}],statusUpdates:[]};
const origin='https://fixture.invalid.ts.net:8445',hostname='fixture.invalid.ts.net',host=hostname+':8445',ownerLogin='fixture-owner',ctx={principal:'fixture',audience:'fixture-owner-review'},start=Date.parse('2026-12-26T04:00:00Z');
async function fixture(tt,{kind='verified',name='Implemented'}={}){
 let clock=start,writes=0,claimed=false;const now=()=>clock,state=structuredClone(base),dir=mkdtempSync(join(tmpdir(),'date-field-signed-')),durable=openCanaryJournal(dir),cred=openCredentialStore(dir);
 tt.after(()=>{durable.close();cred.close();rmSync(dir,{recursive:true,force:true});});
 let enteredClaim,releaseClaim;
 const claimEntered=new Promise(r=>{enteredClaim=r;}),resumeClaim=new Promise(r=>{releaseClaim=r;});
 const journal={state:k=>durable.state(k),claim:async k=>{if(kind==='pause before claim'){enteredClaim();await resumeClaim;}const ok=await durable.claim(k);if(ok){claimed=true;if(kind==='expiry claim')clock=start+180001;if(kind==='pause after claim'){enteredClaim();await resumeClaim;}}return ok;},finish:(k,v)=>durable.finish(k,v)};
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url');
 await cred.storeCredential(ctx,{id,publicKey:encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]])),counter:0,transports:[]});
 const target={...scope,name};
 const backend={async gqlWithApprovalDeadline(doc,flags,d){assertApprovalDeadline(d);assert.equal(doc,DATE_FIELD_CREATE_MUTATION);assert.deepEqual(flags,['-f','project='+scope.projectId,'-f','name='+name]);assert.equal(await journal.state(r.plan.intentKey),'claimed');writes++;const field={id:'PVTF_new',name,dataType:'DATE',isIssueField:false};state.fields.push(field);if(kind==='visible')state.views[0].visibleFields.push(field);if(kind==='lost')throw Error('fixture lost ack');return {data:{createProjectV2Field:{projectV2Field:{...field,id:kind==='wrong ack'?'PVTF_other':field.id,project:{id:scope.projectId}}}}};}};
 const trustedScope=await mintDateFieldFixtureScope({fixedScope:scope,now,verifyFixtureScope:async(fixedScope,scopeFingerprint)=>({verified:true,qualificationOnly:true,fixedScope,scopeFingerprint,auditExpiresAt:start+600000})});
 const r=await prepareAuditedDateFieldCapability({trustedScope,target,readState:async()=>{if(claimed&&kind==='expiry read')clock=start+180001;return structuredClone(state)},verifyAudit:async()=>kind==='audit drift'&&claimed?'scope-changed':'scope-fixture',backend,journal,delay:async()=>{}});
 const config={origin,ownerLogin,...ctx,connectorHost:'local-only',connectorSecret:'X'.repeat(43),grant:'Y'.repeat(32),credentialStore:cred,journal,isolatedDateFieldPlan:r.plan,writeOnce:r.writer,now};
 let app=createOwnerCanaryHost(config);
 async function call(side,url,payload,headers={}){
  const req=Readable.from(payload===undefined?[]:[Buffer.from(JSON.stringify(payload))]);Object.assign(req,{url,method:payload===undefined?'GET':'POST',socket:{remoteAddress:'127.0.0.1'},headers:{host:side==='connector'?'local-only':host,...(side==='connector'?{authorization:'Bearer '+'X'.repeat(43)}:{'tailscale-user-login':ownerLogin,origin}),'content-type':'application/json',...headers}});
  const hdr={};const res={setHeader(k,v){hdr[k.toLowerCase()]=v},end(b){this.body=b}};await app[side](req,res);let data;try{data=JSON.parse(res.body)}catch{data=res.body}return {code:res.statusCode,data,hdr};
 }
 async function signed(review){const h=b=>createHash('sha256').update(b).digest(),data=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:review.options.challenge,origin,crossOrigin:false})),counter=(await cred.getCredential(ctx)).counter,c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([h(hostname),Buffer.from([5]),c]);return {id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:data.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,h(data)]),key.privateKey).toString('base64url')}};}
 return {r,config,journal,cred,state,call,signed,trustedScope,claimEntered,releaseClaim,writes:()=>writes,now,advance:ms=>{clock+=ms},restart:()=>{app=createOwnerCanaryHost(config)},args:{owner:scope.owner,number:scope.number,name,dataType:'DATE'},prepare:()=>call('operator','/api/canary/prepare',{action:'date-field-create'}),status:async()=>{const v=await call('operator','/api/canary/status');assert.equal(v.hdr['cache-control'],'no-store');return v.data}};
}
test('default exact gate refuses DATE create; no structural exclusive grant',async()=>{const g=createExactWriteGate({resolveScope:async()=>({allowed:true,fingerprint:'fixture'}),verifyDecision:async()=>true,invoke:async()=>{throw Error('must not invoke')}});await assert.rejects(g.begin(ctx,'gh_project_field_create',{owner:scope.owner,number:scope.number,name:'Implemented',dataType:'DATE'}),/locked/);assert.throws(()=>createExactWriteGate({resolveScope:async()=>({}),verifyDecision:async()=>true,invoke:async()=>{},isolatedDateFieldPlan:{}}),/capability unavailable/);});
for(const name of ['Implemented','Completed'])test('actual signed owner route creates only '+name+' once, preserves controls, no connector/replay',async tt=>{
 const x=await fixture(tt,{name});const p=x.r.plan;
 assert.ok(isAuditedDateFieldBinding(p,x.r.writer,x.journal));assert.throws(()=>createOwnerCanaryHost({...x.config,isolatedDateFieldPlan:{...p}}),/exclusive/);assert.throws(()=>createOwnerCanaryHost({...x.config,writeOnce:async()=>{}}),/exclusive/);assert.throws(()=>createOwnerCanaryHost({...x.config,ownerLocalDatePlans:[]}),/exclusive/);assert.throws(()=>createOwnerCanaryHost({...x.config,target:{}}),/exclusive/);assert.throws(()=>createOwnerCanaryHost({...x.config,enableExactReviewProgress:true}),/exclusive owner-local progress prototype required/);
 let st=await x.status();assert.deepEqual(st.configuredActions,[{id:'date-field-create',title:'Create custom DATE field',fieldName:name,dataType:'DATE',intentState:null,requiresFreshPreflight:true}]);assert.equal(st.pending,null);
 const stale='00000000-0000-4000-8000-000000000000';for(const u of ['/approval/'+stale,'/api/operator/review/'+stale]){const r=await x.call('operator',u);assert.equal(r.code,409);assert.equal(r.data.diagnostic,'REVIEW_READ_UNAVAILABLE');}
 assert.equal((await x.status()).diagnostic,'NOT_STARTED');assert.equal(await x.journal.state(p.intentKey),null);
 assert.equal((await x.call('connector','/proposal',{name:'gh_project_field_create',arguments:x.args})).code,404);
 assert.equal((await x.call('operator','/api/canary/prepare',{action:'date-1'})).code,409);assert.equal((await x.call('operator','/api/canary/prepare',{action:'date-field-create',arguments:x.args})).code,409);assert.equal((await x.call('operator','/api/canary/prepare',{action:'date-field-create'},{'tailscale-user-login':'intruder'})).code,403);
 let rq=await x.prepare();assert.equal(rq.code,200);assert.equal(rq.data.mutated,false);assert.equal(x.writes(),0);const path='/api/operator/review/';
 assert.equal((await x.call('operator',path+rq.data.id+'/decision',{decision:'deny'})).data.status,'denied');assert.equal(await x.journal.state(p.intentKey),null);assert.equal(x.writes(),0);assert.equal((await x.prepare()).code,409);assert.equal((await x.status()).configuredActions[0].intentState,'unavailable');
 x.restart();rq=await x.prepare();assert.equal(rq.code,200);assert.equal((await x.prepare()).code,409);
 const review=(await x.call('operator',path+rq.data.id)).data;assert.deepEqual(review.arguments,x.args);assert.equal(review.display.name,name);assert.equal(review.display.dataType,'DATE');const assertion=await x.signed(review);
 assert.equal((await x.call('connector',path+rq.data.id+'/decision',{decision:'approve',assertion})).code,404);const reply=await x.call('operator',path+rq.data.id+'/decision',{decision:'approve',assertion});assert.equal(reply.data.status,'executed');assert.equal(x.writes(),1);assert.equal(await x.journal.state(p.intentKey),'verified');assert.equal((await x.cred.getCredential(ctx)).counter,1);
 st=await x.status();assert.equal(st.pending,null);assert.equal(st.proposalQuarantined,false);const diag=st.diagnostic;assert.equal((await x.call('operator',path+rq.data.id)).code,409);assert.equal((await x.status()).diagnostic,diag);assert.equal((await x.prepare()).code,409);x.restart();assert.equal((await x.prepare()).code,409);
 assert.deepEqual(x.state.views,base.views);assert.deepEqual(x.state.items,base.items);assert.deepEqual(x.state.repositoryRecords,base.repositoryRecords);
});
for(const kind of ['lost','wrong ack','visible','expiry claim','expiry read','audit drift'])test('signed '+kind+' remains uncertain, journal locked and no retry',async tt=>{const x=await fixture(tt,{kind});const rq=await x.prepare();assert.equal(rq.code,200);const path='/api/operator/review/',review=(await x.call('operator',path+rq.data.id)).data,assertion=await x.signed(review);const reply=await x.call('operator',path+rq.data.id+'/decision',{decision:'approve',assertion});assert.equal(reply.data.status,'uncertain');assert.equal(x.writes(),['expiry claim','expiry read','audit drift'].includes(kind)?0:1);assert.equal(await x.journal.state(x.r.plan.intentKey),'uncertain');assert.equal((await x.status()).proposalQuarantined,true);assert.equal((await x.status()).reviewExpiredUnclaimed,false);x.advance(180001);assert.equal((await x.status()).reviewExpiredUnclaimed,false);assert.equal((await x.prepare()).code,409);x.restart();assert.equal((await x.prepare()).code,409);});
test('fresh audit window required before preparing, zero write',async tt=>{const x=await fixture(tt);x.advance(300001);assert.equal((await x.prepare()).code,409);assert.equal(x.writes(),0);assert.equal(await x.journal.state(x.r.plan.intentKey),null);});

test('public fixture scope is an opaque host-minted capability, denial and scope substitution refuse',async tt=>{
 const f=await fixture(tt);const verifyFixtureScope=async(fixedScope,scopeFingerprint)=>({verified:true,qualificationOnly:true,fixedScope,scopeFingerprint,auditExpiresAt:start+600000});
 const wrong={...scope,projectId:'PVT_other'};
 await assert.rejects(mintDateFieldFixtureScope({fixedScope:wrong,now:f.now,verifyFixtureScope:async()=>({verified:false})}));
 await assert.rejects(mintDateFieldFixtureScope({fixedScope:scope,now:f.now,verifyFixtureScope:async(f,s)=>({...await verifyFixtureScope(f,s),qualificationOnly:false})}));
 await assert.rejects(mintDateFieldFixtureScope({fixedScope:scope,now:f.now,verifyFixtureScope:async(f,s)=>({...await verifyFixtureScope(f,s),scopeFingerprint:'forged'})}));
 await assert.rejects(mintDateFieldFixtureScope({fixedScope:scope,now:f.now,verifyFixtureScope:async(f,s)=>({...await verifyFixtureScope(f,s),auditExpiresAt:start+10000})}));
 const config={trustedScope:f.trustedScope,target:{...scope,name:'Completed'},readState:async()=>structuredClone(f.state),verifyAudit:async()=> 'scope-fixture',backend:{gqlWithApprovalDeadline:async()=>{throw Error('never dispatch')}},journal:f.journal,delay:async()=>{}};
 await assert.rejects(prepareAuditedDateFieldCapability({...config,trustedScope:{...f.trustedScope}}));
 await assert.rejects(prepareAuditedDateFieldCapability({...config,target:{...config.target,projectId:'PVT_other'}}));
 await assert.rejects(prepareAuditedDateFieldCapability({...config,target:{...config.target,name:'arbitrary'}}));
 assert.equal((await prepareAuditedDateFieldCapability(config)).plan.display.name,'Completed');
 assert.equal(f.writes(),0);
});

for(const name of ['Implemented','Completed'])test('clean '+name+' expiry has explicit advisory, stale GET cannot change it, session consumed and no retry',async tt=>{
 const x=await fixture(tt,{name}),rq=await x.prepare(),path='/api/operator/review/';
 assert.equal(rq.code,200);assert.equal((await x.status()).reviewExpiredUnclaimed,false);
 const stale='00000000-0000-4000-8000-000000000000';
 assert.equal((await x.call('operator',path+stale)).code,409);
 assert.equal((await x.status()).reviewExpiredUnclaimed,false);
 x.advance(180001);let st=await x.status();
 assert.equal(st.reviewExpiredUnclaimed,true);assert.equal(st.diagnostic,'REVIEW_PREPARED');assert.equal(st.pending,null);assert.equal(st.proposalQuarantined,false);assert.equal(st.configuredActions[0].intentState,'unavailable');
 assert.equal((await x.call('operator',path+rq.data.id)).code,409);assert.equal((await x.status()).reviewExpiredUnclaimed,true);
 assert.equal((await x.prepare()).code,409);assert.equal(x.writes(),0);assert.equal(await x.journal.state(x.r.plan.intentKey),null);
 // A stale decision submission is not a read-only navigation and may not be
 // misclassified as clean expiry, even if the specific POST is rejected.
 assert.equal((await x.call('operator',path+rq.data.id+'/decision',{decision:'deny'})).code,409);
 assert.equal((await x.status()).reviewExpiredUnclaimed,false);assert.equal(x.writes(),0);
 assert.equal((await x.prepare()).code,409);
});
for(const name of ['Implemented','Completed'])for(const kind of ['pause before claim','pause after claim'])test('expiry during in-flight '+name+' '+kind+' never shows clean advisory',async tt=>{
 const x=await fixture(tt,{kind,name}),rq=await x.prepare(),path='/api/operator/review/',v=(await x.call('operator',path+rq.data.id)).data;
 const decision=x.call('operator',path+rq.data.id+'/decision',{decision:'approve',assertion:await x.signed(v)});
 try{await x.claimEntered;x.advance(180001);const st=await x.status();
 assert.equal(st.pending,null);assert.equal(st.reviewExpiredUnclaimed,false);
 assert.equal(st.configuredActions[0].intentState,kind==='pause after claim'?'claimed':'unavailable');
 assert.equal((await x.prepare()).code,409);assert.equal(x.writes(),0);
 }finally{x.releaseClaim();await decision;}
 assert.equal((await x.status()).reviewExpiredUnclaimed,false);assert.equal(x.writes(),0);
});
