import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign,randomBytes} from 'node:crypto';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {createMobileApprovalWorkflow} from './workflow.mjs';
const origin='https://approval.example.test',rpID='approval.example.test';
const ctx={principal:'fixture-owner',audience:'fixture-plugin'};
const op='gh_project_item_edit',args={projectId:'fixture-P',itemId:'fixture-I',fieldId:'fixture-F',valueType:'single_select',value:'fixture-value'};
const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),other=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const jwk=key.publicKey.export({format:'jwk'});
const publicKey=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
const id=randomBytes(16).toString('base64url');
const sha=b=>createHash('sha256').update(b).digest();
function signedAssertion(v,{clientOrigin=origin,clientRP=rpID,uv=true,up=true,counter=1,credentialID=id,signingKey=key.privateKey,challenge=v.options.challenge}={}){
 const clientData=Buffer.from(JSON.stringify({type:'webauthn.get',challenge,origin:clientOrigin,crossOrigin:false}));
 const n=Buffer.alloc(4);n.writeUInt32BE(counter);
 const auth=Buffer.concat([sha(clientRP),Buffer.from([(up?1:0)|(uv?4:0)]),n]);
 const signature=sign('sha256',Buffer.concat([auth,sha(clientData)]),signingKey);
 return {id:credentialID,rawId:credentialID,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:clientData.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:signature.toString('base64url')}};
}
function setup({failStore=false,unenrolled=false}={}){
 let t=Date.now(),counter=0,mutations=0,scope='fixture-scope';
 const clock=()=>t;
 const flow=createMobileApprovalWorkflow({origin,rpID,now:clock,ttlMs:30000,
  generateAuthenticationOptions,verifyAuthenticationResponse,
  getCredential:async c=>!unenrolled&&c.principal===ctx.principal&&c.audience===ctx.audience?{id,publicKey,counter}:null,
  commitCounter:async(c,keyID,old,next)=>{if(failStore||keyID!==id||counter!==old)return false;counter=next;return true},
  resolveScope:async()=>({allowed:true,fingerprint:scope}),invoke:async()=>{mutations++;return {synthetic:true}}});
 return {flow,mutations:()=>mutations,counter:()=>counter,expire:()=>{t+=31000;},changeScope:()=>{scope='other';},
  submit:()=>flow.submit(ctx,op,args),review:r=>flow.review(ctx,r.id),decide:(r,assertion)=>flow.decide(ctx,r.id,{decision:'approve',assertion})};
}
test('no insecure origin or missing trust boundary',()=>assert.throws(()=>createMobileApprovalWorkflow({origin:'http://approval.example.test',rpID}),/HTTPS/));
test('request does not mutate; exact displayed action and actual signed passkey assertion applies once',async()=>{const f=setup(),r=await f.submit(),v=f.review(r);assert.equal(f.mutations(),0);assert.deepEqual(v.arguments,args);assert.equal(v.name,op);assert.equal(v.options.userVerification,'required');assert.equal(v.options.challenge,Buffer.from(v.digest,'hex').toString('base64url'));assert.deepEqual(await f.decide(r,signedAssertion(v)),{status:'executed',result:{synthetic:true}});assert.equal(f.counter(),1);assert.equal(f.mutations(),1);await assert.rejects(f.decide(r,signedAssertion(v)));assert.equal(f.mutations(),1)});
test('explicit deny no mutation; later assertion refused',async()=>{const f=setup(),r=await f.submit(),v=f.review(r);assert.deepEqual(await f.flow.decide(ctx,r.id,{decision:'deny'}),{status:'denied',mutated:false});await assert.rejects(f.decide(r,signedAssertion(v)));assert.equal(f.mutations(),0)});
test('actual WebAuthn rejects wrong origin, RP, wrong key, user verification/presence missing, wrong challenge or credential',async()=>{for(const opt of [{clientOrigin:'https://wrong.example.test'},{clientRP:'wrong.example.test'},{signingKey:other.privateKey},{uv:false},{up:false},{challenge:'incorrect'},{credentialID:'unknown'}]){const f=setup(),r=await f.submit(),v=f.review(r);await assert.rejects(f.decide(r,signedAssertion(v,opt)));assert.equal(f.mutations(),0);await assert.rejects(f.decide(r,signedAssertion(v)));}});
test('cross-account review and decision denied, locked tool not queued',async()=>{const f=setup(),r=await f.submit(),v=f.review(r);assert.throws(()=>f.flow.review({...ctx,principal:'other'},r.id));await assert.rejects(f.flow.decide({...ctx,audience:'other'},r.id,{decision:'approve',assertion:signedAssertion(v)}));await assert.rejects(f.flow.submit(ctx,'gh_project_delete',args));assert.equal(f.mutations(),0)});
test('expiry, changed scope, credential-store failure and missing enrollment fail closed',async()=>{for(const mode of ['expiry','scope','store']){const f=setup({failStore:mode==='store'}),r=await f.submit(),v=f.review(r);if(mode==='expiry')f.expire();if(mode==='scope')f.changeScope();await assert.rejects(f.decide(r,signedAssertion(v)));assert.equal(f.mutations(),0)}const f=setup({unenrolled:true});await assert.rejects(f.submit(),/not enrolled/);assert.equal(f.mutations(),0)});
test('two approvals for same id in parallel permit one fake mutation',async()=>{const f=setup(),r=await f.submit(),v=f.review(r),a=signedAssertion(v);const results=await Promise.allSettled([f.decide(r,a),f.decide(r,a)]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(f.mutations(),1)});
