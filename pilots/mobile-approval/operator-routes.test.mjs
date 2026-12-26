import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createOperatorReviewHandler} from './operator-routes.mjs';
const host='approval.example.test',origin='https://'+host,id='00000000-0000-4000-8000-000000000000';
const ctx={principal:'owner',audience:'app'};
function fixture(){
 let calls=0;
 const wf={review(c,i){assert.deepEqual(c,ctx);assert.equal(i,id);return {name:'fixture',arguments:{value:'<script>not markup</script>'},options:{}}},async decide(c,i,body){assert.deepEqual(c,ctx);assert.equal(i,id);calls++;return {status:body.decision==='deny'?'denied':'executed',result:{private:'must not return'}}}};
 const handler=createOperatorReviewHandler({origin,workflow:wf,authenticateOperator:async req=>req.headers.cookie==='session=authorized'?ctx:null});
 async function call(path,{method='GET',headers={},body=''}={}){
  const req=Readable.from([body]);req.url=path;req.method=method;req.headers={host,cookie:'session=authorized',...headers};
  const result={headers:{}};await handler(req,{set statusCode(v){result.code=v},setHeader(k,v){result.headers[k]=v},end(v){result.body=v}});return result;
 }
 return {call,calls:()=>calls};
}
test('review page is owner-session gated, no-store and CSP-protected',async()=>{const f=fixture(),r=await f.call('/approval/'+id);assert.equal(r.code,200);assert.match(r.body,/Approve exact change with passkey/);assert.match(r.headers['Content-Security-Policy'],/frame-ancestors 'none'/);assert.equal(r.headers['Cache-Control'],'no-store');assert.equal((await f.call('/approval/'+id,{headers:{cookie:''}})).code,401);assert.equal(f.calls(),0)});
test('review API displays data only, POST bound to authenticated origin and content type',async()=>{const f=fixture(),path='/api/operator/review/'+id;const r=await f.call(path);assert.equal(JSON.parse(r.body).arguments.value,'<script>not markup</script>');for(const headers of [{origin:'https://other.test','content-type':'application/json'},{origin,'content-type':'text/plain'},{origin,'content-type':'application/json','sec-fetch-site':'cross-site'}])assert.equal((await f.call(path+'/decision',{method:'POST',headers,body:'{"decision":"deny"}'})).code,403);assert.equal(f.calls(),0)});
test('authorized explicit decision returns only status, unauthenticated and wrong host blocked',async()=>{const f=fixture(),path='/api/operator/review/'+id+'/decision',headers={origin,'content-type':'application/json'};assert.equal((await f.call(path,{method:'POST',headers:{...headers,cookie:''},body:'{"decision":"approve"}'})).code,401);assert.equal((await f.call(path,{method:'POST',headers:{...headers,host:'other.test'},body:'{"decision":"approve"}'})).code,421);const r=await f.call(path,{method:'POST',headers,body:'{"decision":"deny"}'});assert.deepEqual(JSON.parse(r.body),{status:'denied'});assert.equal(f.calls(),1)});

test('stale authenticated GET is read-only and cannot replace preparation or decision diagnostic',async()=>{
 let diagnostic='NOT_STARTED',events=[],decisions=0,failRead=true,failDecision=false;
 const workflow={review(){if(failRead)throw Error('stale or consumed');return {name:'fixture'};},async decide(){decisions++;if(failDecision)throw Error('ambiguous');return {status:'uncertain'};}};
 const handler=createOperatorReviewHandler({origin,workflow,authenticateOperator:async()=>ctx,onDiagnostic:code=>{diagnostic=code;events.push(code);}});
 const call=async(url,method='GET',body='')=>{const req=Readable.from([body]);req.url=url;req.method=method;req.headers={host,origin,'content-type':'application/json'};const r={setHeader(){},end(b){this.body=b}};await handler(req,r);return r;};
 const oldPage='/approval/'+id,oldApi='/api/operator/review/'+id;
 for(const path of [oldPage,oldApi]){const r=await call(path);assert.equal(r.statusCode,409);assert.equal(JSON.parse(r.body).diagnostic,'REVIEW_READ_UNAVAILABLE');assert.equal(diagnostic,'NOT_STARTED');}
 assert.deepEqual(events,[]);assert.equal(decisions,0);
 failRead=false;assert.equal((await call(oldApi)).statusCode,200);assert.equal(diagnostic,'NOT_STARTED');
 const decision=await call(oldApi+'/decision','POST','{"decision":"approve"}');
 assert.equal(decision.statusCode,200);assert.equal(diagnostic,'DECISION_UNCERTAIN');
 assert.equal((await call(oldApi)).statusCode,200);failRead=true;assert.equal((await call(oldPage)).statusCode,409);assert.equal(diagnostic,'DECISION_UNCERTAIN');assert.equal(decisions,1);
 failDecision=true;const bad=await call(oldApi+'/decision','POST','{"decision":"approve"}');
 assert.equal(bad.statusCode,409);assert.equal(diagnostic,'REVIEW_OR_DECISION_NOT_CONFIRMED');
 assert.equal((await call(oldApi)).statusCode,409);assert.equal(diagnostic,'REVIEW_OR_DECISION_NOT_CONFIRMED');assert.equal(decisions,2);
 // POST body validation failures still fail closed as decision-not-confirmed.
 assert.equal((await call(oldApi+'/decision','POST','invalid JSON')).statusCode,409);assert.equal(diagnostic,'REVIEW_OR_DECISION_NOT_CONFIRMED');assert.equal(decisions,2);
});
