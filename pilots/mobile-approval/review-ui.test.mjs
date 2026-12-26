import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
const HTML=readFileSync(new URL('./review.html',import.meta.url),'utf8');
const script=HTML.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const id='00000000-0000-4000-8000-000000000000';
async function fixture({secure=true,expiry=2000,fail='none',receipt='executed',expireAfterPasskey=false,display,operation='fixture',args={value:'example'}}={}){
 let now=1000; const calls=[];const events={};const els=Object.fromEntries(['details','status','summary','approve','deny'].map(k=>[k,{textContent:'',disabled:true,addEventListener(n,fn){events[k]=fn}}]));
 const bytes=new Uint8Array([1]).buffer;const credential={type:'public-key',id:'AQ',rawId:bytes,getClientExtensionResults:()=>({}),response:{clientDataJSON:bytes,authenticatorData:bytes,signature:bytes,userHandle:null}};
 class FakeDate extends Date {static now(){return now;}}
 const context={document:{getElementById:k=>els[k]},location:{pathname:'/approval/'+id},window:{isSecureContext:secure,PublicKeyCredential:true},Date:FakeDate,Uint8Array,atob,btoa,navigator:{credentials:{get:async({publicKey})=>{assert.equal(publicKey.userVerification,'required');if(fail==='passkey')throw Error('SECRET vendor diagnostic');if(expireAfterPasskey)now=3000;return credential}}},fetch:async(path,options)=>{calls.push({path,options});if(options.method==='POST'){if(fail==='network')throw Error('SECRET network diagnostic');return {ok:fail!=='http',json:async()=>({status:receipt})};}return {ok:fail!=='load',json:async()=>({name:operation,arguments:args,display,expiresAt:expiry,options:{challenge:'AQ',allowCredentials:[{id:'AQ'}]}})};}};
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
