import {test} from 'node:test';
import assert from 'node:assert/strict';
import {request} from 'node:http';
import {startHttpServer,createRequestListener,parseBearerToken} from '../lib/http-transport.mjs';
const headers={'Authorization':'Bearer test-placeholder','Content-Type':'application/json','Accept':'application/json, text/event-stream'};
const init=JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'fixture',version:'1'}}});
async function withServer(opts,fn){const s=await startHttpServer({host:'127.0.0.1',port:0,log:()=>{},...opts});try{await fn(`http://127.0.0.1:${s.address().port}`)}finally{await new Promise(r=>s.close(r))}}
const post=(url,extra={},body=init)=>fetch(url+'/mcp',{method:'POST',headers:{...headers,...extra},body});
function raw(url,extra,chunks){return new Promise((resolve,reject)=>{const r=request(url+'/mcp',{method:'POST',headers:extra},res=>{let body='';res.on('data',b=>body+=b);res.on('end',()=>resolve({status:res.statusCode,body}));});r.on('error',reject);for(const part of chunks)r.write(part);r.end();})}

test('malformed or duplicate authorization cannot select process identity, even single-tenant mode',async()=>{
 for(const x of ['Bearer a b','Bearer a,b','Bearer a\nb','Bearer \t','Bearer a=extra'])assert.equal(parseBearerToken(x),null);
 await withServer({requireAuth:false,makeBackend:()=>{throw Error('must not construct') }},async url=>{
   assert.equal((await post(url,{Authorization:'Bearer a b'})).status,401);
   assert.equal((await raw(url,{authorization:['Bearer one','Bearer two'],'content-type':'application/json','accept':headers.Accept},[init])).status,401);
 });
});
test('origin validation denies unknown, null and prefix lookalikes; exact configured origin works',async()=>{
 let count=0;await withServer({allowedOrigins:'https://console.example',makeBackend:()=>{count++;return {kind:'api'}}},async url=>{
   for(const origin of ['https://console.example.evil.test','https://evil.test','null'])assert.equal((await post(url,{Origin:origin})).status,403);
   assert.equal(count,0);const a=await post(url,{Origin:'https://console.example'});assert.equal(a.status,200);await a.text();const b=await post(url);assert.equal(b.status,200);await b.text();assert.equal(count,2);
 });assert.throws(()=>createRequestListener({allowedOrigins:'*'}));assert.throws(()=>createRequestListener({allowedOrigins:'https://example.com/path'}));
});
test('content length and chunked byte limit enforced before backend allocation',async()=>{
 let count=0;await withServer({maxBodyBytes:256,makeBackend:()=>{count++;return {kind:'api'}}},async url=>{
   assert.equal((await post(url,{},'x'.repeat(257))).status,413);
   const chunked=await raw(url,{...headers,'Transfer-Encoding':'chunked'},['x'.repeat(150),'x'.repeat(150)]);assert.equal(chunked.status,413);
   assert.equal((await post(url,{},'é'.repeat(130))).status,413);
   assert.equal(count,0);
   const valid=await post(url);assert.equal(valid.status,200);await valid.text();assert.equal(count,1);
 });
});
test('invalid content type and malformed JSON rejected without echo or backend allocation',async()=>{
 let count=0;await withServer({makeBackend:()=>{count++;return {kind:'api'}}},async url=>{
   const a=await post(url,{'Content-Type':'text/plain'},'private-input');assert.equal(a.status,415);assert.doesNotMatch(await a.text(),/private-input/);
   const b=await post(url,{},'{"private-input":');assert.equal(b.status,400);assert.doesNotMatch(await b.text(),/private-input/);
   const invalid=await raw(url,headers,[Buffer.from([0xff,0xfe])]);assert.equal(invalid.status,400);assert.equal(count,0);
 });
});
test('unknown route and backend exceptions cannot leak credentials or body in diagnostic fields or responses',async()=>{
 const logs=[];await withServer({log:f=>logs.push(f),makeBackend:token=>{throw Error(`backend failed with ${token}: secret-body`)}},async url=>{
   const a=await fetch(url+'/secret-path?token=secret-query');assert.equal(a.status,404);assert.doesNotMatch(await a.text(),/secret-path|secret-query/);
   const b=await post(url,{Authorization:'Bearer secret-token'},init);assert.equal(b.status,401);assert.doesNotMatch(await b.text(),/secret-token|secret-body/);
 });const log=JSON.stringify(logs);assert.doesNotMatch(log,/secret-path|secret-query|secret-token|secret-body/);assert.match(log,/backend_initialization_failed/);
});
test('body limit configuration fails closed',()=>{for(const maxBodyBytes of [0,NaN,-1,1.5,17*1024*1024])assert.throws(()=>createRequestListener({maxBodyBytes}),/body limit/)});
