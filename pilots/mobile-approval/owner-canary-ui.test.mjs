
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
const HTML=readFileSync(new URL('./owner-canary.html',import.meta.url),'utf8');
import vm from 'node:vm';
const source=HTML.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const origin='https://fixture.example.ts.net:8444',path='/approval/00000000-0000-4000-8000-000000000000';
const good={enrolled:true,pending:origin+path,pendingExpiresAt:180000,diagnostic:'REVIEW_PREPARED',scope:'one fixed exact project membership addition'};
async function setup(initial,serviceOrigin=origin){
 let now=1000, reqs=[],timers=[],response=initial;const events={};
 const el=()=>({hidden:true,textContent:'',href:'',disabled:false,children:[],removeAttribute(n){this[n]=''},append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes}});
 const els=Object.fromEntries(['scope','state','pending','refresh','expiry','message','enrollCard','code','enroll','connectorInstructions','ownerInstructions','ownerActions','actionState','actionList'].map(k=>[k,el()]));
 class Clock extends Date{static now(){return now;}}
 const context={document:{getElementById:k=>els[k],createElement:el},location:{origin:serviceOrigin,hash:'',pathname:'/'},window:{addEventListener(name,fn){events[name]=fn}},Date:Clock,URL,setTimeout:fn=>{timers.push(fn);return timers.length-1;},clearTimeout:()=>{},fetch:async(path,opts)=>{reqs.push({path,opts});const value=await (typeof response==='function'?response(path,opts):response);return value?.httpFail?{ok:false}:{ok:true,json:async()=>value}},atob,btoa};
 vm.runInNewContext(source,context);await new Promise(setImmediate);
 return {els,reqs,timers,events,update:async (v)=>{response=v;await els.refresh.onclick();},time:t=>now=t,call:()=>els.refresh.onclick(),setResponse:v=>response=v};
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
for(const o of [f,g,no,timer,seq])for(const req of o.reqs){assert.equal(req.path,'/api/canary/status');assert.equal(req.opts.method,'GET');assert.equal(req.opts.credentials,'same-origin');assert.equal(req.opts.cache,'no-store');assert.equal(req.opts.redirect,'error');}
assert.ok(HTML.includes("Bookmark this specific service's root page"));
const membershipOrigin='https://fixture.example.ts.net:8445';const member=await setup({...good,pending:membershipOrigin+path},membershipOrigin);assert.equal(member.els.pending.hidden,false);assert.equal(member.els.pending.href,membershipOrigin+path);assert.ok(member.els.scope.textContent.includes(membershipOrigin));await member.update(good);assert.equal(member.els.pending.hidden,true);assert.equal(member.els.pending.href,'');
});

