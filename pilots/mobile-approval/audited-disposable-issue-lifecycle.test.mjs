import test from 'node:test';import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {Readable} from 'node:stream';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {GhCliBackend,GitHubApiBackend} from '../../lib/github-backend.mjs';
import {createExclusiveDisposableLifecycleOwnerEntry} from './disposable-lifecycle-owner-mode.mjs';
import {createFixedOwnerPlanRegistry} from './fixed-owner-plan-registry.mjs';
import {createOperatorReviewHandler} from './operator-routes.mjs';
import {createExactReviewProgress} from './exact-review-progress.mjs';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {CREATE_ISSUE_MUTATION,CLOSE_ISSUE_MUTATION,lifecycleSnapshotDigest,mintDisposableLifecycleScope,prepareDisposableLifecyclePlan,isAuditedDisposableLifecycleBinding,createDisposableLifecycleNativeTransport} from './audited-disposable-issue-lifecycle.mjs';
import {mintApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {createExactWriteGate} from '../../lib/exact-write-gate.mjs';
import {openCanaryJournal} from './canary-journal.mjs';
const owner='SYNTHETIC-ORG',repo='fixture-repository',repositoryId='R_FIXTURE',projectId='PVT_FIXTURE',fieldId='PVTSSF_STATUS',title='Synthetic qualification issue',body='Isolated test work item, no operational date evidence.',dateField='PVTF_DATE';
const url=n=>'https://github.com/'+owner+'/'+repo+'/issues/'+n;
const issue=(id,number,title,body)=>({id,kind:'ISSUE',number,repositoryId,url:url(number),title,body,state:'OPEN',assignees:[],labels:[],milestone:null});
const controls=[issue('I_A',51,'Control A','A'),issue('I_B',52,'Control B','B'),issue('I_C',53,'Control C','C')];
const fresh=issue('I_D',54,title,body),status=(name='Todo',optionId='todo',color='GRAY')=>({type:'ProjectV2ItemFieldSingleSelectValue',name,optionId,color});
const item=(id,content)=>({id,archived:false,content:structuredClone(content),projectFieldValues:{[fieldId]:status()}});
const placement=i=>({projectId,itemId:i,archived:false});
const fact=(r,place=null)=>({id:r.id,complete:true,state:'OPEN',stateReason:null,closedAt:null,relationshipsEmpty:true,placements:place?[placement(place)]:[]});
const date='2030-01-01T00:00:00Z',start=Date.parse(date),closeAt='2030-01-01T00:01:00Z';
async function fixture(tt,{kind='create',failure='none',transport='direct',readDelay=0,afterWriteReadback}={}){
 let time=start,mono=0,writes=0,claimed=false,converge=false;const state={complete:true,workflowScopeVerified:true,project:{id:projectId,owner,number:9002,visibility:'PRIVATE',closed:false},repository:{id:repositoryId,owner,name:repo,visibility:'PRIVATE',archived:false,hasIssuesEnabled:true},repositoryRecords:structuredClone(controls),items:[item('PVTI_A',controls[0]),item('PVTI_C',controls[2])],fields:[{id:fieldId,name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,options:[{id:'todo',name:'Todo',color:'GRAY'},{id:'done',name:'Done',color:'GREEN'}]},{id:dateField,name:'Implemented',dataType:'DATE',isIssueField:false}],views:[{id:'PVTV_A'}],workflows:[{id:'PWF_A'},{id:'PWF_C'}],issueFacts:[fact(controls[0],'PVTI_A'),fact(controls[1]),fact(controls[2],'PVTI_C')],labelCatalog:[{id:'LA_EXISTING',name:'Existing'}],statusUpdates:[]};
 if(kind==='close'){state.repositoryRecords.push(structuredClone(fresh));state.items.push(item('PVTI_D',fresh));state.issueFacts.push(fact(fresh,'PVTI_D'));}
 const target={operation:kind==='create'?'gh_issue_create':'gh_issue_close',owner,repo,projectId,number:9002,repositoryId,title,body,controlIds:controls.map(x=>x.id),controlItemIds:['PVTI_A','PVTI_C'],baselineDigest:lifecycleSnapshotDigest(state),statusFieldId:fieldId,todoOptionId:'todo',doneOptionId:'done',...(kind==='close'?{issueId:fresh.id,issueNumber:fresh.number,projectItemId:'PVTI_D',createIntentKey:'a'.repeat(64),membershipIntentKey:'b'.repeat(64)}:{})};
 const now=()=>time,verifyScope=async(scope,scopeFingerprint)=>({verified:true,qualificationOnly:true,productionExcluded:true,scope,scopeFingerprint,auditId:'c'.repeat(64),expiresAt:start+600000});
 const verifyAudit=async({scopeFingerprint})=>({verified:true,auditId:'c'.repeat(64),scopeFingerprint,noExternalReceivers:failure!=='receiver',noRepositoryAutoAdd:failure!=='autoadd',noAutoArchive:failure!=='archive',issueStatusSyncDisabled:failure!=='sync',exactItemAddedTodo:true,exactItemClosedDone:failure!=='missing workflow',autoCloseNoAdditionalEffect:true,noExtraPlacementOrRelationship:true,operationEvent:kind==='create'?'issues.opened':'issues.closed',pollingReviewed:true});
 const verifyPrerequisites=async()=>({...target,createVerified:failure!=='missing create receipt',membershipVerified:failure!=='missing membership receipt'});
 const dir=mkdtempSync(join(tmpdir(),'lifecycle-offline-')),durable=openCanaryJournal(dir);tt.after(()=>{durable.close();rmSync(dir,{recursive:true,force:true});});
 if(kind==='close'&&failure!=='missing durable receipt'){for(const key of [target.createIntentKey,target.membershipIntentKey]){await durable.claim(key);await durable.finish(key,'verified');}}
 const journal={state:k=>durable.state(k),claim:async k=>{const r=await durable.claim(k);claimed=r;if(failure==='expiry claim')time=start+180001;if(failure==='rollback claim')time=start-1;return r},finish:(k,s)=>durable.finish(k,s)};
 const syntheticNative=(q,flags)=>{writes++;
  if(kind==='create'){assert.equal(q,CREATE_ISSUE_MUTATION);assert.deepEqual(flags,['-f','repository='+repositoryId,'-f','title='+title,'-f','body='+body]);state.repositoryRecords.push(structuredClone(fresh));state.issueFacts.push(fact(fresh));if(failure==='auto membership'){state.items.push(item('PVTI_D',fresh));state.issueFacts.at(-1).placements=[placement('PVTI_D')];}}
  else{if(failure!=='future close')time=Date.parse(closeAt);assert.equal(q,CLOSE_ISSUE_MUTATION);assert.deepEqual(flags,['-f','issue='+fresh.id]);state.repositoryRecords.at(-1).state='CLOSED';state.items.at(-1).content.state='CLOSED';Object.assign(state.issueFacts.at(-1),{state:'CLOSED',stateReason:'COMPLETED',closedAt:closeAt});if(failure==='convergence')converge=true;else if(failure!=='workflow missing')state.items.at(-1).projectFieldValues[fieldId]=status('Done','done','GREEN');if(failure==='date collateral')state.items.at(-1).projectFieldValues[dateField]={type:'ProjectV2ItemFieldDateValue',date:'2030-01-01'};}
  if(failure==='control collateral')state.repositoryRecords[0].title='Unexpected';if(failure==='lost')throw Error('no acknowledgement');
  return {data:{[kind==='create'?'createIssue':'closeIssue']:{issue:{id:failure==='wrong ack'?'I_OTHER':fresh.id,number:fresh.number,title,body,url:fresh.url,state:kind==='create'?'OPEN':'CLOSED',stateReason:kind==='create'?null:'COMPLETED',closedAt:kind==='create'?null:closeAt,repository:{id:repositoryId}}}}};
 };
 const trustedScope=await mintDisposableLifecycleScope({fixedScope:target,verifyScope,now,monotonicNow:()=>mono});
 const native=transport==='api'?new GitHubApiBackend({token:'SYNTHETIC_OFFLINE',request({body}){return syntheticNative(body.query,Object.entries(body.variables).flatMap(([k,v])=>['-f',k+'='+v]))}}):transport==='cli'?new GhCliBackend({spawn(cmd,argv){assert.equal(cmd,'gh');return{status:0,stdout:JSON.stringify(syntheticNative(argv[3].slice(6),argv.slice(4))),stderr:''}}}):{gql:(q,...flags)=>syntheticNative(q,flags)};
 const backend=createDisposableLifecycleNativeTransport({trustedScope,nativeBackend:native,journal});
 const readState=async()=>{if(writes&&afterWriteReadback)await afterWriteReadback();time+=readDelay;mono+=readDelay;if(claimed&&failure==='expiry read')time=start+180001;if(claimed&&failure==='rollback read')time=start-1;return structuredClone(state)};
 const config={trustedScope,target,readState,verifyAudit,verifyPrerequisites,backend,journal,delay:async()=>{if(converge){state.items.at(-1).projectFieldValues[fieldId]=status('Done','done','GREEN');converge=false;}}};
 const make=()=>prepareDisposableLifecyclePlan(config);
 return {state,target,config,make,journal,now,writes:()=>writes,advance:ms=>{time+=ms;if(ms>0)mono+=ms;},advanceMonotonic:ms=>{mono+=ms;},setReadDelay:ms=>{readDelay=ms}};
}
async function run(f){const {plan,writer}=await f.make();const args=plan.validate(plan.operation,plan.operation==='gh_issue_create'?{owner,repo,title,body}:{owner,repo,number:fresh.number,reason:'completed',confirm:true});const d=mintApprovalDeadline(start+180000,f.now);await assert.rejects(writer(plan.operation,args,d),/claim/);await f.journal.claim(plan.intentKey);let ack;try{ack=await writer(plan.operation,args,d)}catch{}let verified=false;try{verified=plan.verifyAcknowledgement(ack,await plan.read())}catch{}await f.journal.finish(plan.intentKey,verified?'verified':'uncertain');return {plan,writer,args,d,verified};}
for(const kind of ['create','close'])test('exact '+kind+' with native GraphQL fixture, durable claim, immutable controls and replay refusal',async tt=>{const f=await fixture(tt,{kind}),before=structuredClone(f.state),x=await run(f);assert.equal(x.verified,true);assert.equal(await f.journal.state(x.plan.intentKey),'verified');assert.ok(isAuditedDisposableLifecycleBinding(x.plan,x.writer,f.journal));assert.equal(f.writes(),1);assert.deepEqual(f.state.repositoryRecords.slice(0,3),before.repositoryRecords.slice(0,3));assert.deepEqual(f.state.items.slice(0,2),before.items.slice(0,2));assert.equal(f.state.issueFacts[1].placements.length,0);if(kind==='close')assert.equal(f.state.items.at(-1).projectFieldValues[dateField],undefined);await assert.rejects(x.writer(x.plan.operation,x.args,x.d));assert.equal(f.writes(),1);});
for(const failure of ['lost','wrong ack','auto membership','control collateral','expiry claim','expiry read'])test('create '+failure+' is uncertain and never retries',async tt=>{const f=await fixture(tt,{failure}),x=await run(f);assert.equal(x.verified,false);assert.equal(f.writes(),failure.startsWith('expiry')?0:1);assert.equal(await f.journal.state(x.plan.intentKey),'uncertain');await assert.rejects(x.writer(x.plan.operation,x.args,x.d));});
for(const failure of ['lost','wrong ack','workflow missing','date collateral','control collateral','expiry read','future close'])test('close '+failure+' is uncertain and never retries',async tt=>{const f=await fixture(tt,{kind:'close',failure}),x=await run(f);assert.equal(x.verified,false);assert.equal(f.writes(),failure==='expiry read'?0:1);assert.equal(await f.journal.state(x.plan.intentKey),'uncertain');});
test('bounded read-only convergence: actual closed reason and exact Done only',async tt=>{const f=await fixture(tt,{kind:'close',failure:'convergence'}),x=await run(f);assert.equal(x.verified,true);assert.equal(f.writes(),1);assert.equal(f.state.issueFacts.at(-1).closedAt,closeAt);});
for(const failure of ['receiver','autoadd','archive','sync','missing workflow','missing create receipt','missing membership receipt','missing durable receipt'])test('close preflight blocks '+failure,async tt=>{const f=await fixture(tt,{kind:'close',failure});await assert.rejects(f.make());assert.equal(f.writes(),0);});
test('scope copy, changed target, control issue closure and default gate all refuse',async tt=>{const f=await fixture(tt,{kind:'close'});await assert.rejects(prepareDisposableLifecyclePlan({...f.config,trustedScope:{...f.config.trustedScope}}));await assert.rejects(prepareDisposableLifecyclePlan({...f.config,target:{...f.target,issueId:controls[0].id}}));const gate=createExactWriteGate({resolveScope:async()=>({allowed:true,fingerprint:'fixture'}),verifyDecision:async()=>true,invoke:async()=>{throw Error('must not write')}});for(const op of ['gh_issue_create','gh_issue_close'])await assert.rejects(gate.begin({principal:'fixture',audience:'fixture'},op,{}),/locked/);assert.equal(f.writes(),0);});

test('disposable text rejects mentions, references and URLs',async tt=>{const f=await fixture(tt);for(const body of ['Notify @someone','Fixes #99','Visit https://example.invalid','<img>'])await assert.rejects(prepareDisposableLifecyclePlan({...f.config,target:{...f.target,body}}));assert.equal(f.writes(),0);});

const origin='https://fixture.invalid',rpID='fixture.invalid',ctx={principal:'synthetic-owner',audience:'lifecycle-review'},ownerAuthority=Object.freeze({});
async function signedRoute(tt,options={}){
 const f=await fixture(tt,options),r=await f.make(),key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),credentialId=randomBytes(16).toString('base64url'),publicKey=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));let counter=0;
 const progress=createExactReviewProgress({now:f.now});
 const config={...r,origin,rpID,...ctx,authenticateCaller:async s=>s===ownerAuthority?ctx:null,authenticateOperator:async s=>s===ctx?ctx:null,getCredential:async c=>c.principal===ctx.principal&&c.audience===ctx.audience?{id:credentialId,publicKey,counter,transports:[]}:null,commitCounter:async(c,id,old,next)=>{if(c.principal!==ctx.principal||c.audience!==ctx.audience||id!==credentialId||counter!==old||next!==old+1)return false;counter=next;return true;},generateAuthenticationOptions,verifyAuthenticationResponse,now:f.now,ttlMs:180000,reviewProgress:progress};
 let entry=createExclusiveDisposableLifecycleOwnerEntry(config);const args=entry.validate(entry.operation,entry.operation==='gh_issue_create'?{owner,repo,title,body}:{owner,repo,number:fresh.number,reason:'completed',confirm:true});
 const qkey='d'.repeat(64),quarantine={state:async()=>await f.journal.state(qkey)!==null,mark:async()=>{if(await f.journal.state(qkey)===null)await f.journal.claim(qkey)}};
 const makeRegistry=()=>createFixedOwnerPlanRegistry({plans:[{entry,expectedArguments:args}],origin,now:f.now,proposalQuarantine:quarantine});let registry=makeRegistry();
 const authenticated=new WeakSet();let diagnostic='NOT_STARTED';
 const handler=()=>createOperatorReviewHandler({origin,workflow:registry,reviewProgress:progress,authenticateOperator:async req=>authenticated.has(req)?ctx:null,onDiagnostic:x=>{diagnostic=x;}});
 async function call(path,payload,auth=true,extra={}){const req=Readable.from(payload===undefined?[]:[Buffer.from(JSON.stringify(payload))]);Object.assign(req,{url:path,method:payload===undefined?'GET':'POST',headers:{host:rpID,origin,'content-type':'application/json',...extra}});if(auth)authenticated.add(req);const headers={},res={setHeader(k,v){headers[k]=v;},end(v){this.body=v;}};await handler()(req,res);let data;try{data=JSON.parse(res.body)}catch{data=res.body}return{code:res.statusCode,headers,data};}
 function assertion(v,{challenge=v.options.challenge,usedOrigin=origin,userVerified=true}={}){const h=b=>createHash('sha256').update(b).digest(),data=Buffer.from(JSON.stringify({type:'webauthn.get',challenge,origin:usedOrigin,crossOrigin:false})),c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([h(rpID),Buffer.from([userVerified?5:1]),c]);return{id:credentialId,rawId:credentialId,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:data.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,h(data)]),key.privateKey).toString('base64url')}};}
 return {...f,r,get entry(){return entry},args,config,call,assertion,progress,get counter(){return counter},get diagnostic(){return diagnostic},request:(a=args,s=ownerAuthority,n=entry.operation)=>registry.request(s,n,a),restart:()=>{entry=createExclusiveDisposableLifecycleOwnerEntry(config);registry=makeRegistry()},quarantined:()=>registry.isQuarantined()};
}
for(const kind of ['create','close'])for(const transport of ['api','cli'])test('actual signed '+kind+' via '+transport+' native callback and isolated owner review',async tt=>{
 const f=await signedRoute(tt,{kind,transport}),op=f.entry.operation;assert.throws(()=>createExclusiveDisposableLifecycleOwnerEntry({...f.config,plan:{...f.r.plan}}),/binding/);assert.throws(()=>createExclusiveDisposableLifecycleOwnerEntry({...f.config,writer:async()=>({ok:true})}),/binding/);assert.throws(()=>createExclusiveDisposableLifecycleOwnerEntry({...f.config,enableIsolatedDateField:true}),/capability/);
 await assert.rejects(f.request({...f.args,owner:'OTHER'}));await assert.rejects(f.request(f.args,ownerAuthority,op==='gh_issue_create'?'gh_issue_close':'gh_issue_create'));assert.equal(f.writes(),0);
 const denied=await f.request(),dp='/api/operator/review/'+denied.id;
 assert.equal((await f.call(dp)).code,200);assert.equal((await f.call(dp+'/decision',{decision:'deny'})).data.status,'denied');assert.equal(f.writes(),0);assert.equal(await f.journal.state(f.r.plan.intentKey),null);await assert.rejects(f.request(),/consumed|confirmed/);
 // Fresh trusted session is required after explicit denial. Reuse the same
 // immutable audit/window and no claimed intent; never automatic replay.
 const g=await signedRoute(tt,{kind,transport}),q=await g.request(),path='/api/operator/review/'+q.id;assert.equal(q.mutated,false);assert.equal(g.writes(),0);assert.equal((await g.call(path,undefined,false)).code,401);const page=await g.call('/approval/'+q.id);assert.equal(page.code,200);assert.match(page.data,/Review one GitHub change/);
 const read=await g.call(path);assert.equal(read.code,200);assert.deepEqual(read.data.arguments,g.args);assert.equal(read.data.display.repository,owner+'/'+repo);assert.equal(read.data.display.title,title);assert.equal(read.data.display.body,body);assert.equal(read.data.display.operation,op);assert.equal(read.headers['Cache-Control'],'no-store');
 const sig=g.assertion(read.data);assert.equal((await g.call(path+'/decision',{decision:'approve',assertion:sig},false)).code,401);assert.equal((await g.call(path+'/decision',{decision:'approve',assertion:sig},true,{'sec-fetch-site':'cross-site'})).code,403);assert.equal(g.writes(),0);
 assert.equal((await g.call(path+'/decision',{decision:'approve',assertion:sig})).data.status,'executed');assert.equal(g.writes(),1);assert.equal(g.counter,1);assert.equal(await g.journal.state(g.r.plan.intentKey),'verified');assert.equal((await g.call(path+'/progress')).data.stage,'verified');assert.equal((await g.call(path+'/decision',{decision:'approve',assertion:sig})).code,409);assert.equal(g.writes(),1);g.restart();await assert.rejects(g.request());
 // Backend acknowledgement and independent native state are exact; only the
 // disposal fixture changes, including expected Done but no date field at close.
 assert.equal(g.state.issueFacts.find(x=>x.id===controls[1].id).placements.length,0);assert.deepEqual(g.state.repositoryRecords.slice(0,3),controls);if(kind==='close'){assert.equal(g.state.issueFacts.at(-1).stateReason,'COMPLETED');assert.equal(g.state.items.at(-1).projectFieldValues[fieldId].name,'Done');assert.equal(g.state.items.at(-1).projectFieldValues[dateField],undefined);}else assert.equal(g.state.items.length,2);
});
for(const [kind,failure] of [['create','lost'],['create','wrong ack'],['create','auto membership'],['close','date collateral'],['close','workflow missing'],['close','expiry claim'],['close','expiry read']])test('signed owner '+kind+' '+failure+' locks uncertain intent, no retry',async tt=>{const f=await signedRoute(tt,{kind,failure,transport:'api'}),q=await f.request(),path='/api/operator/review/'+q.id,v=(await f.call(path)).data;assert.equal((await f.call(path+'/decision',{decision:'approve',assertion:f.assertion(v)})).data.status,'uncertain');assert.equal(await f.journal.state(f.r.plan.intentKey),'uncertain');assert.equal(await f.quarantined(),true);assert.equal(f.writes(),failure.startsWith('expiry')?0:1);f.restart();await assert.rejects(f.request());});
for(const alteration of ['challenge','origin','uv','expiry'])test('signature '+alteration+' fails closed without native claim',async tt=>{const f=await signedRoute(tt,{transport:'cli'}),q=await f.request(),path='/api/operator/review/'+q.id,v=(await f.call(path)).data;if(alteration==='expiry')f.advance(180001);const sig=f.assertion(v,alteration==='challenge'?{challenge:'wrong'}:alteration==='origin'?{usedOrigin:'https://wrong.invalid'}:alteration==='uv'?{userVerified:false}:{});assert.equal((await f.call(path+'/decision',{decision:'approve',assertion:sig})).code,409);assert.equal(f.writes(),0);assert.equal(await f.journal.state(f.r.plan.intentKey),null);});

