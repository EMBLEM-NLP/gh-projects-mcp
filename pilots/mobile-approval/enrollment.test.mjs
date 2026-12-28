import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,randomBytes} from 'node:crypto';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {generateRegistrationOptions,verifyRegistrationResponse} from '@simplewebauthn/server';
import {createPasskeyEnrollment} from './enrollment.mjs';
const origin='https://approval.example.test',rpID='approval.example.test',ctx={principal:'fixture-owner',audience:'fixture-app'};
const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=pair.publicKey.export({format:'jwk'});
const key=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
const id=randomBytes(16);
function registration(c,{uv=true,wrongOrigin=false}={}){
 const bytes=Buffer.from(JSON.stringify({type:'webauthn.create',challenge:c.options.challenge,origin:wrongOrigin?'https://other.test':origin,crossOrigin:false}));
 const len=Buffer.alloc(2);len.writeUInt16BE(id.length);
 const auth=Buffer.concat([createHash('sha256').update(rpID).digest(),Buffer.from([uv?0x45:0x41]),Buffer.alloc(4),Buffer.alloc(16),len,id,Buffer.from(key)]);
 const att=encodeCBOR(new Map([['fmt','none'],['attStmt',new Map()],['authData',new Uint8Array(auth)]]));
 return {id:id.toString('base64url'),rawId:id.toString('base64url'),type:'public-key',clientExtensionResults:{},response:{clientDataJSON:bytes.toString('base64url'),attestationObject:Buffer.from(att).toString('base64url'),transports:['internal']}};
}
function fixture({authorized=true,failStore=false}={}){
 let consumed=false,stored=0,t=Date.now();
 const f=createPasskeyEnrollment({origin,rpID,now:()=>t,generateRegistrationOptions,verifyRegistrationResponse,
 authorizeEnrollment:async(c,g,phase)=>{if(!authorized||g!=='operator-approved-fixture'||consumed)return false;if(phase==='consume')consumed=true;return true},
 storeCredential:async(c,cred)=>{assert.deepEqual(c,ctx);assert.ok(cred.publicKey.length);if(failStore)return false;stored++;return true}});
 return {f,begin:()=>f.begin(ctx,'operator-approved-fixture'),stored:()=>stored,expire:()=>{t+=121000}};
}
test('enrollment requires independent operator grant',async()=>{const f=fixture({authorized:false});await assert.rejects(f.begin(),/not authorized/);assert.equal(f.stored(),0)});
test('verified test attestation enrolls exactly once; replay denied',async()=>{const f=fixture(),c=await f.begin();assert.equal(c.options.authenticatorSelection.userVerification,'required');const r=registration(c);assert.deepEqual(await f.f.finish(ctx,c.id,r),{status:'enrolled',credentialId:id.toString('base64url')});assert.equal(f.stored(),1);await assert.rejects(f.f.finish(ctx,c.id,r));assert.equal(f.stored(),1)});
test('wrong account, expired enrollment, missing user verification, wrong origin and store refusal fail closed',async()=>{for(const mode of ['account','expiry','uv','origin','store']){const f=fixture({failStore:mode==='store'}),c=await f.begin();if(mode==='expiry')f.expire();await assert.rejects(f.f.finish(mode==='account'?{...ctx,principal:'other'}:ctx,c.id,registration(c,{uv:mode!=='uv',wrongOrigin:mode==='origin'})));assert.equal(f.stored(),0)}});
