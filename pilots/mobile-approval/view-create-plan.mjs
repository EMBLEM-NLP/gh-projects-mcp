// Offline owner-local qualification candidate: one new TABLE view, no listener,
// generic host registration, pruning, ordering edits or second mutation.
import {createHash} from 'node:crypto';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {makeProjectViewApi} from '../../lib/view-api.mjs';
import {createFixedViewRenameReader} from './view-rename-plan.mjs';
const op='gh_project_view_create';
const fail=m=>{throw Error('Exact view creation denied: '+m)};
const s=x=>typeof x==='string'&&x.length>0&&x.length<=1024;
const id=(x,p)=>s(x)&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(x);
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const eq=(a,b)=>canonical(a)===canonical(b),hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const unique=xs=>Array.isArray(xs)&&xs.every(x=>s(x?.id))&&new Set(xs.map(x=>x.id)).size===xs.length;
const byId=xs=>[...xs].sort((a,b)=>a.id.localeCompare(b.id));
const validFields=xs=>Array.isArray(xs)&&xs.length>0&&xs.length<=10&&xs.every(x=>s(x)&&/^PVT[A-Z]*_[A-Za-z0-9_-]+$/.test(x))&&new Set(xs).size===xs.length;
const exactTarget=t=>{t=structuredClone(t??{});if(!s(t.owner)||t.owner!==t.repoOwner||!s(t.repo)||!id(t.repositoryId,'R')||!id(t.projectId,'PVT')||!Number.isSafeInteger(t.number)||t.number<1||!id(t.controlViewId,'PVTV')||!s(t.newName)||t.newName.trim()!==t.newName||!validFields(t.visibleFieldIds)||t.visibleFieldIds.length!==2||!Array.isArray(t.dateFieldIds)||t.dateFieldIds.length!==2||!t.dateFieldIds.every(x=>id(x,'PVTF'))||new Set(t.dateFieldIds).size!==2||!Array.isArray(t.orderedItemIds)||!t.orderedItemIds.length||!t.orderedItemIds.every(x=>id(x,'PVTI'))||new Set(t.orderedItemIds).size!==t.orderedItemIds.length)fail('fixed private project, control view and ordered fields required');return t;};
function sameCatalog(a,b){return eq(byId(a),byId(b))}
export function createFixedViewCreateReader({target,callRead,query,verifyIsolation,backend,ownerRoot}={}){
 target=exactTarget(target);
 const read=createFixedViewRenameReader({target,callRead,query,verifyIsolation,backend,ownerRoot});
 const native=makeProjectViewApi({gql:backend.gql.bind(backend),ownerRoot});
 return async()=>{
  const first=native.readProject(target.owner,target.number),state=await read(),last=native.readProject(target.owner,target.number);
  if(!eq(first,last)||first.id!==target.projectId||!unique(first.views)||!sameCatalog(first.views,state.views))fail('ordered native view connection changed');
  return {...state,viewOrder:first.views.map(v=>v.id)};
 };
}
export async function createFixedViewCreatePlan({target,readState}={}){
 target=exactTarget(target);if(typeof readState!=='function')fail('trusted complete reader required');
 const args=Object.freeze({owner:target.owner,number:target.number,views:Object.freeze([Object.freeze({name:target.newName,layout:'table',visibleFieldIds:Object.freeze([...target.visibleFieldIds])})])});
 function validate(name,input){if(name!==op||!eq(input,args))fail('different exact action; filter, prune and additional views forbidden');return args;}
 async function collect(){
  const x=await readState(),p=x?.project,r=x?.repository;
  if(x?.complete!==true||x.workflowScopeVerified!==true||p?.id!==target.projectId||p.owner!==target.owner||p.number!==target.number||p.visibility!=='PRIVATE'||p.closed!==false||r?.id!==target.repositoryId||r.owner!==target.repoOwner||r.name!==target.repo||r.visibility!=='PRIVATE'||!unique(x.views)||!unique(x.fields)||!unique(x.items)||!unique(x.workflows)||!unique(x.repositoryRecords)||!unique(x.statusUpdates)||!Array.isArray(x.viewOrder)||x.viewOrder.length!==x.views.length||!eq([...x.viewOrder].sort(),x.views.map(v=>v.id).sort())||!x.views.every(v=>v.visibleFieldsComplete===true&&v.sortComplete===true&&v.groupByFieldsComplete===true&&v.verticalGroupByFieldsComplete===true))fail('complete isolated private scope and ordered views required');
  // Both independently reviewed DATE fields must exist exactly once, with no
  // populated values (including malformed null-valued nodes) on any item.
  for(const [index,name] of ['Implemented','Completed'].entries()){
   const fields=x.fields.filter(f=>f.name?.toLowerCase()===name.toLowerCase());
   if(fields.length!==1||fields[0].id!==target.dateFieldIds[index]||fields[0].name!==name||fields[0].dataType!=='DATE'||fields[0].type!=='ProjectV2Field'||fields[0].isIssueField!==false)fail('reviewed DATE field identity changed');
  }
  if(!eq(x.items.map(i=>i.id),target.orderedItemIds)||x.items.some(i=>!i.projectFieldValues||target.dateFieldIds.some(id=>Object.hasOwn(i.projectFieldValues,id))))fail('exact ordered project items or blank DATE values changed');
  return structuredClone(x);
 }
 const base=await collect();
 if(base.views.length<1||base.views.length>=49||!base.views.some(v=>v.id===target.controlViewId)||!base.views.some(v=>v.number===1)||base.views.some(v=>v.name.toLowerCase()===target.newName.toLowerCase()))fail('default/control views or unique new name missing');
 const expectedFields=target.visibleFieldIds.map(i=>{const f=base.fields.find(x=>x.id===i);if(!f||!s(f.name)||!s(f.dataType)||!s(f.type))fail('unknown field metadata');return{id:f.id,name:f.name,dataType:f.dataType,type:f.type};});
 const intentKey=hash([op,target.projectId,target.newName.toLowerCase()]),fingerprint=hash([intentKey,base,args]);
 const display=Object.freeze({operation:op,owner:target.owner,number:target.number,projectId:target.projectId,newView:target.newName,layout:'TABLE_LAYOUT',filter:'',visibleFieldIds:Object.freeze([...target.visibleFieldIds]),beforeViewOrder:Object.freeze([...base.viewOrder]),expectedPosition:'append',controlViewId:target.controlViewId,dateFieldIds:Object.freeze([...target.dateFieldIds]),orderedItemIds:Object.freeze([...target.orderedItemIds]),bothDateFieldsBlank:true});
 function matches(v){return id(v?.id,'PVTV')&&v.name===target.newName&&Number.isSafeInteger(v.number)&&v.number>1&&!base.views.some(x=>x.id===v.id||x.number===v.number)&&v.layout==='TABLE_LAYOUT'&&v.filter===''&&eq(v.visibleFields,expectedFields)&&eq(v.sortByFields,[])&&eq(v.groupByFields,[])&&eq(v.verticalGroupByFields,[])&&v.showHierarchy===null&&s(v.createdAt)&&s(v.updatedAt);}
 async function read(){
  const state=await collect(),added=state.views.filter(v=>!base.views.some(x=>x.id===v.id));
  const candidate=added[0];
  const after=added.length===1&&matches(candidate)&&eq(state.viewOrder,[...base.viewOrder,candidate.id])&&eq({...state,views:state.views.filter(v=>v.id!==candidate.id),viewOrder:base.viewOrder},base);
  return {before:eq(state,base),after,fingerprint,viewId:after?candidate.id:null,viewNumber:after?candidate.number:null};
 }
 return Object.freeze({operation:op,intentKey,display,validate,read});
}
// IDs are fixed scope and regex constrained; only scalar project/name are flags.
// createProjectV2View has no filter input. Do not call updateProjectV2View.
export function viewCreateMutation(target){target=exactTarget(target);return 'mutation ExactViewCreate($project:ID!,$title:String!){createProjectV2View(input:{projectId:$project,name:$title,layout:TABLE_LAYOUT,configuration:{visibleFieldIds:'+JSON.stringify(target.visibleFieldIds)+'}}){projectV2View{id name number layout filter}}}';}
export function createFixedViewCreateWriter({plan,target,backend,journal,delay=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 target=exactTarget(target);
 if(plan?.operation!==op||![plan.validate,plan.read,journal?.state,delay].every(f=>typeof f==='function')||typeof backend?.gqlWithApprovalDeadline!=='function'||plan.display?.projectId!==target.projectId||plan.display.newView!==target.newName||!eq(plan.display.visibleFieldIds,target.visibleFieldIds))fail('fixed plan, native backend and durable journal required');
 const document=viewCreateMutation(target),flags=['-f','project='+target.projectId,'-f','title='+target.newName];let attempted=false;
 return async(name,args,approvalDeadline)=>{
  if(attempted)fail('already attempted');
  assertApprovalDeadline(approvalDeadline);plan.validate(name,args);
  if(await journal.state(plan.intentKey)!=='claimed'||(await plan.read()).before!==true||await journal.state(plan.intentKey)!=='claimed'||attempted)fail('durable approval or baseline changed');
  assertApprovalDeadline(approvalDeadline);attempted=true;
  const native=await backend.gqlWithApprovalDeadline(document,flags,approvalDeadline);assertApprovalDeadline(approvalDeadline);const v=native?.data?.createProjectV2View?.projectV2View;
  if(!v||Object.keys(v).length!==5||Object.hasOwn(native,'errors')&&(!Array.isArray(native.errors)||native.errors.length)||!id(v.id,'PVTV')||v.name!==target.newName||!Number.isSafeInteger(v.number)||v.number<=1||v.layout!=='TABLE_LAYOUT'||!Object.hasOwn(v,'filter')||!(v.filter===null||v.filter===''))return{ok:false};
  for(const ms of [0,1000,2500,5000]){assertApprovalDeadline(approvalDeadline);if(ms)await delay(ms);assertApprovalDeadline(approvalDeadline);let proof;try{proof=await plan.read();}catch{continue;}assertApprovalDeadline(approvalDeadline);if(await journal.state(plan.intentKey)!=='claimed')fail('durable claim changed during readback');assertApprovalDeadline(approvalDeadline);if(proof.after===true&&proof.viewId===v.id&&proof.viewNumber===v.number)return{ok:true,viewId:v.id};}
  return{ok:false};
 };
}