test('native transport brand cannot be copied, substituted, reused with another exact scope or journal',async tt=>{const f=await fixture(tt),g=await fixture(tt);const base=f.config;
 for(const patch of [{backend:{...base.backend}},{backend:{gqlWithApprovalDeadline:async()=>{throw Error('must not invoke')}}},{backend:g.config.backend},{journal:g.journal},{trustedScope:g.config.trustedScope}])await assert.rejects(prepareDisposableLifecyclePlan({...base,...patch}),/branded deadline transport/);
 const valid=await f.make();assert.equal(valid.plan.operation,'gh_issue_create');assert.equal(f.writes(),0);assert.equal(g.writes(),0);
});

test('fixture scope mint explicitly excludes production',async tt=>{const f=await fixture(tt);for(const productionExcluded of [false,undefined])await assert.rejects(mintDisposableLifecycleScope({fixedScope:f.target,now:f.now,verifyScope:async(scope,scopeFingerprint)=>({verified:true,qualificationOnly:true,productionExcluded,scope,scopeFingerprint,auditId:'a'.repeat(64),expiresAt:start+600000})}),/fresh bounded audit/);});

test('actual audited issue creation preparation timing and status are host-owned and not approval',async tt=>{
 const f=await signedRoute(tt,{transport:'api'}),status=f.entry.preparationStatus();
 assert.equal(status.available,true);assert.equal(status.diagnostic,'NOT_STARTED');assert.equal(status.approvalTtlMs,180000);assert.equal(status.prepareBefore,status.auditExpiresAt-300000-status.prepareBudgetMs);assert.equal(f.writes(),0);
 assert.throws(()=>createExclusiveDisposableLifecycleOwnerEntry({...f.config,ttlMs:180001}));
 assert.throws(()=>createExclusiveDisposableLifecycleOwnerEntry({...f.config,now:()=>f.now()}));
 const q=await f.request(),current=f.entry.preparationStatus();assert.equal(current.available,false);assert.equal(current.diagnostic,'REVIEW_PREPARED');assert.equal(current.pendingExpiresAt,q.expiresAt);assert.equal(f.writes(),0);
 const path='/api/operator/review/'+q.id,v=(await f.call(path)).data;
 assert.equal((await f.call(path+'/decision',{decision:'approve',assertion:f.assertion(v)})).data.status,'executed');
 assert.equal(f.entry.preparationStatus().available,false);assert.equal(f.entry.preparationStatus().diagnostic,'DECISION_VERIFIED');assert.equal(f.writes(),1);const statusAfter=await f.entry.decisionStatus();assert.equal(statusAfter.intentState,'verified');assert.equal(statusAfter.pendingExpiresAt,null);
});
test('closed preparation cutoff refuses without a proposal or intended mutation',async tt=>{
 const f=await signedRoute(tt),s=f.entry.preparationStatus();f.advance(s.prepareBefore-f.now());
 assert.equal(f.entry.preparationStatus().diagnostic,'PREPARE_WINDOW_CLOSED');assert.equal(f.entry.preparationStatus().available,false);
 await assert.rejects(f.entry.bridge.request(ownerAuthority,f.entry.operation,f.args),/Preparation window closed/);
 assert.equal(f.writes(),0);assert.equal(await f.journal.state(f.r.plan.intentKey),null);
 f.advance(-1);assert.equal(f.entry.preparationStatus().available,false);
});
test('slow independent measurement refuses before constructing a plan; late prepare is not an approval and is quarantined',async tt=>{
 const slow=await fixture(tt,{readDelay:26000});
 await assert.rejects(slow.make(),/approval budget exceeds/);assert.equal(slow.writes(),0);
 const late=await signedRoute(tt);
 late.setReadDelay(160000);
 await assert.rejects(late.request());assert.equal(late.entry.preparationStatus().diagnostic,'PREPARE_OUTCOME_UNCONFIRMED');
 assert.equal(await late.quarantined(),true);assert.equal(late.writes(),0);assert.equal(await late.journal.state(late.r.plan.intentKey),null);
});
test('trusted clock rollback disables further preparation instead of extending the cutoff',async tt=>{
 const f=await signedRoute(tt);assert.equal(f.entry.preparationStatus().available,true);f.advance(-1);
 assert.equal(f.entry.preparationStatus().available,false);await assert.rejects(f.entry.bridge.request(ownerAuthority,f.entry.operation,f.args));assert.equal(f.writes(),0);
});

