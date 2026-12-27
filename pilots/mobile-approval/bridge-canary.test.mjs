import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createOperatorReviewHandler} from './operator-routes.mjs';
import {createStatusApprovalBridge} from './bridge-canary.mjs';
import {createFixedStatusWriter,STATUS_MUTATION} from './fixed-status-writer.mjs';
import {GitHubApiBackend} from '../../lib/github-backend.mjs';
import {generateKeyPairSync,createHash,sign,randomBytes} from 'node:crypto';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
const origin='https://approval.example.test',rpID='approval.example.test',principal='fixture-owner',audience='fixture-tunnel';
const ctx={principal,audience};const caller={},operator={...ctx},unknown={};
const target={owner:'fixture-org',projectId:'P',itemId:'I',fieldId:'F',from:'TODO',to:'PROGRESS'};
const op='gh_project_item_edit',args={projectId:'P',itemId:'I',fieldId:'F',valueType:'single_select',value:'PROGRESS'};
const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'});
const publicKey=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
const id=randomBytes(16).toString('base64url'),sha=b=>createHash('sha256').update(b).digest();
function signed(v,counter=1){const clientData=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:v.options.challenge,origin,crossOrigin:false}));const n=Buffer.alloc(4);n.writeUInt32BE(counter);const auth=Buffer.concat([sha(rpID),Buffer.from([5]),n]);return{id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:clientData.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,sha(clientData)]),key.privateKey).toString('base64url')}}}
function setup({loseAck=false,noChange=false,expireOnClaim=false,withFixedNative=false,expireDuringNativeRead=false}={}){
 let value='TODO',counter=0,calls=0,reads=0,t=Date.now(),scopeBad=false,claimed=false;
 const journal={claim:async()=>{if(claimed)return false;claimed='claimed';if(expireOnClaim)t+=61_000;return true;},finish:async(k,result)=>{claimed=result;return true;},state:async()=>claimed||null};
 const readCurrent=async()=>{reads++;if(expireDuringNativeRead&&claimed==='claimed')t+=61_000;return{...target,owner:scopeBad?'wrong':target.owner,valueType:'single_select',optionIds:['TODO','PROGRESS'],value};};
 const fakeWrite=async(n,a)=>{assert.equal(n,op);assert.deepEqual(a,args);calls++;if(!noChange)value='PROGRESS';if(loseAck)throw Error('ack lost');return{ok:true,itemId:target.itemId};};
 const writeOnce=withFixedNative?createFixedStatusWriter({target,journal,readCurrent,backend:new GitHubApiBackend({token:'SYNTHETIC_FIXTURE_ONLY',request({body}){
  assert.equal(body.query,STATUS_MUTATION);assert.deepEqual(body.variables,{project:target.projectId,item:target.itemId,field:target.fieldId,option:target.to});
  calls++;value=target.to;return {data:{updateProjectV2ItemFieldValue:{projectV2Item:{id:target.itemId}}}};
 }})}):fakeWrite;
 const flow=createStatusApprovalBridge({origin,rpID,principal,audience,target,journal,now:()=>t,authenticateCaller:async s=>s===caller?ctx:null,authenticateOperator:async s=>s===operator?ctx:null,
  generateAuthenticationOptions,verifyAuthenticationResponse,getCredential:async()=>({id,publicKey,counter}),commitCounter:async(c,k,old,next)=>{if(k!==id||counter!==old)return false;counter=next;return true;},
  readCurrent,writeOnce});
 return{flow,journal,calls:()=>calls,reads:()=>reads,value:()=>value,changeScope:()=>{scopeBad=true;},expire:()=>{t+=61_000;},request:()=>flow.request(caller,op,args),review:r=>flow.review(operator,r.id),approve:async r=>flow.decide(operator,r.id,{decision:'approve',assertion:signed(await flow.review(operator,r.id))})}
}
test('model request is preview-only and operator denial stays nonmutating',async()=>{const f=setup(),r=await f.request();assert.equal(r.mutated,false);assert.equal(f.calls(),0);assert.ok(r.approvalUrl.endsWith('/approval/'+r.id));await assert.rejects(f.flow.review(caller,r.id));assert.equal((await f.flow.decide(operator,r.id,{decision:'deny'})).status,'denied');assert.equal(f.calls(),0);await assert.rejects(f.approve(r));});
test('exact real signed assertion permits one mutation only with independent readback',async()=>{const f=setup(),r=await f.request(),v=await f.review(r);assert.deepEqual(v.arguments,args);const a=signed(v);const rs=await Promise.allSettled([f.flow.decide(operator,r.id,{decision:'approve',assertion:a}),f.flow.decide(operator,r.id,{decision:'approve',assertion:a})]);assert.equal(rs.filter(v=>v.status==='fulfilled').length,1);assert.equal(rs.find(v=>v.status==='fulfilled').value.status,'executed');assert.equal(f.calls(),1);assert.ok(f.reads()>=3);assert.equal(f.value(),'PROGRESS');await assert.rejects(f.request());});
test('untrusted context, changed target, other operation, model-provided consent and scope mismatch refused',async()=>{const f=setup();await assert.rejects(f.flow.request(unknown,op,args));await assert.rejects(f.flow.request(caller,op,{...args,value:'DONE'}));await assert.rejects(f.flow.request(caller,'gh_project_view_edit',args));await assert.rejects(f.flow.request(caller,op,{...args,approved:true}));const r=await f.request(),v=await f.review(r);await assert.rejects(f.flow.decide(caller,r.id,{decision:'approve',assertion:signed(v)}));f.changeScope();await assert.rejects(f.flow.decide(operator,r.id,{decision:'approve',assertion:signed(v)}));assert.equal(f.calls(),0);});
test('expired review refuses invocation',async()=>{const f=setup(),r=await f.request(),v=await f.review(r);f.expire();await assert.rejects(f.flow.decide(operator,r.id,{decision:'approve',assertion:signed(v)}));assert.equal(f.calls(),0);});
test('lost acknowledgement and wrong readback are uncertain, consumed, never retry',async()=>{for(const opts of [{loseAck:true},{noChange:true}]){const f=setup(opts),r=await f.request(),v=await f.review(r),a=signed(v);const d=await f.flow.decide(operator,r.id,{decision:'approve',assertion:a});assert.equal(d.status,'uncertain');assert.equal(d.retryAllowed,false);assert.equal(f.calls(),1);await assert.rejects(f.flow.decide(operator,r.id,{decision:'approve',assertion:a}));assert.equal(f.calls(),1);}});

