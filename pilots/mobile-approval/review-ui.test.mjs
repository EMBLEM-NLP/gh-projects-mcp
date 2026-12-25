import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
const HTML=readFileSync(new URL('./review.html',import.meta.url),'utf8');
const script=HTML.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const id='00000000-0000-4000-8000-000000000000';
async function fixture({secure=true,expiry=2000,fail='none',receipt='executed',expireAfterPasskey=false}={}){
 let now=1000; const calls=[];const events={};const els=Object.fromEntries(['details','status','summary','approve','deny'].map(k=>[k,{textContent:'',disabled:true,addEventListener(n,fn){events[k]=fn}}]));
 const bytes=new Uint8Array([1]).buffer;const credential={type:'public-key',id:'AQ',rawId:bytes,getClientExtensionResults:()=>({}),response:{clientDataJSON:bytes,authenticatorData:bytes,signature:bytes,userHandle:null}};
 class FakeDate extends Date {static now(){return now;}}
 const context={document:{getElementById:k=>els[k]},location:{pathname:'/approval/'+id},window:{isSecureContext:secure,PublicKeyCredential:true},Date:FakeDate,Uint8Array,atob,btoa,navigator:{credentials:{get:async({publicKey})=>{assert.equal(publicKey.userVerification,'required');if(fail==='passkey')throw Error('SECRET vendor diagnostic');if(expireAfterPasskey)now=3000;return credential}}},fetch:async(path,options)=>{calls.push({path,options});if(options.method==='POST'){if(fail==='network')throw Error('SECRET network diagnostic');return {ok:fail!=='http',json:async()=>({status:receipt})};}return {ok:fail!=='load',json:async()=>({name:'fixture',arguments:{value:'example'},expiresAt:expiry,options:{challenge:'AQ',allowCredentials:[{id:'AQ'}]}})};}};
 await vm.runInNewContext('(async()=>{'+script+'})()',context);
 return {els,events,calls};
}
const scenarios=[
 ['insecure page', {secure:false},null,/Review not ready/,0],
 ['unavailable review', {fail:'load'},null,/Review not ready/,1],
 ['expired on load',{expiry:900},null,/Review expired/,1],
 ['cancelled passkey',{fail:'passkey'},'approve',/No decision sent from this page/,1],
 ['expired during sign-in',{expireAfterPasskey:true},'approve',/Review expired/,1],
 ['network failure',{fail:'network'},'approve',/submission attempted.*not confirmed/,2],
 ['HTTP conflict',{fail:'http'},'approve',/submission attempted.*not confirmed/,2],
 ['uncertain receipt',{receipt:'uncertain'},'approve',/Outcome unknown/,2],
 ['unexpected receipt',{receipt:'denied'},'approve',/Outcome unknown/,2],
 ['verified approval',{receipt:'executed'},'approve',/Server confirmed: approved/,2],
 ['verified denial',{receipt:'denied'},'deny',/Server confirmed: denied/,2],
 ['ISO expiry',{expiry:'1970-01-01T00:00:02.000Z'},'approve',/Server confirmed: approved/,2]
];
for(const [name,opts,decision,pattern,count] of scenarios)test(name,async()=>{const f=await fixture(opts);if(decision)await f.events[decision]();assert.match(f.els.status.textContent,pattern,name);assert.doesNotMatch(f.els.status.textContent,/SECRET/);assert.equal(f.calls.length,count,name);assert.equal(f.els.approve.disabled,true,name);assert.equal(f.els.deny.disabled,true,name);if(count===2){assert.equal(f.calls[1].path,'/api/operator/review/'+id+'/decision');assert.equal(JSON.parse(f.calls[1].options.body).decision,decision);assert.equal(f.calls[1].options.credentials,'same-origin');}});
test('ready state does not mutate',async()=>{const f=await fixture();assert.match(f.els.status.textContent,/Review ready.*No decision sent/);assert.equal(f.calls.length,1);assert.equal(f.els.approve.disabled,false);assert.ok(HTML.includes('standalone Safari'));});
