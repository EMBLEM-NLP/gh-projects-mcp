import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {createExactWriteGate} from '../lib/exact-write-gate.mjs';
import {createOperatorDecisionVerifier,operatorDecisionBytes} from '../lib/operator-decision-verifier.mjs';
const ctx={principal:'test-user',audience:'test-plugin'};
const args={projectId:'P',itemId:'I',fieldId:'F',valueType:'single_select',value:'approved'};
const op='gh_project_item_edit';
const keys=generateKeyPairSync('ed25519');
const other=generateKeyPairSync('ed25519');
const pub=keys.publicKey.export({type:'spki',format:'pem'});
const mapping={keyId:'fixture-key',publicKey:pub,...ctx};
const config=()=>{let clock=1000,calls=0;const now=()=>clock;
 const verifier=createOperatorDecisionVerifier({trustedKeys:[mapping],now});
 const gate=createExactWriteGate({now,ttlMs:100,resolveScope:async()=>({allowed:true,fingerprint:'fixture-scope'}),verifyDecision:verifier,invoke:async()=>{calls++;return {synthetic:true}}});
 return {now,gate,verifier,advance:()=>{clock+=101},calls:()=>calls,challenge:()=>gate.begin(ctx,op,args)};
};
function receipt(c,{decision='approve',key=keys.privateKey,alter={}}={}){
 const p={version:1,keyId:'fixture-key',decision,challengeId:c.id,instance:c.instance,digest:c.digest,principal:c.principal,audience:c.audience,decidedAt:c.issuedAt,expiresAt:c.expiresAt,...alter};
 return {...p,signature:sign(null,operatorDecisionBytes(p),key).toString('base64url')};
}
test('reject missing/duplicate keys and wrong public key algorithm',()=>{assert.throws(()=>createOperatorDecisionVerifier(),/required/);assert.throws(()=>createOperatorDecisionVerifier({trustedKeys:[mapping,mapping]}),/duplicate/);const rsa=generateKeyPairSync('rsa',{modulusLength:2048});assert.throws(()=>createOperatorDecisionVerifier({trustedKeys:[{...mapping,publicKey:rsa.publicKey.export({format:'pem',type:'spki'})}]}),/Ed25519/)});
test('private key material is refused by public-key configuration',()=>{assert.throws(()=>createOperatorDecisionVerifier({trustedKeys:[{...mapping,publicKey:keys.privateKey.export({format:'pem',type:'pkcs8'})}]}),/public-only/)});
test('actual Ed25519 decision authorizes one fake invocation only',async()=>{const f=config(),c=await f.challenge(),r=receipt(c);assert.equal(f.verifier(r,c),true);assert.deepEqual(await f.gate.execute(c.id,ctx,op,args,r),{synthetic:true});await assert.rejects(f.gate.execute(c.id,ctx,op,args,r),/consumed/);assert.equal(f.calls(),1)});
test('signed denial, unknown key, wrong signer, changed principal/audience or unknown field refused',async()=>{const f=config();for(const opt of [{decision:'deny'},{alter:{keyId:'unknown'}},{key:other.privateKey},{alter:{principal:'different'}},{alter:{audience:'different'}},{alter:{extra:'unexpected'}}]){const c=await f.challenge();await assert.rejects(f.gate.execute(c.id,ctx,op,args,receipt(c,opt)),/not verified/)}assert.equal(f.calls(),0)});
test('signature, challenge, digest and expiry cannot be substituted or tampered',async()=>{const f=config();for(const alter of [{challengeId:'wrong'},{instance:'wrong'},{digest:'wrong'},{expiresAt:999999},{decidedAt:2000}]){const c=await f.challenge();assert.equal(f.verifier(receipt(c,{alter}),c),false)}let c=await f.challenge();let r=receipt(c);assert.equal(f.verifier({...r,signature:'A'.repeat(86)},c),false);c=await f.challenge();r=receipt(c);f.advance();assert.equal(f.verifier(r,c),false);assert.equal(f.calls(),0)});
