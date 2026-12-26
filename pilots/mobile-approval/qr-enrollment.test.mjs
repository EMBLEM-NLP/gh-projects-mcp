import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import vm from 'node:vm';
import {spawnSync} from 'node:child_process';
const fixture='abcdefghijklmnopqrstuvwxyzABCDEF';
const url='https://fixture.tail.test.ts.net:8443/#enroll='+fixture;
const page=readFileSync(new URL('./pilot-home.html',import.meta.url),'utf8');
const snippet=page.match(/const fragment=location\.hash;[^\n]+/)[0];
test('QR fragment prefill removes secret from address, only exact 32-character code accepted',()=>{
 for(const [hash,expected] of [['#enroll='+fixture,fixture],['#enroll=bad',''],['#unrelated','']]){
  const fields={code:{value:''},message:{textContent:''},enroll:{textContent:''}};let scrubbed=null;
  const prefill=vm.runInNewContext(snippet+'\nscannedGrant;', {location:{hash,pathname:'/',search:''},history:{replaceState:(_state,_title,path)=>{scrubbed=path}},g:id=>fields[id]});
  assert.equal(scrubbed,'/');assert.equal(prefill,expected||null);assert.equal(fields.code.value,'');assert.equal(fields.message.textContent,expected?'QR code received. Tap Enroll scanned code.':'');if(expected)assert.equal(fields.code.disabled,true);
 }
});
test('native QR helper only accepts private URL fragments and emits no raw code',{skip:process.platform!=='darwin'||!existsSync(new URL('./qr-enrollment',import.meta.url))?'Compile the optional native helper on macOS first':false},()=>{
 const helper=new URL('./qr-enrollment',import.meta.url).pathname;
 const ok=spawnSync(helper,[],{input:url+'\n',encoding:'utf8'});assert.equal(ok.status,0);assert.ok(ok.stdout.includes('▀'));assert.ok(!ok.stdout.includes(fixture));
 const bad=spawnSync(helper,[],{input:'https://public.example/#enroll='+fixture+'\n',encoding:'utf8'});assert.notEqual(bad.status,0);assert.equal(bad.stdout,'');
});

import {Readable} from 'node:stream';
import {generateKeyPairSync,createHash,randomBytes,sign} from 'node:crypto';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {createSyntheticPilot} from './pilot-host.mjs';
test('scanned browser code enrolls and inline decisions deny then approve exactly once with actual cryptographic fixture', async()=>{
 const origin='https://fixture.tail.test.ts.net:8443',login='fixture-owner';
 const host=createSyntheticPilot({origin,ownerLogin:login,grant:fixture});
 const elements=Object.fromEntries(['code','message','enroll','prepare','refresh','state','reviewCard','reviewDetails','reviewStatus','reviewApprove','reviewDeny'].map(id=>[id,{value:'',listeners:{},addEventListener(name,cb){this.listeners[name]=cb}}]));
 const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=pair.publicKey.export({format:'jwk'});const key=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
 const id=randomBytes(16);let starts=0,finishes=0;
 const fetch=async(path,options)=>{const body=options?.body??'';const req=Readable.from([body]);req.method=options?.method??'GET';req.url=path;req.socket={remoteAddress:'127.0.0.1'};req.headers={host:'fixture.tail.test.ts.net:8443','tailscale-user-login':login,origin,...Object.fromEntries(Object.entries(options?.headers??{}).map(([k,v])=>[k.toLowerCase(),v]))};if(path.endsWith('/enroll/start')){starts++;assert.equal(JSON.parse(body).grant,fixture);}if(path.endsWith('/enroll/finish'))finishes++;let code,out;await host(req,{set statusCode(v){code=v},setHeader(){},end(v){out=v}});return {ok:code===200,status:code,json:async()=>JSON.parse(out)};};
 const navigator={credentials:{create:async({publicKey:o})=>{const len=Buffer.alloc(2);len.writeUInt16BE(id.length);const auth=Buffer.concat([createHash('sha256').update('fixture.tail.test.ts.net').digest(),Buffer.from([0x45]),Buffer.alloc(4),Buffer.alloc(16),len,id,Buffer.from(key)]);const att=encodeCBOR(new Map([['fmt','none'],['attStmt',new Map()],['authData',new Uint8Array(auth)]]));return {id:id.toString('base64url'),rawId:new Uint8Array(id),type:'public-key',getClientExtensionResults:()=>({}),response:{clientDataJSON:new Uint8Array(Buffer.from(JSON.stringify({type:'webauthn.create',challenge:Buffer.from(o.challenge).toString('base64url'),origin,crossOrigin:false}))),attestationObject:new Uint8Array(att),getTransports:()=>['internal']}}},get:async({publicKey:o})=>{const client=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:Buffer.from(o.challenge).toString('base64url'),origin,crossOrigin:false}));const n=Buffer.alloc(4);n.writeUInt32BE(1);const auth=Buffer.concat([createHash('sha256').update('fixture.tail.test.ts.net').digest(),Buffer.from([0x05]),n]);const sig=sign('sha256',Buffer.concat([auth,createHash('sha256').update(client).digest()]),pair.privateKey);return {id:id.toString('base64url'),rawId:new Uint8Array(id),type:'public-key',getClientExtensionResults:()=>({}),response:{clientDataJSON:new Uint8Array(client),authenticatorData:new Uint8Array(auth),signature:new Uint8Array(sig),userHandle:null}}}}};
 const context={window:{isSecureContext:true,PublicKeyCredential:class{}},document:{getElementById:id=>elements[id]},location:{hash:'#enroll='+fixture,pathname:'/',search:''},history:{replaceState(){}},fetch,navigator,Uint8Array,atob,btoa};
 vm.runInNewContext(page.match(/<script type="module">([\s\S]*?)<\/script>/)[1],context);
 elements.code.value='WRONG AUTOFILL';assert.equal(elements.enroll.textContent,'Enroll scanned code');await elements.enroll.listeners.click();assert.equal(starts,1,elements.message.textContent);assert.equal(finishes,1,elements.message.textContent);assert.equal(elements.message.textContent,'Test passkey enrolled.');
 const status=await (await fetch('/api/pilot/status',{})).json();assert.deepEqual(status,{synthetic:true,enrolled:true,status:'Todo',mutations:0});
 const d=await (await fetch('/api/pilot/diagnostics',{})).json();assert.equal(d.diagnostic,'ENROLLMENT_VERIFIED');assert.ok(d.events.includes('FINISH_GRANT_CONSUMED'));
 await elements.prepare.listeners.click();assert.equal(elements.reviewCard.hidden,false);assert.match(elements.reviewDetails.textContent,/SYNTHETIC_ITEM/);await elements.reviewDeny.listeners.click();assert.match(elements.reviewStatus.textContent,/Denied/);assert.deepEqual(await (await fetch('/api/pilot/status',{})).json(),{synthetic:true,enrolled:true,status:'Todo',mutations:0});
 await elements.prepare.listeners.click();await elements.reviewApprove.listeners.click();assert.match(elements.reviewStatus.textContent,/Approved: exactly one/);assert.deepEqual(await (await fetch('/api/pilot/status',{})).json(),{synthetic:true,enrolled:true,status:'In Progress',mutations:1});await elements.reviewApprove.listeners.click();assert.equal((await (await fetch('/api/pilot/status',{})).json()).mutations,1);const trace=await (await fetch('/api/pilot/diagnostics',{})).json();assert.ok(trace.events.includes('DECISION_DENIED'));assert.ok(trace.events.includes('AUTH_ASSERTION_VERIFIED'));assert.equal(trace.diagnostic,'DECISION_EXECUTED');
});
