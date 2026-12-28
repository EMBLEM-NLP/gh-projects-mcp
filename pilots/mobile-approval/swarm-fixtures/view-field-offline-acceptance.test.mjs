// Offline acceptance seed, no network, no credentials, no service route.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const canon=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(canon).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}';
const copy=structuredClone;
const eq=(x,y)=>canon(x)===canon(y);
const digest=x=>createHash('sha256').update(canon(x)).digest('hex');
const P={id:'SYNTH_PROJECT',owner:'SYNTH_OWNER',number:22,title:'Fixture',visibility:'PRIVATE',closed:false,isTemplate:false,description:'original',readme:'old'};
const S={complete:true,synthetic:true,projects:[P],items:[{id:'SYNTH_I',projectId:P.id,fieldValues:{SYNTH_FIELD:'SYNTH_OPT'}}],fields:[{id:'SYNTH_FIELD',projectId:P.id,name:'State',dataType:'SINGLE_SELECT',options:[{id:'SYNTH_OPT',name:'Todo',color:'GRAY',description:''}]},{id:'SYNTH_ITER',projectId:P.id,name:'Sprint',dataType:'ITERATION',configuration:{startDate:'2026-12-25',duration:7,iterations:[{id:'SYNTH_PERIOD',startDate:'2026-12-25',duration:7,title:'Sprint A'}]}}],views:[{id:'SYNTH_DEFAULT',projectId:P.id,name:'Default',layout:'table',filter:'',visibleFieldIds:['SYNTH_FIELD'],sortBy:[],groupBy:null,verticalGroupBy:null},{id:'SYNTH_VIEW',projectId:P.id,name:'Disposable',layout:'table',filter:'',visibleFieldIds:['SYNTH_FIELD'],sortBy:[],groupBy:null,verticalGroupBy:null}],statusUpdates:[{id:'SYNTH_STATUS',projectId:P.id,status:'ON_TRACK',body:'old',startDate:null,targetDate:null}],reusableFields:[{id:'SYNTH_REUSABLE',owner:P.owner,dataType:'TEXT',name:'Shared'}],wrappers:[]};
const scope={owner:P.owner,number:P.number};
const cases={
gh_project_copy:[{sourceOwner:P.owner,number:22,targetOwner:P.owner,title:'Fixture copy',drafts:false},s=>{s.projects.push({...P,id:'SYNTH_NEW_PROJECT',number:23,title:'Fixture copy'});for(const key of ['fields','views'])for(const a of s[key].filter(x=>x.projectId===P.id))s[key].push({...a,id:'NEW_'+a.id,projectId:'SYNTH_NEW_PROJECT',...(key==='views'?{visibleFieldIds:a.visibleFieldIds.map(x=>'NEW_'+x)}:{})});}],
gh_project_create:[{owner:P.owner,title:'New fixture'},s=>{s.projects.push({id:'SYNTH_NEW_PROJECT',owner:P.owner,number:23,title:'New fixture',visibility:'PRIVATE',closed:false,isTemplate:false,description:'',readme:''});}],
gh_project_delete:[{...scope,confirm:true},s=>{s.projects=[];for(const key of ['items','fields','views','statusUpdates','wrappers'])s[key]=[];}],
gh_project_edit:[{...scope,title:'Revised',description:'new',readme:'new'},s=>Object.assign(s.projects[0],{title:'Revised',description:'new',readme:'new'})],
gh_project_mark_template:[{...scope,undo:false},s=>{s.projects[0].isTemplate=true;}],
gh_project_field_create:[{...scope,name:'Fixture notes',dataType:'TEXT'},s=>{s.fields.push({id:'SYNTH_NEW_FIELD',projectId:P.id,name:'Fixture notes',dataType:'TEXT'});} ],
gh_project_field_delete:[{fieldId:'SYNTH_FIELD',confirm:true},s=>{s.fields=s.fields.filter(x=>x.id!=='SYNTH_FIELD');delete s.items[0].fieldValues.SYNTH_FIELD;for(const v of s.views)v.visibleFieldIds=v.visibleFieldIds.filter(x=>x!=='SYNTH_FIELD');}],
gh_project_field_option_update:[{fieldId:'SYNTH_FIELD',options:[{id:'SYNTH_OPT',name:'Queued'},{name:'Blocked'}],allowRemove:false},s=>{s.fields[0].options=[{...s.fields[0].options[0],name:'Queued'},{id:'SYNTH_OPT2',name:'Blocked',color:'GRAY',description:''}];}],
gh_project_issue_field_set:[{...scope,action:'attach',issueFieldId:'SYNTH_REUSABLE',confirm:true},s=>{s.wrappers.push({id:'SYNTH_WRAPPER',projectId:P.id,issueFieldId:'SYNTH_REUSABLE'});} ],
gh_project_iteration_configure:[{fieldId:'SYNTH_ITER',startDate:'2026-12-25',duration:7,iterations:[{startDate:'2026-12-25',duration:7,title:'Sprint A revised'}]},s=>{s.fields[1].configuration.iterations[0].title='Sprint A revised';}],
gh_project_view_create:[{...scope,views:[{name:'New view',layout:'table',filter:'status:Todo',visibleFieldIds:['SYNTH_FIELD']}],pruneGhostViews:false},s=>{s.views.push({...s.views[0],id:'SYNTH_NEW_VIEW',name:'New view',filter:'status:Todo'});} ],
gh_project_view_create_ordered:[{...scope,name:'Ordered',layout:'table',visibleFieldIds:['SYNTH_FIELD'],sortBy:[{fieldId:'SYNTH_FIELD',direction:'asc'}],groupByFieldId:'SYNTH_FIELD'},s=>{s.views.push({...s.views[0],id:'SYNTH_NEW_VIEW',name:'Ordered',sortBy:[{fieldId:'SYNTH_FIELD',direction:'asc'}],groupBy:'SYNTH_FIELD'});} ],
gh_project_view_delete:[{...scope,viewName:'Disposable',confirm:true},s=>{s.views=s.views.filter(x=>x.id!=='SYNTH_VIEW');}],
gh_project_view_edit:[{...scope,viewName:'Disposable',name:'Revised view',layout:'board',filter:'status:Todo',visibleFieldIds:['SYNTH_FIELD']},s=>Object.assign(s.views[1],{name:'Revised view',layout:'board',filter:'status:Todo'})],
gh_status_update_create:[{projectId:P.id,status:'AT_RISK',body:'fixture report'},s=>{s.statusUpdates.push({id:'SYNTH_NEW_STATUS',projectId:P.id,status:'AT_RISK',body:'fixture report',startDate:null,targetDate:null});}],
gh_status_update_delete:[{statusUpdateId:'SYNTH_STATUS',confirm:true},s=>{s.statusUpdates=[];}],
gh_status_update_edit:[{statusUpdateId:'SYNTH_STATUS',status:'COMPLETE',body:'revised'},s=>Object.assign(s.statusUpdates[0],{status:'COMPLETE',body:'revised'})]
};
function beforeOf(){return copy(S);}
function plan(operation,args,before){
 const c=cases[operation];assert(c&&eq(args,c[0]),'fixture exact arguments only');
 assert(eq(before,S),'fixture complete private snapshot only');
 const after=copy(before);c[1](after);
 return {operation,arguments:copy(args),before:copy(before),after,digest:digest({operation,args,before})};
}
function gate(p,{decide,read,write,claimed}){
 assert(eq(read(),p.before),'precondition drift');const receipt=decide(p.digest);
 assert(receipt===p.digest,'denied or altered approval');
 assert(eq(read(),p.before),'post-approval drift');
 assert(!claimed.has(p.digest),'already claimed');
 claimed.add(p.digest);write(); // Any failure retains claim; never retry.
 assert(eq(read(),p.after),'independent readback mismatch');return true;
}
let checks=0;for(const [op,[args]] of Object.entries(cases)){
 const base=beforeOf(),p=plan(op,args,base),claimed=new Set();let state=base,calls=0;
 const read=()=>state; const write=()=>{calls++;state=copy(p.after)};
 const reject=(d)=>assert.throws(()=>gate(p,{decide:d,read,write,claimed}));
 reject(()=>null);assert.equal(calls,0);checks++;
 reject(()=>digest('wrong'));assert.equal(calls,0);checks++;
 assert.throws(()=>plan(op,{...args,extra:true},base));checks++;
 assert(gate(p,{decide:x=>x,read,write,claimed}));assert.equal(calls,1);checks++;
 state=base;reject(x=>x);assert.equal(calls,1);checks++;
 const drift=copy(base);drift.complete=false;state=drift;assert.throws(()=>gate(p,{decide:x=>x,read,write,claimed:new Set()}));assert.equal(calls,1);checks++;
 state=base;const secondClaims=new Set();assert.throws(()=>gate(p,{decide:x=>x,read,write:()=>{calls++;state=copy(p.after);state.complete=false;},claimed:secondClaims}),/readback/);assert(secondClaims.has(p.digest));checks++;
 state=base;assert.throws(()=>gate(p,{decide:x=>x,read,write,claimed:secondClaims}));assert.equal(calls,2);checks++;
}
console.log(JSON.stringify({fixtureOperations:Object.keys(cases).length,checks,networkCalls:0,liveWrites:0,fixtureOnly:true}));

