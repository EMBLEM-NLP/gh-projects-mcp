// Candidate: one exact, title-only saved view edit. No registration or live mutation.
import {createHash} from 'node:crypto';
import {createMembershipConversionReader} from './membership-conversion-reader.mjs';
import {makeProjectViewApi} from '../../lib/view-api.mjs';
const fail=m=>{throw Error('View rename denied: '+m)};
const s=x=>typeof x==='string'&&x.length>0&&x.length<=1024;
const node=(x,p)=>s(x)&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(x);
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const eq=(a,b)=>canonical(a)===canonical(b);
const hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const unique=xs=>Array.isArray(xs)&&xs.every(x=>s(x?.id))&&new Set(xs.map(x=>x.id)).size===xs.length;
const byId=xs=>[...xs].sort((a,b)=>a.id.localeCompare(b.id));
function completeViews(views,fields){
 if(!unique(views)||!unique(fields)||new Set(views.map(x=>x.name?.toLowerCase())).size!==views.length||new Set(views.map(x=>x.number)).size!==views.length)fail('ambiguous view or field catalogue');
 const allowed=new Set(fields.map(x=>x.id));
 const ids=xs=>unique(xs)&&xs.every(x=>allowed.has(x.id));
 for(const v of views){
  if(!node(v.id,'PVTV')||!s(v.name)||!Number.isSafeInteger(v.number)||v.number<1||!['TABLE_LAYOUT','BOARD_LAYOUT','ROADMAP_LAYOUT'].includes(v.layout)||typeof v.filter!=='string'||!s(v.createdAt)||!s(v.updatedAt)||v.visibleFieldsComplete!==true||v.sortComplete!==true||v.groupByFieldsComplete!==true||v.verticalGroupByFieldsComplete!==true||!ids(v.visibleFields)||!ids(v.groupByFields)||!ids(v.verticalGroupByFields)||!Array.isArray(v.sortByFields)||new Set(v.sortByFields.map(x=>x.fieldId)).size!==v.sortByFields.length||v.sortByFields.some(x=>!allowed.has(x.fieldId)||!['asc','desc'].includes(x.direction)))fail('incomplete or unsupported view state');
 }
 return byId(views);
}
// Existing reader takes a complete private bounded project/repository inventory,
// native authoritative fields/drafts, and separate host isolation audit.
export function createFixedViewRenameReader({target,callRead,query,verifyIsolation,backend,ownerRoot}={}){
 if(typeof backend?.gql!=='function'||typeof ownerRoot!=='function')fail('trusted native reader required');
 const frozen=structuredClone(target);
 const readState=createMembershipConversionReader({target:frozen,callRead,query,verifyIsolation});
 const native=makeProjectViewApi({gql:backend.gql.bind(backend),ownerRoot});
 async function statusUpdates(){
  const nodes=[],seen=new Set(),cursors=new Set();let cursor=null,total=null;
  for(let pages=0;pages<20;pages++){
   const raw=await callRead('gh_status_update_list',{projectId:frozen.projectId,pageSize:100,...(cursor?{cursor}:{})});
   if(raw?.isError||raw?.content?.length!==1||raw.content[0]?.type!=='text'||typeof raw.content[0].text!=='string'||Buffer.byteLength(raw.content[0].text)>524288)fail('status update envelope incomplete');
   let p;try{p=JSON.parse(raw.content[0].text);}catch{fail('invalid status update envelope');}
   if(!Number.isSafeInteger(p?.totalCount)||p.totalCount<0||p.totalCount>2000||!unique(p.nodes)||p.nodes.length>100||typeof p.hasNextPage!=='boolean'||(total!==null&&total!==p.totalCount))fail('status update pagination incomplete');
   total=p.totalCount;
   for(const n of p.nodes){if(seen.has(n.id))fail('duplicate status update');seen.add(n.id);nodes.push(n);}
   if(!p.hasNextPage){if(p.nextCursor!==null||nodes.length!==total)fail('status update count mismatch');return byId(nodes);}
   if(!s(p.nextCursor)||cursors.has(p.nextCursor)||!p.nodes.length||nodes.length>=total)fail('invalid status update cursor');
   cursor=p.nextCursor;cursors.add(cursor);
  }
  fail('status update pagination bound exceeded');
 }
 return async()=>{
  const first=native.readProject(frozen.owner,frozen.number), beforeStatus=await statusUpdates(),state=await readState(),afterStatus=await statusUpdates();
  const catalog=native.readProject(frozen.owner,frozen.number);
  if(!eq(first,catalog)||!eq(beforeStatus,afterStatus))fail('view or status updates changed during read');
  const views=completeViews(state.views,state.fields), authoritative=completeViews(catalog.views,state.fields);
  if(catalog.id!==frozen.projectId||!eq(views,authoritative))fail('native view pagination/readback differs from project inventory');
  return {...state,views,statusUpdates:afterStatus};
 };
}
export async function createFixedViewRenamePlan({target,readState}={}){
 target=structuredClone(target??{});
 const {owner,number,projectId,viewId,controlViewId,viewNumber,oldName,newName}=target;
 if(!s(owner)||!Number.isSafeInteger(number)||number<1||!node(projectId,'PVT')||!node(viewId,'PVTV')||!node(controlViewId,'PVTV')||viewId===controlViewId||!Number.isSafeInteger(viewNumber)||viewNumber<1||!s(oldName)||!s(newName)||oldName.trim()!==oldName||newName.trim()!==newName||oldName.toLowerCase()===newName.toLowerCase()||typeof readState!=='function')fail('fixed exact private view and control required');
 const operation='gh_project_view_edit';
 const exact=Object.freeze({owner,number,viewName:oldName,name:newName});
 const intentKey=hash([operation,projectId,viewId,oldName,newName]);
 const validate=(n,a)=>{if(n!==operation||!eq(a,exact))fail('different exact action');return exact;};
 async function collect(){
  const x=await readState();
  if(x?.complete!==true||x.workflowScopeVerified!==true||x.project?.id!==projectId||x.project.owner!==owner||x.project.number!==number||x.project.visibility!=='PRIVATE'||x.project.closed!==false||!unique(x.items)||!unique(x.workflows)||!unique(x.repositoryRecords)||!unique(x.statusUpdates))fail('complete isolated private project inventory required');
  return {...structuredClone(x),views:completeViews(x.views,x.fields)};
 }
 const base=await collect(), current=base.views.find(v=>v.id===viewId);
 if(current?.number!==viewNumber||current.name!==oldName||!base.views.some(v=>v.id===controlViewId)||base.views.some(v=>v.name.toLowerCase()===newName.toLowerCase()))fail('target/control mismatch or name already in use');
 const fingerprint=hash([intentKey,base]);
 const display=Object.freeze({operation,owner,number,projectId,viewId,viewNumber,oldName,newName,layout:current.layout,filter:current.filter,visibleFieldIds:current.visibleFields.map(x=>x.id),controlViewId});
 async function read(){
  const state=await collect(), changed=state.views.find(v=>v.id===viewId);
  // Only target name and target automatic update timestamp may differ; no
  // timestamp or state is ignored on peer views, project items, or fields.
  const after=!!changed&&changed.name===newName&&changed.number===viewNumber&&eq({...state,views:state.views.map(v=>v.id===viewId?{...v,name:oldName,updatedAt:current.updatedAt}:v)},base);
  return {before:eq(state,base),after,fingerprint,viewId:after?viewId:null};
 }
 return Object.freeze({operation,intentKey,validate,read,display});
}
// Fixed ID mutation bypasses name lookup and any browser or multi-step create.
// Existing createPlannedApprovalBridge consumes approval and claims journal first.
export const VIEW_RENAME_MUTATION='mutation ExactViewRename($view:ID!,$title:String!){updateProjectV2View(input:{viewId:$view,name:$title}){projectV2View{id name}}}';
export function createFixedViewRenameWriter({plan,target,backend,delay=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 target=structuredClone(target??{});
 if(plan?.operation!=='gh_project_view_edit'||typeof plan.validate!=='function'||typeof plan.read!=='function'||typeof backend?.gql!=='function'||!node(target.viewId,'PVTV')||plan.display?.projectId!==target.projectId||plan.display.viewId!==target.viewId||plan.display.oldName!==target.oldName||plan.display.newName!==target.newName||typeof delay!=='function')fail('fixed trusted plan and backend required');
 let attempted=false;
 return async(name,args,approvalDeadline)=>{
  if(attempted)fail('operation already attempted');
  plan.validate(name,args);
  if((await plan.read()).before!==true||attempted)fail('approved baseline changed or attempted');
  attempted=true;
  const flags=['-f','view='+target.viewId,'-f','title='+target.newName];
  // Actual owner hosts only accept the audited capability with an opaque
  // host-minted consumed-challenge deadline. Plain injected gql remains an
  // isolated synthetic test seam, not a production owner-host option.
  const native=typeof backend.writeWithApproval==='function'
   ?await backend.writeWithApproval(VIEW_RENAME_MUTATION,flags,approvalDeadline)
   :await backend.gql(VIEW_RENAME_MUTATION,...flags);
  const ack=native?.data?.updateProjectV2View?.projectV2View;
  if((native?.errors!==undefined&&(!Array.isArray(native.errors)||native.errors.length))||ack?.id!==target.viewId||ack.name!==target.newName)return {ok:false};
  // Bounded read-only reconciliation. No mutation retry, even on error.
  for(const ms of [0,1000,2500,5000]){
   if(ms)await delay(ms);
   try{const read=await plan.read();if(read.after===true&&read.viewId===ack.id)return {ok:true,viewId:ack.id};}catch{}
  }
  return {ok:false};
 };
}

