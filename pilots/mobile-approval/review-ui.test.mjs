import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {mintDateFieldFixtureScope,prepareAuditedDateFieldCapability} from './audited-date-field-create.mjs';
const HTML=readFileSync(new URL('./review.html',import.meta.url),'utf8');
const script=HTML.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const id='00000000-0000-4000-8000-000000000000';
async function fixture({secure=true,expiry=2000,fail='none',receipt='executed',expireAfterPasskey=false,display,operation='fixture',args={value:'example'},postGate,passkeyGate,ownerStatus={pending:null,diagnostic:'DECISION_EXECUTED'},progressAvailable=false,progressResponses=[],reviewId=id}={}){
 let now=1000,mono=0,progressCalls=0; const calls=[];const events={},timers=new Map();let timerId=0;const els=Object.fromEntries(['details','status','summary','approve','deny','clock','recover','recovery','server-progress'].map(k=>[k,{textContent:'',disabled:true,addEventListener(n,fn){events[k]=fn}}]));
 const bytes=new Uint8Array([1]).buffer;const credential={type:'public-key',id:'AQ',rawId:bytes,getClientExtensionResults:()=>({}),response:{clientDataJSON:bytes,authenticatorData:bytes,signature:bytes,userHandle:null}};
 class FakeDate extends Date {static now(){return now;}}
 const location={origin:'https://fixture.example.ts.net:8444',pathname:'/approval/'+id},document={getElementById:k=>els[k],hidden:false,addEventListener(n,fn){events['document:'+n]=fn}};
 const context={document,location,window:{isSecureContext:secure,PublicKeyCredential:true,addEventListener(n,fn){events['window:'+n]=fn}},Date:FakeDate,performance:{now:()=>mono},setTimeout(fn,delay=0){timers.set(++timerId,{fn,due:mono+delay});return timerId},clearTimeout(n){timers.delete(n)},AbortController,URL,Uint8Array,atob,btoa,navigator:{credentials:{get:async({publicKey})=>{assert.equal(publicKey.userVerification,'required');if(fail==='passkey')throw Error('SECRET vendor diagnostic');if(passkeyGate)await passkeyGate;if(expireAfterPasskey)now=3000;return credential}}},fetch:async(path,options)=>{calls.push({path,options});if(path==='/api/operator/review/'+id+'/progress'){const x=progressResponses[Math.min(progressCalls++,progressResponses.length-1)];if(typeof x==='function')return await x(options);if(x===null||x===undefined)return {ok:false};return{ok:true,json:async()=>x};}if(path==='/api/canary/status'){if(ownerStatus===null)throw Error('SECRET owner diagnostic');return {ok:true,json:async()=>ownerStatus};}if(options.method==='POST'){if(postGate)await postGate;if(fail==='network')throw Error('SECRET network diagnostic');return {ok:fail!=='http',json:async()=>({status:receipt})};}return {ok:fail!=='load',json:async()=>({id:reviewId,progressAvailable,name:operation,arguments:args,display,expiresAt:expiry,options:{challenge:'AQ',allowCredentials:[{id:'AQ'}]}})};}};
 await vm.runInNewContext('(async()=>{'+script+'})()',context);
 return {els,events,calls,location,document,advance(ms){now+=ms;mono+=Math.max(0,ms);const due=[...timers.entries()].filter(([,v])=>v.due<=mono);for(const [k,v] of due)if(timers.delete(k))v.fn();}};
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
for(const [name,opts,decision,pattern,count] of scenarios)test(name,async()=>{const f=await fixture(opts);if(decision)await f.events[decision]();assert.match(f.els.status.textContent,pattern,name);assert.doesNotMatch(f.els.status.textContent,/SECRET/);assert.equal(f.calls.length,count,name);assert.equal(f.els.approve.disabled,true,name);assert.equal(f.els.deny.disabled,true,name);if(count===2){assert.equal(f.calls[1].path,'/api/operator/review/'+id+'/decision');assert.equal(JSON.parse(f.calls[1].options.body).decision,decision);assert.equal(f.calls[1].options.credentials,'same-origin');assert.equal(f.calls[1].options.redirect,'error');}});
test('ready state does not mutate',async()=>{const f=await fixture();assert.match(f.els.status.textContent,/Review ready.*No decision sent/);assert.equal(f.calls.length,1);assert.equal(f.els.approve.disabled,false);assert.ok(HTML.includes('standalone Safari'));});

const displayCases=[
 {label:'unassigned label creation',operation:'gh_label_ensure',args:{owner:'FIXTURE',repo:'private-canary',name:'canary-label-20261225',color:'aabbcc',description:'Disposable label'},display:{operation:'gh_label_ensure',owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repositoryId:'R_PRIVATE',repository:'FIXTURE/private-canary',newLabel:{name:'canary-label-20261225',color:'aabbcc',description:'Disposable label'},controls:[{number:2,projectItemId:null}],existingLabels:[]},expected:'Create one unassigned label: canary-label-20261225 in FIXTURE/private-canary'},
 {label:'membership issue',operation:'gh_project_item_add',args:{owner:'FIXTURE',number:22,url:'https://github.com/FIXTURE/private-canary/issues/1'},display:{operation:'gh_project_item_add',owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repositoryId:'R_PRIVATE',contentId:'I_SOURCE',url:'https://github.com/FIXTURE/private-canary/issues/1',title:'Membership canary',expectedProjectFieldValues:{STATUS:'Todo'}},expected:'Add existing issue: Membership canary (https://github.com/FIXTURE/private-canary/issues/1)'},
 {label:'membership pull request',operation:'gh_project_item_add',args:{owner:'FIXTURE',number:22,url:'https://github.com/FIXTURE/private-canary/pull/2'},display:{operation:'gh_project_item_add',owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repositoryId:'R_PRIVATE',contentId:'PR_SOURCE',url:'https://github.com/FIXTURE/private-canary/pull/2',title:'Membership pull request',expectedProjectFieldValues:{STATUS:'Todo'}},expected:'Add existing pull request: Membership pull request (https://github.com/FIXTURE/private-canary/pull/2)'},
 {label:'draft conversion',operation:'gh_project_draft_convert',args:{itemId:'PVTI_DRAFT',repoOwner:'FIXTURE',repo:'private-canary'},display:{operation:'gh_project_draft_convert',owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',itemId:'PVTI_DRAFT',draftId:'DI_DRAFT',title:'Conversion canary',body:'Exact body',repositoryId:'R_PRIVATE',destination:'FIXTURE/private-canary',projectFieldValues:{STATUS:'Todo'}},expected:'Convert one draft issue: Conversion canary → FIXTURE/private-canary'},
 {label:'status edit',operation:'gh_project_item_edit',args:{projectId:'PVT_DISPOSABLE',itemId:'PVTI_DRAFT',fieldId:'STATUS',valueType:'single_select',value:'IN_PROGRESS'},display:{owner:'FIXTURE',projectNumber:22,draftTitle:'Status canary',currentStatus:'Todo',requestedStatus:'In Progress'},expected:'Status canary · Todo → In Progress'},
 {label:'draft creation',operation:'gh_project_item_create',args:{owner:'FIXTURE',number:22,title:'Draft canary',body:'Exact body'},display:{owner:'FIXTURE',projectNumber:22,newDraft:'Draft canary',body:'Exact body',expectedStatus:'Todo'},expected:'Create draft issue: Draft canary'},
 {label:'draft title edit',operation:'gh_project_draft_edit',args:{itemId:'PVTI_DRAFT',title:'New draft title'},display:{owner:'FIXTURE',projectNumber:22,draftTitle:'Old draft title',requestedTitle:'New draft title',body:'unchanged',status:'Todo'},expected:'Edit draft title: New draft title'},
 {label:'view rename',operation:'gh_project_view_edit',args:{owner:'FIXTURE',number:22,viewName:'Old view',name:'New view'},display:{operation:'gh_project_view_edit',owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',viewId:'PVTV_VIEW',viewNumber:2,oldName:'Old view',newName:'New view',layout:'TABLE',filter:null,visibleFieldIds:['STATUS'],controlViewId:'PVTV_CONTROL'},expected:'Rename saved view #2: Old view → New view'}
];
for(const c of displayCases)test('actual display: '+c.label,async()=>{
 const f=await fixture(c);
 assert.equal(f.els.summary.textContent,'Project FIXTURE #22 · '+c.expected);
 assert.doesNotMatch(f.els.summary.textContent,/undefined|null/);
 const details=JSON.parse(f.els.details.textContent);
 assert.deepEqual(details.display,c.display);assert.deepEqual(details.arguments,c.args);assert.equal(details.operation,c.operation);
 assert.equal(f.calls.length,1);assert.equal(f.els.approve.disabled,false);
});
test('invalid display metadata does not invent a headline or send a decision',async()=>{
 for(const display of [{operation:'other',owner:'FIXTURE',number:22,title:'Wrong'},{operation:'gh_project_item_add',owner:'FIXTURE',number:22,title:'Missing source URL'},{operation:'gh_project_item_add',title:'Missing owner and number'}]){
  const f=await fixture({operation:'gh_project_item_add',display});
  assert.match(f.els.summary.textContent,/Review the exact action in the details below\./);
  assert.doesNotMatch(f.els.summary.textContent,/undefined|null|Wrong/);
  assert.equal(f.calls.length,1);
  assert.deepEqual(JSON.parse(f.els.details.textContent).display,display);
 }
});

test('local review countdown updates and disables both buttons at expiry without sending a decision',async()=>{
 const f=await fixture({expiry:6000});
 assert.match(f.els.clock.textContent,/5s/);f.advance(3000);assert.match(f.els.clock.textContent,/2s/);
 f.advance(2000);assert.equal(f.els.approve.disabled,true);assert.equal(f.els.deny.disabled,true);assert.match(f.els.status.textContent,/Review expired/);assert.equal(f.calls.length,1);
});

test('pre-submit passkey wait keeps live countdown; post-expiry credential never submits',async()=>{
 let release;const passkeyGate=new Promise(r=>release=r);
 const f=await fixture({expiry:6000,passkeyGate});const pending=f.events.approve();await new Promise(setImmediate);
 assert.match(f.els.status.textContent,/Waiting for passkey/);f.advance(2000);assert.match(f.els.clock.textContent,/3s/);f.advance(3000);assert.match(f.els.status.textContent,/Review expired/);
 release();await pending;assert.equal(f.calls.length,1);assert.equal(f.els.approve.disabled,true);
});
test('submission switches to local elapsed wait, continues past expiry and stops only on exact receipt',async()=>{
 let release;const postGate=new Promise(r=>release=r);
 const f=await fixture({expiry:6000,postGate});f.advance(2000);assert.match(f.els.clock.textContent,/3s/);
 const pending=f.events.approve();await new Promise(setImmediate);
 assert.match(f.els.clock.textContent,/Submitted 0s ago.*not backend progress/);f.advance(8000);assert.match(f.els.clock.textContent,/Submitted 8s ago/);
 assert.doesNotMatch(f.els.status.textContent,/Review expired/);assert.equal(f.calls.length,2);
 await f.events.deny();await f.events.approve();assert.equal(f.calls.length,2);
 release();await pending;assert.match(f.els.status.textContent,/Server confirmed: approved/);assert.match(f.els.clock.textContent,/Local submission wait: 8s.*Exact server response received/);
 const frozen=f.els.clock.textContent;f.advance(10000);assert.equal(f.els.clock.textContent,frozen);assert.equal(f.els.recover.hidden,true);assert.equal(f.calls.length,2);
});
test('read-only recovery recognizes same exact pending id, never global diagnostic as receipt',async()=>{
 for(const ownerStatus of [
  {pending:'https://fixture.example.ts.net:8444/approval/'+id,pendingExpiresAt:9000,diagnostic:'REVIEW_LOADED'},
  {pending:'https://evil.test/approval/'+id,pendingExpiresAt:9000,diagnostic:'DECISION_EXECUTED'},
  {pending:null,diagnostic:'DECISION_EXECUTED'},null]){
   const f=await fixture({fail:'network',ownerStatus});await f.events.approve();assert.match(f.els.status.textContent,/submission attempted.*not confirmed/);assert.equal(f.els.recover.hidden,false);
   assert.match(f.els.clock.textContent,/Exact server outcome not confirmed/);await f.events.recover();
   assert.equal(f.calls.length,3);assert.equal(f.calls[2].path,'/api/canary/status');assert.equal(f.calls[2].options.method,undefined);assert.equal(f.calls[2].options.credentials,'same-origin');assert.equal(f.calls[2].options.redirect,'error');
   if(ownerStatus?.pending?.includes('fixture.example'))assert.match(f.els.recovery.textContent,/exact review still pending.*does not confirm/);
   else assert.match(f.els.recovery.textContent,/does not prove execution or denial|status not confirmed/);
   assert.doesNotMatch(f.els.recovery.textContent,/SECRET|Server confirmed: approved/);
   assert.match(f.els.status.textContent,/submission attempted.*not confirmed/);await f.events.approve();assert.equal(f.calls.filter(c=>c.options.method==='POST').length,1);
  }
});

test('expiry during passkey is irreversible locally even if wall clock rolls backward',async()=>{
 let release;const passkeyGate=new Promise(r=>release=r);
 const f=await fixture({expiry:6000,passkeyGate});const pending=f.events.approve();await new Promise(setImmediate);
 f.advance(5000);assert.match(f.els.status.textContent,/Review expired/);f.advance(-4000);
 release();await pending;assert.match(f.els.status.textContent,/Review expired.*No decision sent/);assert.equal(f.calls.length,1);assert.equal(f.calls[0].options.redirect,'error');
 assert.equal(f.els.approve.disabled,true);assert.equal(f.els.deny.disabled,true);
});

test('actual exact label assignment review headline and full identity without accidental decision',async()=>{
 const label={id:'LA_FIXTURE',name:'canary-label-qualification-v1',color:'84b6eb',description:'Disposable label creation qualification fixture.'};
 const display={operation:'gh_issue_edit',owner:'FIXTURE',number:22,repository:'FIXTURE/project-canary',issueNumber:3,issueId:'I_FIXTURE',issueTitle:'Disposable issue',issueUrl:'https://github.com/FIXTURE/project-canary/issues/3',oldLabels:[],newLabels:[{id:label.id,name:label.name}],label};
 const args={owner:'FIXTURE',repo:'project-canary',number:3,labels:[label.name]};
 const f=await fixture({operation:'gh_issue_edit',display,args});
 assert.equal(f.els.summary.textContent,'Project FIXTURE #22 · Add one label to issue #3: Disposable issue → canary-label-qualification-v1');
 assert.deepEqual(JSON.parse(f.els.details.textContent).arguments,args);assert.equal(f.calls.length,1);assert.equal(f.els.approve.disabled,false);
 const bad=await fixture({operation:'gh_issue_edit',display,args:{...args,number:2}});assert.match(bad.els.summary.textContent,/Review the exact action/);assert.equal(bad.calls.length,1);assert.equal(bad.els.approve.disabled,true);assert.equal(bad.els.deny.disabled,true);assert.match(bad.els.status.textContent,/Review not ready/);
 for(const variation of [{display:undefined,args},{display:{...display,label:{...label,color:'ffffff'}},args},{display,args:{...args,removeLabels:['bug']}},{display,args:{...args,repo:'other'}}]){const invalid=await fixture({operation:'gh_issue_edit',...variation});assert.equal(invalid.calls.length,1);assert.equal(invalid.els.approve.disabled,true);assert.match(invalid.els.status.textContent,/Review not ready/);}
});


const progressPath='/api/operator/review/'+id+'/progress';
const progressRow=(stage,sequence,observedAt=1000,expiry=6000,overrides={})=>({id,stage,sequence,observedAt,expiresAt:expiry,terminal:['verified','uncertain','denied','unconfirmed','expired'].includes(stage),...overrides});
const flush=()=>new Promise(setImmediate);
const noClaim='No server stage has confirmed a claim yet.';
const claimed='The last confirmed server stage indicates a recorded claim. Approval expiry is not an execution timeout.';
const ended='Terminal server stage observed. Do not resubmit.';
const waiting=(seconds,evidence)=>`Submitted ${seconds}s ago (local elapsed time, not backend progress). ${evidence} Waiting for the original decision response.`;
test('pending clock uses only confirmed stages and never decides the original POST',async()=>{
 for(const [stage,sequence,label] of [
  ['prepared',1,noClaim],['decision_received',2,noClaim],['signed_verified',3,noClaim],
  ['journal_claimed',4,claimed],['executing',5,claimed],['readback',5,claimed],
  ['verified',7,ended],['uncertain',5,ended],['denied',3,ended],['unconfirmed',4,ended],['expired',2,ended]
 ]){
  let release;const postGate=new Promise(r=>release=r);
  const f=await fixture({expiry:6000,progressAvailable:true,postGate,fail:'network',progressResponses:[progressRow(stage,sequence,stage==='expired'?6000:1000),null]});
  const pending=f.events.approve();await flush();
  assert.equal(f.els.clock.textContent,waiting(0,label),stage);
  f.advance(8000);await flush();
  assert.equal(f.els.clock.textContent,waiting(8,label),stage);
  assert.equal(f.els.approve.disabled,true);assert.equal(f.els.deny.disabled,true);
  assert.match(f.els.status.textContent,/Submitting decision/);
  release();await pending;
  assert.equal(f.els.clock.textContent,'Local submission wait: 8s. Exact server outcome not confirmed.');
  assert.doesNotMatch(f.els.status.textContent,/Server confirmed: approved/);
  assert.equal(f.calls.filter(x=>x.options.method==='POST').length,1);
 }
});
test('exact progress polling displays server stages and timestamps without changing original POST receipt or resubmitting',async()=>{
 let release;const postGate=new Promise(r=>release=r);
 const f=await fixture({expiry:6000,progressAvailable:true,postGate,progressResponses:[progressRow('prepared',1),progressRow('executing',5,2500),progressRow('readback',6,4000),progressRow('verified',7,5500)]});
 assert.equal(f.calls.length,1);const pending=f.events.approve();await flush();
 assert.match(f.els['server-progress'].textContent,/Review prepared.*1970-01-01T00:00:01.000Z/);
 f.advance(1500);await flush();assert.match(f.els['server-progress'].textContent,/Audited writer entered.*not yet confirmed.*1970-01-01T00:00:02.500Z/);
 f.advance(1500);await flush();assert.match(f.els['server-progress'].textContent,/Independent readback started/);
 f.advance(1500);await flush();assert.match(f.els['server-progress'].textContent,/Server recorded verified exact outcome after readback/);
 assert.match(f.els.status.textContent,/Submitting decision/);assert.doesNotMatch(f.els.status.textContent,/Server confirmed: approved/);
 const before=f.calls.length;f.advance(10000);await flush();assert.equal(f.calls.length,before);
 assert.equal(f.calls.filter(x=>x.options.method==='POST').length,1);
 for(const x of f.calls.filter(x=>x.path===progressPath)){assert.equal(x.options.method,'GET');assert.equal(x.options.credentials,'same-origin');assert.equal(x.options.cache,'no-store');assert.equal(x.options.redirect,'error');assert.equal(x.options.body,undefined);}
 release();await pending;assert.match(f.els.status.textContent,/Server confirmed: approved/);assert.equal(f.calls.length,before);
});
test('mismatched review/expiry, stale sequence, unknown stage, or contradictory terminal record stops all automatic checks',async()=>{
 const badRows=[progressRow('verified',7,2500,6000,{id:'11111111-1111-4111-8111-111111111111'}),progressRow('verified',7,2500,9000),progressRow('prepared',1,2000),progressRow('arbitrary',5,2000),progressRow('verified',7,2000,6000,{terminal:false}),progressRow('denied',6,2500)];
 for(const bad of badRows){
  let release;const postGate=new Promise(r=>release=r);
  const f=await fixture({expiry:6000,progressAvailable:true,postGate,progressResponses:[progressRow('executing',5,1500),bad]});
  const pending=f.events.approve();await flush();f.advance(1500);await flush();
  assert.match(f.els['server-progress'].textContent,/rejected because review identity or sequence did not match/);
  const before=f.calls.length;f.advance(10000);await flush();await f.events.recover();assert.equal(f.calls.length,before);
  assert.match(f.els.status.textContent,/Submitting/);release();await pending;assert.equal(f.calls.filter(x=>x.options.method==='POST').length,1);
 }
 const invalid=await fixture({expiry:6000,progressAvailable:true,reviewId:'wrong'});
 assert.equal(invalid.els.approve.disabled,true);assert.equal(invalid.calls.length,1);assert.match(invalid.els.status.textContent,/Review not ready/);
});
test('progress unavailable stops polling but local elapsed continues, explicit exact refresh is read-only after unknown submission',async()=>{
 let release;const postGate=new Promise(r=>release=r);
 const f=await fixture({expiry:6000,fail:'network',progressAvailable:true,postGate,progressResponses:[null,progressRow('uncertain',7,2500)]});
 const pending=f.events.approve();await flush();assert.match(f.els['server-progress'].textContent,/Exact progress unavailable/);
 f.advance(4000);await flush();assert.equal(f.els.clock.textContent,waiting(4,noClaim));assert.equal(f.calls.filter(x=>x.path===progressPath).length,1);
 release();await pending;assert.match(f.els.status.textContent,/submission attempted.*not confirmed/);
 await f.events.recover();assert.equal(f.calls.filter(x=>x.path===progressPath).length,2);assert.match(f.els['server-progress'].textContent,/uncertain outcome/);
 assert.doesNotMatch(f.els.status.textContent,/Server confirmed/);assert.equal(f.calls.filter(x=>x.path==='/api/canary/status').length,0);
 assert.equal(f.calls.filter(x=>x.options.method==='POST').length,1);
});
test('restoring a page with a pending passkey cannot enable or submit that review',async()=>{
 let release;const gate=new Promise(r=>release=r);const f=await fixture({expiry:6000,progressAvailable:true,passkeyGate:gate});
 const pending=f.events.approve();await flush();f.events['window:pageshow']({persisted:true});release();await pending;
 assert.equal(f.calls.length,1);assert.equal(f.els.approve.disabled,true);assert.match(f.els.status.textContent,/No decision sent/);
});
test('tab hidden/restored cancels automatic exact reads, rejects late response, manual refresh only for current exact URL',async()=>{
 let release,postRelease;const postGate=new Promise(r=>postRelease=r);const late=new Promise(r=>release=r);
 const f=await fixture({expiry:6000,progressAvailable:true,postGate,progressResponses:[async options=>{await late;assert.equal(options.signal.aborted,true);return{ok:true,json:async()=>progressRow('verified',7,2500)};},progressRow('readback',6,3000)]});
 const pending=f.events.approve();await flush();f.document.hidden=true;f.events['document:visibilitychange']();f.events['window:pageshow']({persisted:true});release();await flush();
 assert.match(f.els['server-progress'].textContent,/automatic checks stopped/);assert.doesNotMatch(f.els['server-progress'].textContent,/verified exact outcome/);
 f.document.hidden=false;f.advance(10000);await flush();assert.equal(f.calls.filter(x=>x.path===progressPath).length,1);
 f.location.pathname='/approval/other';await f.events.recover();assert.equal(f.calls.filter(x=>x.path===progressPath).length,1);
 f.location.pathname='/approval/'+id;await f.events.recover();assert.equal(f.calls.filter(x=>x.path===progressPath).length,2);assert.match(f.els['server-progress'].textContent,/Independent readback started/);
 postRelease();await pending;assert.equal(f.calls.filter(x=>x.options.method==='POST').length,1);
});
test('automatic progress has finite poll budget, no post replay even when approval deadline elapsed',async()=>{
 let release;const postGate=new Promise(r=>release=r);const f=await fixture({expiry:6000,progressAvailable:true,postGate,progressResponses:[progressRow('executing',5,1100)]});
 const pending=f.events.approve();await flush();
 for(let i=0;i<42;i++){f.advance(1500);await flush();}
 assert.equal(f.calls.filter(x=>x.path===progressPath).length,40);assert.match(f.els['server-progress'].textContent,/Automatic read-only checks ended/);
 assert.match(f.els.clock.textContent,/Submitted /);assert.equal(f.calls.filter(x=>x.options.method==='POST').length,1);
 release();await pending;
});

test('hung exact progress response times out even if fetch does not honor abort, ignores its late completion',async()=>{
 let release,postRelease;const postGate=new Promise(r=>postRelease=r),late=new Promise(r=>release=r);
 const f=await fixture({expiry:6000,progressAvailable:true,postGate,progressResponses:[async options=>{await late;assert.equal(options.signal.aborted,true);return{ok:true,json:async()=>progressRow('verified',7,2500)};}]});
 const pending=f.events.approve();await flush();f.advance(5000);await flush();
 assert.match(f.els['server-progress'].textContent,/Exact progress unavailable/);assert.match(f.els.clock.textContent,/Submitted 5s ago/);
 release();await flush();assert.doesNotMatch(f.els['server-progress'].textContent,/verified exact outcome/);
 f.advance(10000);await flush();assert.equal(f.calls.filter(x=>x.path===progressPath).length,1);
 postRelease();await pending;assert.equal(f.calls.filter(x=>x.options.method==='POST').length,1);
});
test('terminal expiry is an exact server observation, no new approval or automatic poll',async()=>{
 let release;const postGate=new Promise(r=>release=r);const f=await fixture({expiry:6000,progressAvailable:true,postGate,fail:'http',progressResponses:[progressRow('expired',2,6000)]});
 const pending=f.events.approve();await flush();assert.match(f.els['server-progress'].textContent,/Server recorded review expired before decision/);
 f.advance(10000);await flush();assert.equal(f.calls.filter(x=>x.path===progressPath).length,1);release();await pending;
 assert.match(f.els.status.textContent,/submission attempted.*not confirmed/);assert.equal(f.calls.filter(x=>x.options.method==='POST').length,1);
});

// Build the actual public audited plan through an opaque trusted fixture scope,
// then render its exact arguments/display with the real browser page. No live
// GitHub request, credential, proposal or journal mutation is involved.
async function dateFieldPlanDisplay(name){
 const fixedScope={owner:'FIXTURE',number:22,projectId:'PVT_FIXTURE',repositoryId:'R_FIXTURE',repo:'fixture-repository'};
 const target={...fixedScope,name},now=()=>1000;
 const state={complete:true,workflowScopeVerified:true,project:{id:target.projectId,owner:target.owner,number:target.number,visibility:'PRIVATE',closed:false},repository:{id:target.repositoryId,owner:target.owner,name:target.repo,visibility:'PRIVATE',archived:false,hasIssuesEnabled:true},fields:[],views:[],items:[],workflows:[],repositoryRecords:[],statusUpdates:[]};
 const never=()=>{throw Error('fixture must not mutate');};
 const trustedScope=await mintDateFieldFixtureScope({fixedScope,now,verifyFixtureScope:async(fixedScope,scopeFingerprint)=>({verified:true,qualificationOnly:true,fixedScope,scopeFingerprint,auditExpiresAt:601000})});
 const {plan}=await prepareAuditedDateFieldCapability({trustedScope,target,readState:async()=>structuredClone(state),verifyAudit:async()=> 'fixture-scope',backend:{gqlWithApprovalDeadline:never},journal:{state:async()=>null,claim:never,finish:never},delay:async()=>{}});
 const args=plan.validate(plan.operation,{owner:target.owner,number:target.number,name,dataType:'DATE'});
 const other=name==='Implemented'?'Completed':'Implemented';
 // The browser recognizes both valid field names, but the server plan binds
 // only its own exact name and scope, rejecting even a valid other name.
 assert.throws(()=>plan.validate(plan.operation,{...args,name:other}));
 assert.throws(()=>plan.validate(plan.operation,{...args,owner:'OTHER'}));
 return {operation:plan.operation,display:plan.display,args};
}
for(const name of ['Implemented','Completed'])test('actual trusted '+name+' DATE field plan renders only matching exact display and rejects substituted details',async()=>{
 const exact=await dateFieldPlanDisplay(name),{display,args}=exact,other=name==='Implemented'?'Completed':'Implemented';
 const f=await fixture(exact);
 assert.equal(f.els.summary.textContent,'Project FIXTURE #22 · Create one DATE field: '+name+'; existing field values and view configurations unchanged, new field unset.');
 assert.deepEqual(JSON.parse(f.els.details.textContent).display,display);assert.deepEqual(JSON.parse(f.els.details.textContent).arguments,args);
 assert.equal(f.els.approve.disabled,false);assert.equal(f.els.deny.disabled,false);assert.equal(f.calls.length,1);
 const variants=[
  {...exact,display:{...display,name:other}},
  {...exact,args:{...args,name:other}},
  {...exact,display:{...display,name:'Other'},args:{...args,name:'Other'}},
  {...exact,display:{...display,dataType:'TEXT'},args:{...args,dataType:'TEXT'}},
  {...exact,display:{...display,number:23}},
  {...exact,display:{...display,owner:'OTHER'}},
  {...exact,display:{...display,owner:'invalid owner'},args:{...args,owner:'invalid owner'}},
  {...exact,display:{...display,projectId:'bad'}},
  {...exact,display:{...display,projectId:'PVTF_FIXTURE'}},
  {...exact,display:{...display,projectNumber:22}},
  {...exact,display:{...display,existingValues:'set non-blank date'}},
  {...exact,display:{...display,existingValues:undefined}},
  {...exact,display:{...display,viewConfigurations:'changed'}},
  {...exact,display:{...display,viewConfigurations:undefined}},
  {...exact,display:{...display,operation:'gh_project_item_edit'}},
  {...exact,operation:'gh_project_item_edit'},
  {...exact,display:undefined},
  {...exact,args:{...args,date:'2099-01-01'}},
  {...exact,args:{...args,itemId:'PVTI_OTHER'}},
  {...exact,args:{...args,fieldId:'PVTF_OTHER'}},
  {...exact,display:{...display,date:'2099-01-01'}}
 ];
 for(const x of variants){const bad=await fixture(x);assert.equal(bad.els.approve.disabled,true);assert.equal(bad.els.deny.disabled,true);assert.equal(bad.events.approve,undefined);assert.equal(bad.events.deny,undefined);assert.equal(bad.calls.filter(c=>c.options.method==='POST').length,0);assert.match(bad.els.status.textContent,/Review not ready.*No decision sent/);}
});

test('exact TABLE creation review names the ordered columns and fails closed on any changed shape',async()=>{
 const operation='gh_project_view_create',fields=['PVTF_NOTES','PVTSSF_STATUS'];
 const args={owner:'FIXTURE',number:22,views:[{name:'<New table>',layout:'table',visibleFieldIds:fields}]};
 const display={operation,owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',newView:'<New table>',layout:'TABLE_LAYOUT',filter:'',sort:'None',group:'None',position:'Append after existing views',expectedPosition:'append',beforeViewOrder:['PVTV_DEFAULT','PVTV_CONTROL'],controlViewId:'PVTV_CONTROL',visibleFieldIds:fields,orderedFields:[{id:fields[0],name:'<Notes>'},{id:fields[1],name:'Status'}]};
 const good=await fixture({operation,args,display});assert.match(good.els.summary.textContent,/Create one table view: <New table>.*<Notes>.*Status.*Blank filter.*Append/);assert.equal(good.els.approve.disabled,false);assert.equal(good.calls.length,1);
 for(const bad of [{...display,newView:'wrong'},{...display,layout:'BOARD_LAYOUT'},{...display,filter:'status:Todo'},{...display,orderedFields:[...display.orderedFields].reverse()},{...display,position:'First'},{...display,beforeViewOrder:['PVTV_DEFAULT']},{...display,group:'Status'},undefined]){
  const f=await fixture({operation,args,display:bad});assert.equal(f.els.approve.disabled,true);assert.equal(f.els.deny.disabled,true);assert.equal(f.calls.filter(c=>c.options.method==='POST').length,0);
 }
 for(const bad of [{...args,pruneGhostViews:true},{...args,views:[{...args.views[0],filter:''}]},{...args,views:[{...args.views[0],visibleFieldIds:[...fields].reverse()}]},{...args,views:[...args.views,...args.views]}]){
  const f=await fixture({operation,args:bad,display});assert.equal(f.els.approve.disabled,true);assert.equal(f.els.deny.disabled,true);assert.equal(f.calls.filter(c=>c.options.method==='POST').length,0);
 }
});

for(const operation of ['gh_issue_create','gh_issue_close'])test('exact disposable lifecycle heading and mismatched approval refusal: '+operation,async()=>{
 const create=operation==='gh_issue_create',display={operation,owner:'FIXTURE',number:9002,projectId:'PVT_SYNTHETIC',repositoryId:'R_SYNTHETIC',repository:'FIXTURE/fixture-repository',title:'Synthetic issue',body:'Synthetic body',...(!create?{issueId:'I_SYNTHETIC',issueNumber:54,projectItemId:'PVTI_SYNTHETIC'}:{}),expected:create?'One new unassigned open issue, no Project membership':'Close as completed; expected Item closed workflow changes only this item Todo to Done; dates unchanged'},args=create?{owner:'FIXTURE',repo:'fixture-repository',title:display.title,body:display.body}:{owner:'FIXTURE',repo:'fixture-repository',number:54,reason:'completed',confirm:true};
 const x=await fixture({operation,args,display});assert.equal(x.els.approve.disabled,false);assert.match(x.els.summary.textContent,create?/Create one unassigned issue: Synthetic issue/:/Close disposable issue #54 as completed/);
 const badArgs=create?{...args,body:'different'}:{...args,reason:'not_planned'};for(const v of [{args:badArgs,display},{args,display:{...display,expected:'different'}},{args,display:{...display,repository:'OTHER/fixture-repository'}},{args,display:undefined}]){const f=await fixture({operation,...v});assert.equal(f.els.approve.disabled,true);assert.equal(f.els.deny.disabled,true);assert.equal(f.calls.filter(c=>c.options.method==='POST').length,0);}
});
