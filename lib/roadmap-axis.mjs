// Offline semantic prototype. No browser session, endpoint, token, or registration.
// Host must bind an actual documented UI driver; no hidden DOM/network endpoints.
import {createHash} from 'node:crypto';
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const canonical=x=>JSON.stringify(x,(_,v)=>obj(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const eq=(a,b)=>canonical(a)===canonical(b), hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const str=x=>typeof x==='string'&&x.length>0&&x.length<=256;
const isId=(x,p)=>str(x)&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(x);
const unique=xs=>Array.isArray(xs)&&xs.every(x=>str(x?.id))&&new Set(xs.map(x=>x.id)).size===xs.length;
const fail=m=>{throw Error('Roadmap date fields denied: '+m)};
export const CAPABILITY='browser-ui:roadmapDateFields';
export function validateRoadmapAxisArguments(args){
 if(!obj(args)||!eq(Object.keys(args).sort(),['number','owner','roadmapDateFields','viewId','viewName'].sort())||!str(args.owner)||!Number.isSafeInteger(args.number)||args.number<1||!isId(args.viewId,'PVTV')||!str(args.viewName)||!obj(args.roadmapDateFields)||!eq(Object.keys(args.roadmapDateFields).sort(),['expected','requested'])||!['expected','requested'].every(k=>obj(args.roadmapDateFields[k])&&eq(Object.keys(args.roadmapDateFields[k]).sort(),['startFieldId','targetFieldId'])&&['startFieldId','targetFieldId'].every(f=>args.roadmapDateFields[k][f]===null||isId(args.roadmapDateFields[k][f],'PVTF'))&&(args.roadmapDateFields[k].startFieldId===null||args.roadmapDateFields[k].startFieldId!==args.roadmapDateFields[k].targetFieldId)))fail('exclusive exact view and distinct DATE field pair required');
 return structuredClone(args);
}
export function validateRoadmapAxisReadArguments(args){if(!obj(args)||Object.keys(args).some(k=>!['number','owner','viewId','viewName'].includes(k))||!str(args.owner)||!Number.isSafeInteger(args.number)||args.number<1||!isId(args.viewId,'PVTV')||(Object.hasOwn(args,'viewName')&&!str(args.viewName)))fail('exact view identity required for browser observation');return structuredClone(args);}
export const unsupportedRoadmapAxis=()=>({ok:false,code:'BROWSER_CAPABILITY_UNAVAILABLE',capability:CAPABILITY,roadmapDateFields:null,source:'unavailable',mutated:false,retryAllowed:false});
export function createRoadmapAxisAdapter({enabled=false,readCompleteNative,readSavedBrowser,applyOneAxis,verifyIsolation,consumeApproval,assertDeadline,journal}={}){
 // enabled is owner-local host configuration, never client arguments.
 if(enabled!==true)return Object.freeze({available:false,inspect:async()=>unsupportedRoadmapAxis(),prepare:async()=>unsupportedRoadmapAxis(),execute:async()=>unsupportedRoadmapAxis()});
 if(![readCompleteNative,readSavedBrowser,applyOneAxis,verifyIsolation,consumeApproval,assertDeadline,journal?.state,journal?.claim,journal?.finish].every(f=>typeof f==='function'))fail('owner-only browser driver, independent reader, approval and durable journal required');
 const plans=new WeakMap();
 async function collect(args){
  const n=await readCompleteNative(args), b=await readSavedBrowser(args);
  if(n?.complete!==true||n.project?.owner!==args.owner||n.project.number!==args.number||n.project.visibility!=='PRIVATE'||n.project.closed!==false||!isId(n.project.id,'PVT')||!['views','fields','items','workflows','repositoryRecords','statusUpdates'].every(k=>unique(n[k])))fail('complete isolated native Project inventory required');
  const matches=n.views.filter(v=>v.id===args.viewId||(str(args.viewName)&&String(v.name).toLowerCase()===args.viewName.toLowerCase()));
  if(matches.length!==1||matches[0].id!==args.viewId||(str(args.viewName)&&matches[0].name!==args.viewName)||matches[0].layout!=='ROADMAP_LAYOUT'||!Number.isSafeInteger(matches[0].number)||matches[0].number<1)fail('exact roadmap view mismatch');
  const v=matches[0],url='https://github.com/orgs/'+args.owner+'/projects/'+args.number+'/views/'+v.number;
  if(b?.source!=='documented-github-ui'||b.saved!==true||b.url!==url||b.viewName!==v.name||b.layout!=='roadmap'||!str(b.startLabel)||!str(b.targetLabel))fail('fresh saved Date fields selections unavailable');
  // Browser may present names only; map uniquely against independently read,
  // complete native DATE fields. Do not derive IDs from undocumented DOM.
  function one(label){const rows=n.fields.filter(f=>f.name===label);if(rows.length!==1||rows[0].dataType!=='DATE'||rows[0].isIssueField!==false||!isId(rows[0].id,'PVTF'))fail('missing, ambiguous, or non-DATE UI label');return rows[0];}
  function selected(label,role){const none='No '+role+' date';if(label===none){if(n.fields.some(f=>f.name===none))fail('ambiguous No date label');return {id:null,name:none};}return one(label);}
  function wanted(fieldId,role){if(fieldId===null){const name='No '+role+' date';if(n.fields.some(f=>f.name===name))fail('ambiguous No date label');return {id:null,name};}const f=n.fields.find(f=>f.id===fieldId);if(!f||one(f.name).id!==f.id)fail('unqualified DATE field');return f;}
  const start=selected(b.startLabel,'start'),target=selected(b.targetLabel,'target'),nextStart=args.roadmapDateFields?wanted(args.roadmapDateFields.requested.startFieldId,'start'):start,nextTarget=args.roadmapDateFields?wanted(args.roadmapDateFields.requested.targetFieldId,'target'):target;
  if(start.id!==null&&start.id===target.id)fail('ambiguous DATE fields');
  return {n:structuredClone(n),axis:{startFieldId:start.id,targetFieldId:target.id},labels:{start:start.name,target:target.name},nextLabels:{start:nextStart.name,target:nextTarget.name},viewNumber:v.number,url};
 }
 function projected(n,viewId){const x=structuredClone(n);delete x.project.updatedAt;for(const v of x.views)if(v.id===viewId)delete v.updatedAt;return x;}
 async function inspect(args){const a=validateRoadmapAxisReadArguments(args),s=await collect(a);return {ok:true,source:'documented-github-ui',roadmapDateFields:s.axis,labels:s.labels,viewId:a.viewId,layout:'roadmap'};}
 async function prepare(raw){const args=validateRoadmapAxisArguments(raw);const base=await collect(args);const scope=await verifyIsolation(args,base.n);
  if(typeof scope!=='string'||!scope.length)fail('independent exact operation scope unavailable');
  if(!eq(base.axis,args.roadmapDateFields.expected))fail('expected saved axis pair differs');
  const desired=args.roadmapDateFields.requested, changed=['startFieldId','targetFieldId'].filter(k=>base.axis[k]!==desired[k]);
  if(changed.length!==1)fail(changed.length===0?'no change':'two axis changes require separate approvals and fresh readback');
  const role=changed[0]==='startFieldId'?'start':'target';
  const exact={operation:'gh_project_view_edit',capability:CAPABILITY,args,projectId:base.n.project.id,viewNumber:base.viewNumber,old:base.axis,desired,oldLabels:base.labels,newLabels:base.nextLabels,role,scope};
  const intentKey=hash(['roadmap-axis-intent-v1',base.n.project.id,args.viewId,role,base.axis,desired]), fingerprint=hash(base);
  if(await journal.state(intentKey)!==null)fail('intent consumed');
  const handle=Object.freeze({intentKey,display:Object.freeze(structuredClone(exact))});
  plans.set(handle,{args,base,scope,intentKey,fingerprint,role,exact});
  return handle;
 }
 async function execute(handle,approval){
  const p=plans.get(handle);if(!p)fail('untrusted or forged plan');const {args,base,scope,intentKey,fingerprint,role,exact}=p;
  if(await journal.state(intentKey)!==null)fail('intent consumed');
  // Authenticated host consumes a cryptographic approval for exact digest,
  // caller, view, old/new field IDs and scoped fingerprint; no client boolean.
  const deadline=await consumeApproval({approval,exact:structuredClone(exact),fingerprint,intentKey});assertDeadline(deadline);
  const fresh=await collect(args);if(!eq(fresh,base)||await verifyIsolation(args,fresh.n)!==scope)fail('state or scope changed after approval');
  assertDeadline(deadline);if(await journal.claim(intentKey)!==true)fail('already claimed');
  let verified=false;
  try{
   // Last read before actual browser edit. The actual UI driver must call
   // the supplied beforeFirstMutation callback immediately before the first
   // potentially persistent selection or Save click. No further mutation
   // automatic fallback, reapply or retry is allowed.
   const last=await collect(args);
   if(!eq(last,base)||await verifyIsolation(args,last.n)!==scope)fail('state changed after durable claim');
   assertDeadline(deadline);
   let dispatchCount=0;
   const receipt=await applyOneAxis({url:base.url,viewId:args.viewId,viewName:args.viewName,role,fromLabel:base.labels[role],toLabel:base.nextLabels[role],beforeFirstMutation:()=>{if(dispatchCount++)fail('already dispatched');assertDeadline(deadline);}});
   if(dispatchCount!==1||receipt?.saved!==true||receipt?.source!=='documented-github-ui'||receipt?.url!==base.url)fail('no independent save receipt');
   // Must reopen the exact saved view and inspect actual selections, not
   // rely on transient UI checkmarks or browser action acknowledgement.
   const after=await collect(args);
   verified=eq(after.axis,args.roadmapDateFields.requested)&&eq(projected(after.n,args.viewId),projected(base.n,args.viewId))&&await verifyIsolation(args,after.n)===scope;
  }catch{}
  try{if(await journal.finish(intentKey,verified?'verified':'uncertain')!==true)verified=false;}catch{verified=false;}
  return {ok:verified,status:verified?'verified':'uncertain',mutated:verified?true:null,retryAllowed:false};
 }
 return Object.freeze({available:true,inspect,prepare,execute});
}