const action=(id='date-1',intentState=null)=>({id,title:'<Synthetic title>',field:'Implemented',date:'2026-12-25',intentState,requiresFreshPreflight:true});
const ownerState={enrolled:true,pending:null,pendingExpiresAt:null,diagnostic:'NOT_STARTED',scope:'two explicitly configured owner-local DATE actions',configuredActions:[action(),action('date-2')],proposalQuarantined:false};
const btn=(f,i=0)=>f.els.actionList.children[i].children[1];
const receipt={status:'awaiting-operator-review',mutated:false,id:path.split('/').at(-1),approvalUrl:origin+path,expiresAt:180000};
test('owner-local list is inert on initial load, explicit click makes only one prepare and then GET',async()=>{
 const f=await setup(ownerState);assert.equal(f.els.ownerActions.hidden,false);assert.equal(f.els.connectorInstructions.hidden,true);assert.equal(f.els.ownerInstructions.hidden,false);
 assert.equal(f.reqs.length,1);assert.equal(btn(f).disabled,false);assert.equal(f.els.actionList.children[0].children[0].textContent.includes('<Synthetic title>'),true);
 const first=btn(f),second=btn(f,1);f.setResponse((p)=>p.endsWith('/prepare')?receipt:{...ownerState,pending:origin+path,pendingExpiresAt:180000,diagnostic:'REVIEW_PREPARED'});
 await Promise.all([first.onclick(),second.onclick(),first.onclick()]);
 assert.deepEqual(f.reqs.map(r=>[r.path,r.opts.method]),[['/api/canary/status','GET'],['/api/canary/prepare','POST'],['/api/canary/status','GET']]);
 assert.deepEqual(JSON.parse(f.reqs[1].opts.body),{action:'date-1'});assert.equal(f.reqs[1].opts.redirect,'error');assert.equal(f.els.pending.hidden,false);assert.equal(f.els.pending.href,origin+path);assert.equal(btn(f).disabled,true);
});
test('quarantine, pending, invalid metadata, unenrolled, uncertain or unavailable all refuse prepare',async()=>{
 const cases=[{...ownerState,proposalQuarantined:true},{...ownerState,pending:origin+path,pendingExpiresAt:180000},{...ownerState,configuredActions:[action(),action('date-2','uncertain')]},{...ownerState,configuredActions:[action(),action('date-2','claimed')]},{...ownerState,configuredActions:[action(),action('date-2','unavailable')]},{...ownerState,enrolled:false},{...ownerState,diagnostic:'DECISION_UNCERTAIN'},{...ownerState,diagnostic:'REVIEW_PREPARED'},{...ownerState,diagnostic:'unrecognized'},{...ownerState,diagnostic:'DECISION_EXECUTED'},{...ownerState,configuredActions:[action(),action()]},{...ownerState,configuredActions:[{...action(),date:'2026-02-30'}]},{...ownerState,proposalQuarantined:undefined}];
 for(const state of cases){const f=await setup(state);for(const row of f.els.actionList.children){assert.equal(row.children[1].disabled,true);await row.children[1].onclick();}assert.equal(f.reqs.length,1);}
 const verified=await setup({...ownerState,configuredActions:[action('date-1','verified'),action('date-2')]});assert.equal(btn(verified).disabled,true);assert.equal(btn(verified,1).disabled,false);
});
test('unknown prepare acknowledgement is sticky, no automatic retry or navigation',async()=>{
 for(const bad of [{httpFail:true},{...receipt,approvalUrl:'https://evil.test'+path},{...receipt,mutated:true}]){
  const f=await setup(ownerState);const stale=btn(f);f.setResponse(bad);await stale.onclick();assert.equal(f.reqs.length,2);assert.match(f.els.actionState.textContent,/Do not retry/);
  await f.update(ownerState);for(const row of f.els.actionList.children){assert.equal(row.children[1].disabled,true);await row.children[1].onclick();}await stale.onclick();
  assert.equal(f.reqs.filter(r=>r.opts.method==='POST').length,1);assert.equal(f.els.pending.hidden,true);
 }
});
test('valid prepare but missing follow-up review status never enables the next action',async()=>{
 const f=await setup(ownerState);f.setResponse((p)=>p.endsWith('/prepare')?receipt:ownerState);await btn(f).onclick();assert.match(f.els.actionState.textContent,/Do not retry/);assert.equal(f.els.pending.hidden,true);
 await f.update(ownerState);assert.equal(btn(f).disabled,true);assert.equal(f.reqs.filter(r=>r.opts.method==='POST').length,1);
});