test('rollback before first preparation status permanently invalidates the measured scope',async tt=>{
 const f=await signedRoute(tt);f.advance(-1);
 assert.equal(f.entry.preparationStatus().available,false);f.advance(1);
 assert.equal(f.entry.preparationStatus().available,false);
 await assert.rejects(f.request());assert.equal(f.writes(),0);assert.equal(await f.journal.state(f.r.plan.intentKey),null);
});
test('rollback while pending invalidates review and signed decision even after wall-clock recovery',async tt=>{
 const f=await signedRoute(tt,{transport:'api'}),q=await f.request(),path='/api/operator/review/'+q.id,v=(await f.call(path)).data;
 assert.equal(f.entry.preparationStatus().diagnostic,'REVIEW_PREPARED');
 f.advance(-1);assert.equal(f.entry.preparationStatus().available,false);
 f.advance(1);assert.equal(f.entry.preparationStatus().available,false);
 assert.equal((await f.call(path)).code,409);
 assert.equal((await f.call(path+'/decision',{decision:'approve',assertion:f.assertion(v)})).code,409);
 assert.equal(f.writes(),0);assert.equal(await f.journal.state(f.r.plan.intentKey),null);
});
test('monotonic elapsed time enforces original decision deadline even while wall time stalls',async tt=>{
 const f=await signedRoute(tt),q=await f.request(),path='/api/operator/review/'+q.id,v=(await f.call(path)).data;
 f.advanceMonotonic(180001);
 assert.equal(f.entry.preparationStatus().diagnostic,'REVIEW_UNAVAILABLE');
 assert.equal((await f.call(path+'/decision',{decision:'approve',assertion:f.assertion(v)})).code,409);
 assert.equal(f.writes(),0);assert.equal(await f.journal.state(f.r.plan.intentKey),null);
});

