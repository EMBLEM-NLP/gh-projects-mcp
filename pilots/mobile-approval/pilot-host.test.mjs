import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createSyntheticPilot} from './pilot-host.mjs';
const origin='https://fixture.tail.test.ts.net:8443',login='fixture-owner',grant='fixture-local-only-grant-1234';
const f=createSyntheticPilot({origin,ownerLogin:login,grant});
async function call(path,{method='GET',headers={},body='',remote='127.0.0.1'}={}){
 const req=Readable.from([body]);req.method=method;req.url=path;req.socket={remoteAddress:remote};req.headers={host:'fixture.tail.test.ts.net:8443','tailscale-user-login':login,...headers};const o={headers:{}};await f(req,{set statusCode(v){o.code=v},setHeader(k,v){o.headers[k]=v},end(v){o.body=v}});return o;
}
test('owner-only loopback proxy accepts correct login; wrong login, wrong host, LAN clients rejected',async()=>{assert.equal((await call('/')).code,200);for(const opts of [{headers:{'tailscale-user-login':'other'}},{headers:{host:'wrong'}},{remote:'192.168.0.1'}])assert.equal((await call('/',opts)).code,403)});
test('status is fake only; no enrollment cannot prepare, untrusted origin and wrong grant denied',async()=>{const s=JSON.parse((await call('/api/pilot/status')).body);assert.deepEqual(s,{synthetic:true,enrolled:false,status:'Todo',mutations:0});const headers={origin,'content-type':'application/json'};assert.equal((await call('/api/pilot/prepare',{method:'POST',headers,body:'{}'})).code,409);assert.equal((await call('/api/pilot/enroll/start',{method:'POST',headers:{...headers,origin:'https://wrong.test'},body:JSON.stringify({grant})})).code,403);assert.equal((await call('/api/pilot/enroll/start',{method:'POST',headers,body:'{"grant":"wrong"}'})).code,409);assert.equal(JSON.parse((await call('/api/pilot/status')).body).mutations,0)});
