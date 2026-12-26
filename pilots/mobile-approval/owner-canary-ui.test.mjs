
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
const HTML=readFileSync(new URL('./owner-canary.html',import.meta.url),'utf8');
import vm from 'node:vm';
const source=HTML.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const origin='https://fixture.example.ts.net:8444',path='/approval/00000000-0000-4000-8000-000000000000';
const good={enrolled:true,pending:origin+path,pendingExpiresAt:180000,diagnostic:'REVIEW_PREPARED',scope:'one fixed exact project membership addition'};
async function setup(initial,serviceOrigin=origin){
 let now=1000, reqs=[],timers=[],response=initial;
 const els=Object.fromEntries(['scope','state','pending','refresh','expiry','message','enrollCard','code','enroll'].map(k=>[k,{hidden:true,textContent:'',href:'',removeAttribute(n){this[n]=''}}]));
 class Clock extends Date{static now(){return now;}}
 const context={document:{getElementById:k=>els[k]},location:{origin:serviceOrigin,hash:'',pathname:'/'},Date:Clock,URL,setTimeout:fn=>{timers.push(fn);return timers.length-1;},clearTimeout:()=>{},fetch:async(path,opts)=>{reqs.push({path,opts});const value=await response;return {ok:true,json:async()=>value}},atob,btoa};
 vm.runInNewContext(source,context);await new Promise(setImmediate);
 return {els,reqs,timers,update:async (v)=>{response=v;await els.refresh.onclick();},time:t=>now=t,call:()=>els.refresh.onclick(),setResponse:v=>response=v};
}
test('stable owner home handoff only reads scoped pending review status',async()=>{
const f=await setup(good);assert.match(f.els.scope.textContent,/one fixed exact project membership addition/);assert.ok(f.els.scope.textContent.includes(origin));assert.equal(f.els.pending.hidden,false);assert.equal(f.els.pending.href,origin+path);assert.match(f.els.expiry.textContent,/expires at/);assert.equal(f.reqs.length,1);
let prevented=false;f.time(180000);f.els.pending.onclick({preventDefault(){prevented=true}});assert.equal(prevented,true);assert.equal(f.els.pending.hidden,true);assert.equal(f.els.pending.href,'');
for(const candidate of ['https://evil.test'+path,'https://fixture.example.ts.net:8445'+path,origin+path+'?token=abc',origin+path+'#fragment','https://user:pass@fixture.example.ts.net:8444'+path,origin+'/approval/not-a-uuid','invalid URL']){
 const f=await setup({...good,pending:candidate});assert.equal(f.els.pending.hidden,true,candidate);assert.equal(f.els.pending.href,'');assert.equal(f.reqs.length,1);}
const g=await setup({...good,pendingExpiresAt:999});assert.equal(g.els.pending.hidden,true);assert.match(g.els.state.textContent,/unavailable or expired/);
const no=await setup({enrolled:true,pending:null,diagnostic:'DECISION_EXECUTED'});assert.equal(no.els.pending.hidden,true);assert.match(no.els.message.textContent,/Server confirmed/);
await f.update({...good,pending:null,diagnostic:'DECISION_UNCERTAIN'});assert.match(f.els.message.textContent,/Do not retry/);assert.equal(f.els.pending.hidden,true);
const timer=await setup(good);timer.time(180000);timer.timers[0]();assert.equal(timer.els.pending.hidden,true);assert.equal(timer.els.pending.href,'');
const seq=await setup(good);let resolve;seq.setResponse(new Promise(r=>resolve=r));let old=seq.call();assert.equal(seq.els.pending.hidden,true);seq.setResponse({enrolled:true,pending:null,diagnostic:'DECISION_DENIED'});await seq.call();resolve(good);await old;assert.equal(seq.els.pending.hidden,true);assert.match(seq.els.message.textContent,/denied decision/);
for(const o of [f,g,no,timer,seq])for(const req of o.reqs){assert.equal(req.path,'/api/canary/status');assert.equal(req.opts.method,'GET');assert.equal(req.opts.credentials,'same-origin');assert.equal(req.opts.cache,'no-store');}
assert.ok(HTML.includes("Bookmark this specific service's root page"));
const membershipOrigin='https://fixture.example.ts.net:8445';const member=await setup({...good,pending:membershipOrigin+path},membershipOrigin);assert.equal(member.els.pending.hidden,false);assert.equal(member.els.pending.href,membershipOrigin+path);assert.ok(member.els.scope.textContent.includes(membershipOrigin));await member.update(good);assert.equal(member.els.pending.hidden,true);assert.equal(member.els.pending.href,'');
});