test('expired pending review cannot be restored by wall-clock rollback',async tt=>{
 const f=await signedRoute(tt),q=await f.request(),path='/api/operator/review/'+q.id,v=(await f.call(path)).data;
 f.advance(180001);assert.equal(f.entry.preparationStatus().diagnostic,'REVIEW_UNAVAILABLE');
 f.advance(-180001);assert.equal(f.entry.preparationStatus().available,false);
 assert.equal((await f.call(path+'/decision',{decision:'approve',assertion:f.assertion(v)})).code,409);
 assert.equal(f.writes(),0);assert.equal(await f.journal.state(f.r.plan.intentKey),null);
});
test('rollback during signed scope revalidation refuses before claim',async tt=>{
 const f=await signedRoute(tt),q=await f.request(),path='/api/operator/review/'+q.id,v=(await f.call(path)).data;
 f.setReadDelay(-1);
 assert.equal((await f.call(path+'/decision',{decision:'approve',assertion:f.assertion(v)})).code,409);
 assert.equal(f.writes(),0);assert.equal(await f.journal.state(f.r.plan.intentKey),null);
});
for(const failure of ['rollback claim','rollback read'])test('rollback during '+failure.slice(9)+' has zero writes and an uncertain durable claim with no retry',async tt=>{
 const f=await signedRoute(tt,{failure,transport:'api'}),q=await f.request(),path='/api/operator/review/'+q.id,v=(await f.call(path)).data;
 const result=await f.call(path+'/decision',{decision:'approve',assertion:f.assertion(v)});
 assert.ok(result.code===409||result.data.status==='uncertain');assert.equal(f.writes(),0);
 assert.equal(await f.journal.state(f.r.plan.intentKey),'uncertain');assert.equal(await f.quarantined(),true);
 await assert.rejects(f.request());assert.equal(f.writes(),0);
});