test('owner-local label assignment exact issue+label shown, only prepare posts, no automatic decision',async()=>{
 const assignment={id:'label-assignment',title:'<Disposable issue>',issueNumber:3,labelName:'canary-label-qualification-v1',requiresFreshPreflight:true,intentState:null};
 const state={...ownerState,configuredActions:[assignment]};const f=await setup(state);
 assert.match(f.els.actionList.children[0].children[0].textContent,/Issue #3: <Disposable issue>.*Add label canary-label-qualification-v1/);
 assert.equal(btn(f).textContent,'Prepare review: add label canary-label-qualification-v1');assert.equal(f.reqs.length,1);
 f.setResponse(p=>p.endsWith('/prepare')?receipt:{...state,pending:origin+path,pendingExpiresAt:180000,diagnostic:'REVIEW_PREPARED'});
 await btn(f).onclick();assert.deepEqual(JSON.parse(f.reqs[1].opts.body),{action:'label-assignment'});
 assert.equal(f.reqs.filter(r=>r.opts.method==='POST').length,1);assert.equal(f.els.pending.hidden,false);
 for(const actions of [[assignment,action()],[{...assignment,issueNumber:2}],[{...assignment,labelName:'other'}],[{...assignment,date:'2026-12-25'}]]){
  const q=await setup({...state,configuredActions:actions});assert.equal(q.els.actionList.children.length,0);assert.equal(q.reqs.length,1);
 }
});

test('restored Safari history invalidates old actions, requires explicit read-only refresh',async()=>{
 const f=await setup(ownerState),stale=btn(f);
 f.events.pagehide({persisted:true});f.events.pageshow({persisted:true});
 assert.equal(f.els.pending.hidden,true);assert.equal(f.els.actionList.children.length,0);assert.match(f.els.state.textContent,/Refresh status/);assert.equal(f.reqs.length,1);
 await stale.onclick();assert.equal(f.reqs.length,1);
 await f.update({...ownerState,navigationDiagnostic:'REVIEW_UNAVAILABLE'});
 assert.match(f.els.message.textContent,/earlier review link was unavailable/);assert.equal(btn(f).disabled,false);
 assert.equal(f.reqs.every(r=>r.opts.method==='GET'),true);
});
test('restored pending link cannot be clicked and old in-flight status cannot repopulate controls',async()=>{
 const f=await setup(good),click=f.els.pending.onclick;
 let resolve;f.setResponse(new Promise(r=>resolve=r));const pending=f.call();
 f.events.pageshow({persisted:true});resolve(good);await pending;
 assert.equal(f.els.pending.hidden,true);assert.equal(f.els.pending.href,'');let prevented=false;click({preventDefault(){prevented=true}});assert.equal(prevented,true);
 assert.equal(f.reqs.every(r=>r.opts.method==='GET'),true);
});
test('stale navigation advisory cannot override uncertain, quarantined or consumed lifecycle state',async()=>{
 for(const s of [{...ownerState,diagnostic:'DECISION_UNCERTAIN'},{...ownerState,proposalQuarantined:true},{...ownerState,configuredActions:[action('date-1','unavailable')]}]){
  const f=await setup({...s,navigationDiagnostic:'REVIEW_UNAVAILABLE'});assert.equal(btn(f).disabled,true);await btn(f).onclick();assert.equal(f.reqs.length,1);
 }
});
test('restoring page during prepare acknowledgement blocks any new action, no retry',async()=>{
 const f=await setup(ownerState),stale=btn(f);let resolve;
 f.setResponse(p=>p.endsWith('/prepare')?new Promise(r=>resolve=r):ownerState);
 const pending=stale.onclick();await new Promise(setImmediate);f.events.pagehide({persisted:true});f.events.pageshow({persisted:true});
 resolve(receipt);await pending;assert.match(f.els.actionState.textContent,/Do not retry/);
 await f.update(ownerState);assert.equal(btn(f).disabled,true);await stale.onclick();assert.equal(f.reqs.filter(r=>r.opts.method==='POST').length,1);
});

test('DATE field create action is distinct, exact and rejects mixed or arbitrary scope',async()=>{
 const field={id:'date-field-create',title:'Create custom DATE field',fieldName:'Implemented',dataType:'DATE',intentState:null,requiresFreshPreflight:true};
 const state={...ownerState,configuredActions:[field]},f=await setup(state);
 assert.match(f.els.actionList.children[0].children[0].textContent,/Create custom DATE field Implemented/);
 assert.match(btn(f).textContent,/create DATE field Implemented/);
 assert.equal(btn(f).disabled,false);
 f.setResponse(p=>p.endsWith('/prepare')?receipt:{...state,pending:origin+path,pendingExpiresAt:180000,diagnostic:'REVIEW_PREPARED'});
 await btn(f).onclick();assert.deepEqual(JSON.parse(f.reqs[1].opts.body),{action:'date-field-create'});assert.equal(f.reqs[1].opts.redirect,'error');
 assert.equal(f.els.pending.hidden,false);assert.equal(btn(f).disabled,true);
 for(const actions of [[field,action()],[{...field,fieldName:'Other'}],[{...field,dataType:'TEXT'}],[{...field,date:'2026-12-25'}],[{...field,labelName:'x'}]]){
  const q=await setup({...state,configuredActions:actions});assert.equal(q.els.actionList.children.length,0);assert.equal(q.reqs.length,1);
 }
});

test('stable owner page only prepares one exact view-create action without automatic approval',async()=>{
 const action={id:'view-create',title:'Create one new table view',viewName:'<New table>',projectNumber:22,layout:'Table',filter:'Blank',sort:'None',group:'None',position:'Append after existing views',existingViewsUnchanged:true,visibleFieldIds:['PVTF_NOTES','PVTSSF_STATUS'],orderedFields:[{id:'PVTF_NOTES',name:'<Notes>'},{id:'PVTSSF_STATUS',name:'Status'}],intentState:null,requiresFreshPreflight:true};
 const state={...ownerState,configuredActions:[action]};
 const good=await setup(state);const [label,button]=good.els.actionList.children[0].children;
 assert.match(label.textContent,/Project #22.*<New table>.*<Notes>.*Status.*Blank filter.*Append/);assert.equal(button.disabled,false);assert.equal(good.reqs.length,1);
 good.setResponse((url)=>url.endsWith('/prepare')?{status:'awaiting-operator-review',id:path.slice('/approval/'.length),approvalUrl:origin+path,expiresAt:180000,mutated:false}:{...goodState,pending:origin+path,pendingExpiresAt:180000});
 async function click(){await button.onclick();}
 const goodState={...state,diagnostic:'REVIEW_PREPARED'};
 await click();assert.equal(good.reqs.filter(x=>x.opts.method==='POST').length,1);assert.deepEqual(JSON.parse(good.reqs.find(x=>x.opts.method==='POST').opts.body),{action:'view-create'});assert.equal(good.els.pending.hidden,false);
 for(const bad of [{...action,layout:'Board'},{...action,filter:'status:Todo'},{...action,orderedFields:[...action.orderedFields].reverse()},{...action,position:'First'},{...action,field:'Implemented'},{...action,existingViewsUnchanged:false}]){
  const f=await setup({...state,configuredActions:[bad]});assert.equal(f.els.actionList.children.length,0);assert.equal(f.reqs.length,1);
 }
 const mixed=await setup({...state,configuredActions:[action,{id:'date-1',title:'Other',field:'Implemented',date:'2026-12-25',intentState:null,requiresFreshPreflight:true}]});assert.equal(mixed.els.actionList.children.length,0);
});

for(const fieldName of ['Implemented','Completed'])test('clean consumed '+fieldName+' DATE-field expiry is advisory only; ambiguous and quarantined states retain refusal',async()=>{
 const f={id:'date-field-create',title:'Create custom DATE field',fieldName,dataType:'DATE',intentState:'unavailable',requiresFreshPreflight:true};
 const st={...ownerState,diagnostic:'REVIEW_PREPARED',configuredActions:[f],reviewExpiredUnclaimed:true};
 const good=await setup(st);assert.match(good.els.actionState.textContent,/Review window expired.*one-review session is consumed.*Do not prepare again/);assert.equal(btn(good).disabled,true);await btn(good).onclick();assert.equal(good.reqs.length,1);
 for(const v of [{...st,proposalQuarantined:true},{...st,configuredActions:[{...f,intentState:'claimed'}]},{...st,configuredActions:[{...f,intentState:'uncertain'}]},{...st,diagnostic:'DECISION_APPROVE_RECEIVED'},{...st,diagnostic:'DECISION_UNCERTAIN'},{...st,reviewExpiredUnclaimed:false}]){
  const x=await setup(v);assert.doesNotMatch(x.els.actionState.textContent,/Review window expired/);assert.equal(btn(x).disabled,true);await btn(x).onclick();assert.equal(x.reqs.length,1);
 }
 const forged=await setup({...st,diagnostic:'NOT_STARTED',configuredActions:[{...f,intentState:null}]});assert.equal(btn(forged).disabled,true);await btn(forged).onclick();assert.equal(forged.reqs.length,1);
});
