import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {Readable} from 'node:stream';
import {createExactReviewProgress} from './exact-review-progress.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
import {createOperatorReviewHandler} from './operator-routes.mjs';
import {openCanaryJournal} from './canary-journal.mjs';
const origin='https://fixture.invalid',rpID='fixture.invalid',ctx={principal:'fixture-owner',audience:'fixture-progress'};
const op='gh_project_draft_edit',args={itemId:'PVTI_FIXTURE',title:'Fixture title'};
const deferred=()=>{let release;const promise=new Promise(r=>release=r);return{promise,release};};
const fixedId='00000000-0000-4000-8000-000000000000';
const snapshotKeys=['expiresAt','id','observedAt','sequence','stage','terminal'];
test('bounded progress store binds exact review and authenticated account, only valid transitions, no terminal inference after expiry/restart',()=>{
 let now=1000;const progress=createExactReviewProgress({now:()=>now,maxEntries:1,retentionMs:60000});
 const c={...ctx,id:fixedId,expiresAt:2000};assert.equal(progress.prepare(c),true);assert.equal(progress.prepare({...c,id:'11111111-1111-4111-8111-111111111111'}),false);
 assert.equal(progress.get({...ctx,audience:'wrong'},fixedId),null);
 assert.equal(progress.transition(c,'verified'),false);assert.deepEqual(Object.keys(progress.get(ctx,fixedId)).sort(),snapshotKeys);
 now=2000;assert.equal(progress.get(ctx,fixedId).stage,'expired');assert.equal(progress.transition(c,'decision_received'),false);
 now=1500;assert.equal(progress.get(ctx,fixedId).stage,'expired');
 now=62000;assert.equal(progress.get(ctx,fixedId),null);assert.equal(createExactReviewProgress({now:()=>now}).get(ctx,fixedId),null);
});
for(const outcome of ['verified','uncertain','finish-failure'])test('actual planned bridge and read-only route show exact signed/claimed/writer/readback/terminal: '+outcome,async tt=>{
 const dir=mkdtempSync(join(tmpdir(),'exact-progress-')),db=openCanaryJournal(dir);tt.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
 let time=1000,counter=0,changed=false,writes=0,reads=0;
 const progress=createExactReviewProgress({now:()=>time});
 const claimGate=deferred(),claimEntered=deferred(),writeGate=deferred(),writeEntered=deferred(),readGate=deferred(),readEntered=deferred();
 const intentKey='a'.repeat(64);
 const journal={state:k=>db.state(k),async claim(k){claimEntered.release();await claimGate.promise;return db.claim(k);},finish:(k,v)=>outcome==='finish-failure'?false:db.finish(k,v)};
 const keys=generateKeyPairSync('ed25519');
 const plan={operation:op,intentKey,display:{title:'Fixture'},validate(n,a){assert.equal(n,op);assert.deepEqual(a,args);return args;},async read(){reads++;if(changed){readEntered.release();await readGate.promise;}return{before:!changed,after:changed,fingerprint:'fixed-scope'};}};
 const bridge=createPlannedApprovalBridge({origin,rpID,principal:ctx.principal,audience:ctx.audience,plan,journal,reviewProgress:progress,now:()=>time,ttlMs:5000,authenticateCaller:async s=>s==='caller'?ctx:null,authenticateOperator:async s=>s,
  getCredential:async()=>({id:'fixture',publicKey:keys.publicKey,counter}),
  commitCounter:async(_c,id,old,next)=>{if(id!=='fixture'||old!==counter||next!==counter+1)return false;counter=next;return true;},
  generateAuthenticationOptions:async({challenge})=>({challenge:challenge.toString('base64url')}),
  verifyAuthenticationResponse:async({response,expectedChallenge,expectedOrigin,expectedRPID,credential})=>{const verified=response.challenge===expectedChallenge&&response.origin===expectedOrigin&&response.rpID===expectedRPID&&verify(null,Buffer.from(JSON.stringify([response.challenge,response.origin,response.rpID,response.counter])),credential.publicKey,Buffer.from(response.signature,'base64url'));return{verified,authenticationInfo:{userVerified:verified,newCounter:response.counter}};},
  writeOnce:async()=>{writes++;writeEntered.release();await writeGate.promise;changed=true;if(outcome==='uncertain')throw Error('lost acknowledgement');return{ok:true};}});
 const handler=createOperatorReviewHandler({origin,workflow:bridge,reviewProgress:progress,authenticateOperator:async req=>req.headers['fixture-auth']==='owner'?ctx:req.headers['fixture-auth']==='other'?{...ctx,principal:'other'}:null});
 const disabled=createOperatorReviewHandler({origin,workflow:bridge,authenticateOperator:async()=>ctx});
 async function call(path,payload,extra={},h=handler){const request=Readable.from(payload===undefined?[]:[Buffer.from(JSON.stringify(payload))]);Object.assign(request,{url:path,method:payload===undefined?'GET':'POST',headers:{host:rpID,origin,'content-type':'application/json','fixture-auth':'owner',...extra}});const response={headers:{},setHeader(k,v){this.headers[k]=v;},end(v){this.body=v;}};await h(request,response);return{code:response.statusCode,headers:response.headers,data:JSON.parse(response.body)};}
 const p=await bridge.request('caller',op,args),path='/api/operator/review/'+p.id;
 const stage=async expected=>{const r=await call(path+'/progress');assert.equal(r.code,200);assert.equal(r.headers['Cache-Control'],'no-store');assert.deepEqual(Object.keys(r.data).sort(),snapshotKeys);assert.equal(r.data.id,p.id);assert.equal(r.data.stage,expected);return r.data;};
 assert.equal((await stage('prepared')).terminal,false);
 assert.equal((await call(path+'/progress',undefined,{'fixture-auth':'other'})).code,409);
 assert.equal((await call(path+'/progress',undefined,{'fixture-auth':'none'})).code,401);
 assert.equal((await call(path+'/progress',undefined,{'sec-fetch-site':'cross-site'})).code,403);
 assert.equal((await call(path+'/progress',{})).code,405);
 assert.equal((await call(path+'/progress',undefined,{},disabled)).code,404);
 const review=(await call(path)).data;assert.equal(review.progressAvailable,true);
 const challenge=review.options.challenge,assertion={id:'fixture',type:'public-key',challenge,origin,rpID,counter:1,signature:sign(null,Buffer.from(JSON.stringify([challenge,origin,rpID,1])),keys.privateKey).toString('base64url')};
 const decision=call(path+'/decision',{decision:'approve',assertion});
 try{
  await claimEntered.promise;assert.equal((await stage('signed_verified')).terminal,false);assert.equal(await db.state(intentKey),null);
  claimGate.release();await writeEntered.promise;assert.equal(await db.state(intentKey),'claimed');const executing=await stage('executing');assert.equal(executing.sequence,5);assert.equal(writes,1);
  writeGate.release();await readEntered.promise;assert.equal((await stage('readback')).terminal,false);assert.equal(await db.state(intentKey),'claimed');
  readGate.release();const result=await decision;assert.equal(result.data.status,outcome==='verified'?'executed':'uncertain');
  const terminalStage=outcome==='verified'?'verified':'uncertain';const final=await stage(terminalStage);assert.equal(final.terminal,true);assert.equal(await db.state(intentKey),outcome==='finish-failure'?'claimed':terminalStage);assert.equal(writes,1);assert.ok(reads>=3);
  assert.equal((await call(path+'/decision',{decision:'approve',assertion})).code,409);assert.equal((await stage(terminalStage)).sequence,final.sequence);assert.equal(writes,1);
 }finally{claimGate.release();writeGate.release();readGate.release();}
});