test('scope clock invalidation survives owner-entry recreation and direct gate rejects alternative clocks',async tt=>{
 const f=await signedRoute(tt);assert.equal(f.entry.preparationStatus().available,true);f.advance(-1);
 assert.equal(f.entry.preparationStatus().available,false);f.advance(1);f.restart();
 assert.equal(f.entry.preparationStatus().available,false);
 assert.throws(()=>createExactWriteGate({isolatedDisposableLifecyclePlan:f.r.plan,now:f.now,ttlMs:180000,resolveScope:async()=>({allowed:true,fingerprint:'synthetic'}),verifyDecision:async()=>true,invoke:async()=>{throw Error('must not invoke');}}),/approval clock/);
 await assert.rejects(f.request());assert.equal(f.writes(),0);assert.equal(await f.journal.state(f.r.plan.intentKey),null);
});

test('scope verification itself is bounded by the anchored clock before its first await',async tt=>{
 const f=await fixture(tt);const time=f.now();
 await assert.rejects(mintDisposableLifecycleScope({fixedScope:f.target,now:f.now,monotonicNow:()=>0,verifyScope:async(scope,scopeFingerprint)=>{f.advance(-1);return{verified:true,qualificationOnly:true,productionExcluded:true,scope,scopeFingerprint,auditId:'a'.repeat(64),expiresAt:time+600000};}}),/rollback/);
 assert.equal(f.writes(),0);
});