test('authenticated private review route awaits exact proposal and submits passkey, with no model decision surface',async()=>{const f=setup(),p=await f.request(),handler=createOperatorReviewHandler({origin,workflow:f.flow,authenticateOperator:async req=>req.headers.cookie==='fixture=operator'?operator:null});async function call(url,method='GET',body='',cookie='fixture=operator'){const req=Readable.from([body]);req.url=url;req.method=method;req.headers={host:rpID,cookie,origin,'content-type':'application/json'};const res={setHeader(){},end(b){this.body=b}};await handler(req,res);return res;}const path='/api/operator/review/'+p.id;assert.equal((await call(path,'GET','','')).statusCode,401);assert.equal((await call('/approval/'+p.id)).statusCode,200);const v=JSON.parse((await call(path)).body);assert.deepEqual(v.arguments,args);const a=signed(v);assert.equal((await call(path+'/decision','POST',JSON.stringify({decision:'approve',assertion:a}),'')).statusCode,401);assert.equal(f.calls(),0);const r=await call(path+'/decision','POST',JSON.stringify({decision:'approve',assertion:a}));assert.equal(r.statusCode,200);assert.deepEqual(JSON.parse(r.body),{status:'executed'});assert.equal(f.calls(),1);assert.equal((await call(path+'/decision','POST',JSON.stringify({decision:'approve',assertion:a}))).statusCode,409);assert.equal(f.calls(),1)});

test('distinct fresh reviews cannot bypass claimed one-shot intent even after no change',async()=>{const f=setup({noChange:true}),r=await f.request(),again=await f.request(),v=await f.review(r),v2=await f.review(again);assert.notEqual(again.id,r.id);const result=await f.flow.decide(operator,r.id,{decision:'approve',assertion:signed(v,1)});assert.equal(result.status,'uncertain');assert.equal(f.calls(),1);await assert.rejects(f.flow.decide(operator,again.id,{decision:'approve',assertion:signed(v2,2)}),/already claimed/);await assert.rejects(f.request(),/already claimed/);assert.equal(f.calls(),1);});

test('approval expiry while durable claim is pending prevents status writer invocation',async()=>{
 const f=setup({expireOnClaim:true}),r=await f.request(),v=await f.review(r);
 const d=await f.flow.decide(operator,r.id,{decision:'approve',assertion:signed(v)});
 assert.equal(d.status,'uncertain');assert.equal(d.retryAllowed,false);assert.equal(f.calls(),0);assert.equal(f.value(),'TODO');
 assert.equal(await f.journal.state(),'uncertain');await assert.rejects(f.request(),/already claimed/);
});

test('real signed approval forwards original deadline through fixed native API fixture; read overrun never dispatches',async()=>{
 for(const expireDuringNativeRead of [false,true]){
  const f=setup({withFixedNative:true,expireDuringNativeRead}),r=await f.request(),v=await f.review(r);
  const d=await f.flow.decide(operator,r.id,{decision:'approve',assertion:signed(v)});
  assert.equal(d.status,expireDuringNativeRead?'uncertain':'executed');
  assert.equal(f.calls(),expireDuringNativeRead?0:1);assert.equal(f.value(),expireDuringNativeRead?'TODO':'PROGRESS');
  assert.equal(await f.journal.state(),expireDuringNativeRead?'uncertain':'verified');
  await assert.rejects(f.request(),/already claimed/);
 }
});
