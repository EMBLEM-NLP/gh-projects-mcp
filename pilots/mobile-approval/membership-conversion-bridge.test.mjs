import assert from 'node:assert/strict';import {test} from 'node:test';import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {createMembershipAddPlan,createDraftConversionPlan} from './membership-conversion-plan.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
import {createApprovalDispatcher} from './approval-dispatcher.mjs';
const clone=structuredClone,repo={id:'R_repo',owner:'ORG',name:'disposable',visibility:'PRIVATE',archived:false,hasIssuesEnabled:true};
const rec={id:'I_source',kind:'ISSUE',number:1,repositoryId:repo.id,url:'https://github.com/ORG/disposable/issues/1',title:'Source',body:'source body',state:'OPEN',assignees:[],labels:[],milestone:null};
const d={id:'PVTI_draft',archived:false,content:{id:'DI_draft',kind:'DRAFT_ISSUE',title:'Disposable conversion',body:'Canary only',assignees:[]},projectFieldValues:{status:'Todo',priority:'P2'}};
const state={complete:true,workflowScopeVerified:true,project:{id:'PVT_project',owner:'ORG',number:22,visibility:'PRIVATE',closed:false},repository:repo,items:[d],repositoryRecords:[rec],fields:[],views:[],workflows:[]};
const tar={projectId:state.project.id,owner:'ORG',number:22,repoOwner:'ORG',repo:'disposable',repositoryId:repo.id};
const fixture=()=>{let s=clone(state);return{s:()=>s,readState:async()=>clone(s)}};
const addTarget={...tar,contentId:rec.id,kind:rec.kind,contentNumber:rec.number,expectedProjectFieldValues:{status:'Todo'}};
const convTarget={...tar,itemId:d.id,draftId:d.content.id,title:d.content.title,body:d.content.body};
const add=(f)=>createMembershipAddPlan({target:addTarget,readState:f.readState});
const conv=(f)=>createDraftConversionPlan({target:convTarget,readState:f.readState});
const addResult=f=>f.s().items.push({id:'PVTI_added',archived:false,content:clone(rec),projectFieldValues:{status:'Todo'}});
const newIssue={...rec,id:'I_converted',number:2,url:'https://github.com/ORG/disposable/issues/2',title:d.content.title,body:d.content.body};
const convertResult=f=>{f.s().items[0].content=clone(newIssue);f.s().repositoryRecords.push(clone(newIssue));};
const reply=v=>({content:[{type:'text',text:JSON.stringify(v)}]});
const origin='https://fixture.invalid',rpID='fixture.invalid',principal='fixture-owner',audience='fixture-audience';
function setup(){
 const ctx={principal,audience},key=generateKeyPairSync('ed25519');let counter=0,now=1000;
 const states=new Map(),calls=[];
 const journal={async state(k){return states.get(k)??null;},async claim(k){if(states.has(k))return false;states.set(k,'claimed');return true;},async finish(k,v){if(states.get(k)!=='claimed')return false;states.set(k,v);return true;}};
 const cfg={origin,rpID,principal,audience,journal,now:()=>now,ttlMs:3000,
  authenticateCaller:async s=>s==='caller'?ctx:null,authenticateOperator:async s=>s==='owner'?ctx:null,
  getCredential:async()=>({id:'fixture',publicKey:key.publicKey,counter}),
  commitCounter:async(c,id,old,next)=>{if(id!=='fixture'||old!==counter||next!==counter+1)return false;counter=next;return true;},
  generateAuthenticationOptions:async({challenge})=>({challenge:challenge.toString('base64url')}),
  verifyAuthenticationResponse:async({response,expectedChallenge,expectedOrigin,expectedRPID,credential})=>{
   const verified=response.challenge===expectedChallenge&&response.origin===expectedOrigin&&response.rpID===expectedRPID&&verify(null,Buffer.from(JSON.stringify([response.challenge,response.origin,response.rpID,response.counter])),credential.publicKey,Buffer.from(response.signature,'base64url'));
   return{verified,authenticationInfo:{userVerified:verified,newCounter:response.counter}};
  }};
 const bridge=(plan,f,opts={})=>createPlannedApprovalBridge({...cfg,plan,enableOfflineConversion:opts.optIn===true,writeOnce:async(name,_args)=>{
  calls.push(name);if(opts.pause)await opts.pause;
  if(name==='gh_project_item_add'){addResult(f);return opts.receipt??reply({id:'PVTI_added'});}
  convertResult(f);return opts.receipt??reply({id:d.id,content:{number:2,url:newIssue.url}});
 }});
 const dispatch=entries=>createApprovalDispatcher({entries:entries.map(([p,b])=>({operation:p.operation,validate:p.validate,bridge:b})),origin,now:()=>now});
 async function assertion(b,id){const {options}=await b.review('owner',id),c=counter+1;return{id:'fixture',type:'public-key',challenge:options.challenge,origin,rpID,counter:c,signature:sign(null,Buffer.from(JSON.stringify([options.challenge,origin,rpID,c])),key.privateKey).toString('base64url')};}
 return {bridge,dispatch,assertion,states,calls,advance:()=>{now+=3000;}};
}
const aa={owner:'ORG',number:22,url:rec.url};
const ca={itemId:d.id,repoOwner:'ORG',repo:'disposable'};
test('default gate locks conversion, opt-in restricted to a conversion plan',async()=>{
 const s=setup(),f=fixture(),p=await conv(f),b=s.bridge(p,f);
 await assert.rejects(b.request('caller',p.operation,ca),/locked/);
 assert.throws(()=>s.bridge({...p,operation:'gh_project_item_add'},f,{optIn:true}),/conversion plan/);
 assert.throws(()=>s.bridge({...p,decodeAcknowledgement:undefined},f),/callbacks/);
 assert.equal(s.calls.length,0);assert.equal(s.states.size,0);
});
test('both actual plans in one dispatcher: denial, tamper, cross-route signature and expiry; independent exact receipts and replay',async()=>{
 const s=setup(),a=fixture(),c=fixture(),ap=await add(a),cp=await conv(c),ab=s.bridge(ap,a),cb=s.bridge(cp,c,{optIn:true}),b=s.dispatch([[ap,ab],[cp,cb]]);
 await assert.rejects(b.request('caller',ap.operation,{...aa,url:rec.url+'/wrong'}));
 await assert.rejects(b.request('other',cp.operation,ca));
 const r1=await b.request('caller',ap.operation,aa),r2=await b.request('caller',cp.operation,ca);
 await assert.rejects(b.decide('owner',r2.id,{decision:'approve',assertion:await s.assertion(b,r1.id)}));
 assert.equal((await b.decide('owner',r1.id,{decision:'deny'})).status,'denied');
 const stale=await b.request('caller',cp.operation,ca);s.advance();
 await assert.rejects(b.decide('owner',stale.id,{decision:'approve'}));
 assert.equal(s.calls.length,0);assert.equal(s.states.size,0);
 const r3=await b.request('caller',ap.operation,aa),r4=await b.request('caller',cp.operation,ca);
 assert.equal((await b.decide('owner',r3.id,{decision:'approve',assertion:await s.assertion(b,r3.id)})).status,'executed');
 assert.equal((await b.decide('owner',r4.id,{decision:'approve',assertion:await s.assertion(b,r4.id)})).status,'executed');
 assert.deepEqual(s.calls,[ap.operation,cp.operation]);assert.deepEqual([...s.states.values()],['verified','verified']);
 assert.equal((await ap.read()).itemId,'PVTI_added');assert.equal((await cp.read()).issueUrl,newIssue.url);
 await assert.rejects(b.request('caller',ap.operation,aa));await assert.rejects(b.request('caller',cp.operation,ca));
 await assert.rejects(b.decide('owner',r4.id,{decision:'approve'}));assert.equal(s.calls.length,2);
 const restart=s.dispatch([[ap,s.bridge(ap,a)],[cp,s.bridge(cp,c,{optIn:true})]]);
 await assert.rejects(restart.request('caller',ap.operation,aa));await assert.rejects(restart.request('caller',cp.operation,ca));
});
test('native receipt identity mismatch is permanently uncertain for each operation, even if readback matches',async()=>{
 for(const [make,args,optIn,receipt] of [[add,aa,false,reply({id:'PVTI_wrong'})],[conv,ca,true,reply({id:d.id,content:{number:99,url:newIssue.url}})]]){
  const s=setup(),f=fixture(),p=await make(f),b=s.bridge(p,f,{optIn,receipt});
  const r=await b.request('caller',p.operation,args);
  assert.equal((await b.decide('owner',r.id,{decision:'approve',assertion:await s.assertion(b,r.id)})).status,'uncertain');
  assert.equal((await p.read()).after,true);assert.equal(s.states.get(p.intentKey),'uncertain');assert.equal(s.calls.length,1);
  await assert.rejects(b.request('caller',p.operation,args));assert.equal(s.calls.length,1);
 }
});
test('missing native acknowledgement is uncertain and never retried',async()=>{
 const s=setup(),f=fixture(),p=await add(f),b=s.bridge(p,f,{receipt:{ok:true}});
 const r=await b.request('caller',p.operation,aa);
 assert.equal((await b.decide('owner',r.id,{decision:'approve',assertion:await s.assertion(b,r.id)})).status,'uncertain');
 assert.equal(s.states.get(p.intentKey),'uncertain');await assert.rejects(b.request('caller',p.operation,aa));assert.equal(s.calls.length,1);
});
test('one in-progress decision locks cross-operation concurrent decision; no automatic replay',async()=>{
 const s=setup(),a=fixture(),c=fixture(),ap=await add(a),cp=await conv(c);let release;const pause=new Promise(r=>release=r);
 const b=s.dispatch([[ap,s.bridge(ap,a,{pause})],[cp,s.bridge(cp,c,{optIn:true})]]);
 const r=await b.request('caller',ap.operation,aa),q=await b.request('caller',cp.operation,ca), sig=await s.assertion(b,r.id);
 const first=b.decide('owner',r.id,{decision:'approve',assertion:sig});
 try{await assert.rejects(b.decide('owner',q.id,{decision:'deny'}),/in progress/);assert.equal(s.states.size<=1,true);}finally{release();}
 assert.equal((await first).status,'executed');
 assert.equal((await b.decide('owner',q.id,{decision:'deny'})).status,'denied');assert.equal(s.calls.length,1);
});