test('valid signed issue decision, delayed readback and foreground status remain distinct from expired review',async tt=>{
 let release,entered,observations=0;const hold=new Promise(r=>{release=r}),readback=new Promise(r=>{entered=r});tt.after(()=>release());
 const f=await signedRoute(tt,{transport:'api',afterWriteReadback:async()=>{if(++observations>=3){entered();await hold}}}),q=await f.request(),path='/api/operator/review/'+q.id,v=(await f.call(path)).data;
 const decision=f.call(path+'/decision',{decision:'approve',assertion:f.assertion(v)});
 await readback;
 assert.equal(f.writes(),1);assert.equal(await f.journal.state(f.r.plan.intentKey),'claimed');
 assert.equal(f.entry.preparationStatus().diagnostic,'DECISION_IN_PROGRESS');assert.equal(f.entry.preparationStatus().pendingExpiresAt,null);
 const mid=await f.entry.decisionStatus();assert.equal(mid.diagnostic,'DECISION_IN_PROGRESS_OR_UNCONFIRMED');assert.equal(mid.intentState,'claimed');assert.equal(mid.available,false);
 assert.equal((await f.call(path+'/progress')).data.stage,'readback');
 f.advance(180001);const elapsed=await f.entry.decisionStatus();assert.equal(elapsed.diagnostic,'DECISION_IN_PROGRESS_OR_UNCONFIRMED');assert.equal(elapsed.pendingExpiresAt,null);assert.equal(elapsed.available,false);
 await assert.rejects(f.request());
 release();assert.equal((await decision).data.status,'executed');
 const end=await f.entry.decisionStatus();assert.equal(end.diagnostic,'DECISION_VERIFIED');assert.equal(end.intentState,'verified');assert.equal(end.available,false);assert.equal(end.pendingExpiresAt,null);
 assert.equal((await f.call(path+'/progress')).data.stage,'verified');assert.equal(f.writes(),1);
 assert.equal((await f.call(path+'/decision',{decision:'approve',assertion:f.assertion(v)})).code,409);assert.equal(f.writes(),1);
 f.restart();const restart=await f.entry.decisionStatus();assert.equal(restart.diagnostic,'DECISION_VERIFIED');assert.equal(restart.available,false);await assert.rejects(f.request());assert.equal(f.writes(),1);
});
test('actually elapsed and never-claimed review reports expiry only after the exact intent journal proves null',async tt=>{
 const f=await signedRoute(tt),q=await f.request(),path='/api/operator/review/'+q.id,v=(await f.call(path)).data;
 f.advance(180001);const s=await f.entry.decisionStatus();assert.equal(s.diagnostic,'REVIEW_EXPIRED_UNCLAIMED');assert.equal(s.intentState,null);assert.equal(s.pendingExpiresAt,null);assert.equal(s.available,false);
 assert.equal((await f.call(path+'/decision',{decision:'approve',assertion:f.assertion(v)})).code,409);assert.equal(await f.journal.state(f.r.plan.intentKey),null);assert.equal(f.writes(),0);await assert.rejects(f.request());
});
test('uncertain and denied decision never appear as expired nor enable another preparation',async tt=>{
 const f=await signedRoute(tt,{transport:'api',failure:'lost'}),q=await f.request(),path='/api/operator/review/'+q.id,v=(await f.call(path)).data;
 assert.equal((await f.call(path+'/decision',{decision:'approve',assertion:f.assertion(v)})).data.status,'uncertain');
 f.advance(180001);const s=await f.entry.decisionStatus();assert.equal(s.diagnostic,'DECISION_OUTCOME_UNCONFIRMED');assert.equal(s.intentState,'uncertain');assert.equal(s.available,false);assert.equal(f.writes(),1);
 const d=await signedRoute(tt),a=await d.request(),p='/api/operator/review/'+a.id;assert.equal((await d.call(p+'/decision',{decision:'deny'})).data.status,'denied');
 d.advance(180001);const denied=await d.entry.decisionStatus();assert.equal(denied.diagnostic,'DECISION_DENIED');assert.equal(denied.intentState,null);assert.equal(denied.available,false);assert.equal(d.writes(),0);
});
