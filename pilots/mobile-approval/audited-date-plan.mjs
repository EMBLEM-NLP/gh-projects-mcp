// Standalone exact DATE owner-host candidate. No connector registration or listener.
// Only one previously blank Implemented/Completed date on one fixed Done item.
import {createHash} from 'node:crypto';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {isQualificationDateGuard} from './qualified-date-value.mjs';
const reject=m=>{throw Error('Exact DATE canary denied: '+m)};
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b)=>canonical(a)===canonical(b),hash=v=>createHash('sha256').update(canonical(v)).digest('hex');
const id=(x,p)=>typeof x==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(x);
const non=x=>typeof x==='string'&&x.length>0&&x.length<=2048;
const positive=x=>Number.isSafeInteger(x)&&x>0;
const unique=(a,k)=>Array.isArray(a)&&a.every(v=>non(v?.[k]))&&new Set(a.map(x=>x[k])).size===a.length;
const sorted=a=>[...a].sort((a,b)=>a.id.localeCompare(b.id));
const copy=structuredClone;
const audited=new WeakMap();
export const isAuditedDatePlan=p=>!!p&&audited.has(p);
export const isAuditedDateBinding=(p,w,j)=>isAuditedDatePlan(p)&&audited.get(p).writeOnce===w&&audited.get(p).journal===j;
export const DATE_MUTATION='mutation ExactDateSet($project:ID!,$item:ID!,$field:ID!,$date:Date!){updateProjectV2ItemFieldValue(input:{projectId:$project,itemId:$item,fieldId:$field,value:{date:$date}}){projectV2Item{id}}}';
export function validGregorianDate(s){
 if(typeof s!=='string'||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s))return false;
 const [y,m,d]=s.split('-').map(Number);if(y<1||m<1||m>12||d<1)return false;
 const leap=y%4===0&&(y%100!==0||y%400===0),days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
 return d<=days[m-1];
}
function exactTarget(t){
 if(!t||!non(t.owner)||!positive(t.number)||!id(t.projectId,'PVT')||!id(t.itemId,'PVTI')||!id(t.controlItemId,'PVTI')||t.itemId===t.controlItemId||
   !non(t.contentId)||!non(t.controlContentId)||t.contentId===t.controlContentId||!non(t.title)||!non(t.controlTitle)||
   !non(t.dateFieldId)||!non(t.controlDateFieldId)||!non(t.statusFieldId)||new Set([t.dateFieldId,t.controlDateFieldId,t.statusFieldId]).size!==3||
   !non(t.doneOptionId)||!['Implemented','Completed'].includes(t.dateFieldName)||t.controlDateFieldName!==(t.dateFieldName==='Implemented'?'Completed':'Implemented')||
   !validGregorianDate(t.date)||!['ISSUE','DRAFT_ISSUE'].includes(t.itemType)||!['ISSUE','DRAFT_ISSUE'].includes(t.controlType))reject('fixed owner, project, Done item, two date fields and separate control required');
 return copy(t);
}
function decode(r){if(r?.isError||r?.content?.length!==1||r.content[0]?.type!=='text'||typeof r.content[0]?.text!=='string'||Buffer.byteLength(r.content[0].text)>524288)reject('independent read missing/incomplete');try{return JSON.parse(r.content[0].text);}catch{reject('malformed read');}}
const erase=(o,...keys)=>Object.fromEntries(Object.entries(o).filter(([k])=>!keys.includes(k)));
const dateType='ProjectV2ItemFieldDateValue';
const statusType='ProjectV2ItemFieldSingleSelectValue';
const derived=new Set(['ProjectV2ItemFieldUserValue','ProjectV2ItemFieldLabelValue','ProjectV2ItemFieldMilestoneValue','ProjectV2ItemFieldRepositoryValue']);
function valuesKey(v){
 if(!v||!non(v.__typename))reject('incomplete field value');
 if(v.field&&non(v.field.id)&&non(v.field.name))return 'field:'+v.field.id;
 // Native read projection has typename-only repository-derived entries.
 // They are checked independently from issue metadata where available.
 if(derived.has(v.__typename)&&Object.keys(v).length===1)return 'derived:'+v.__typename;
 reject('unknown or unkeyed field value');
}
const indexBy=values=>{const m=new Map();for(const v of values){const k=valuesKey(v);if(m.has(k))reject('duplicate field value');m.set(k,v);}return m;};
function standardize(values){return [...indexBy(values)].sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=>({key,value}));}
function fld(values,id){return values.find(r=>r.key==='field:'+id)?.value??null;}
function checkDateValue(v,n){if(v!==null&&(v.__typename!==dateType||v.field?.name!==n||!Object.hasOwn(v,'date')||v.date!==null&&!validGregorianDate(v.date)))reject('unexpected DATE field value');}
const blank=v=>v===null||v.date===null;
function checkSnapshot(s,t){
 const p=s?.project,i=s?.items;
 if(p?.id!==t.projectId||p.owner!==t.owner||p.number!==t.number||p.visibility!=='PRIVATE'||p.closed!==false||i?.hasNextPage!==false||i.nextCursor!==null||!unique(i.nodes,'id')||i.returnedCount!==i.nodes.length||i.githubConnectionTotalCount!==i.nodes.length||i.nodes.length>=50)reject('complete private Project snapshot required');
 for(const c of [s.fields,s.views])if(c?.truncated!==false||!unique(c.nodes,'id')||c.totalCount!==c.nodes.length)reject('complete field and view snapshot required');
 const row=i.nodes.find(x=>x.id===t.itemId),control=i.nodes.find(x=>x.id===t.controlItemId);
 if(!row||!control||row.type!==t.itemType||control.type!==t.controlType||row.archived!==false||control.archived!==false||row.content?.id!==t.contentId||row.content?.title!==t.title||control.content?.id!==t.controlContentId||control.content?.title!==t.controlTitle||row.status?.optionId!==t.doneOptionId||row.status?.name!=='Done')reject('Done target or immutable control identity changed');
 return s;
}
function scopes(v,t,itemId,fieldId){
 if(v?.owner!==t.owner||v.number!==t.number||v.projectId!==t.projectId||v.itemId!==itemId||v.fieldId!==fieldId||v.isIssueField!==false)reject('scope mismatch or issue-backed field');
}
function verifyCatalog(c,s,t){
 if(!unique(c,'id')||!eq(c.map(x=>x.id).sort(),s.fields.nodes.map(x=>x.id).sort()))reject('field catalogue incomplete');
 const target=c.find(x=>x.id===t.dateFieldId),control=c.find(x=>x.id===t.controlDateFieldId),status=c.find(x=>x.id===t.statusFieldId);
 if(target?.name!==t.dateFieldName||target.dataType!=='DATE'||target.isIssueField!==false||control?.name!==t.controlDateFieldName||control.dataType!=='DATE'||control.isIssueField!==false||status?.name!=='Status'||status.dataType!=='SINGLE_SELECT'||status.isIssueField!==false||!unique(status.options,'id')||status.options.filter(x=>x.id===t.doneOptionId&&x.name==='Done').length!==1)reject('native DATE and Done catalogue mismatch');
 return sorted(c);
}
export function createDateReadback({target,callRead,verifyIsolation,now=Date.now,fieldPageSize=50}={}){
 const t=exactTarget(target);
 if(typeof callRead!=='function'||typeof verifyIsolation!=='function'||!Number.isSafeInteger(fieldPageSize)||fieldPageSize<1||fieldPageSize>100)reject('trusted reader and independent isolation audit required');
 const coord={owner:t.owner,number:t.number},read=(n,a)=>Promise.resolve(callRead(n,a)).then(decode);
 async function values(itemId,expectedUpdatedAt,projectUpdatedAt){
  let continuation,total,itemTimestamp,projectTimestamp,seen=0,pages=0;const all=[],cursors=new Set();
  do{
   if(++pages>20)reject('field continuation exceeds bound');
   const x=await read('gh_project_item_list',{...coord,itemId,fieldValuesPageSize:fieldPageSize,...(continuation?{fieldValuesContinuation:continuation}:{})}),p=x.fieldValuesPage,rows=x.fieldValues;
   if(x.projectId!==t.projectId||x.itemId!==itemId||x.isArchived!==false||!non(x.itemUpdatedAt)||!non(x.projectUpdatedAt)||!Array.isArray(rows)||rows.length>fieldPageSize||!Number.isSafeInteger(p?.totalCount)||p.totalCount<0||p.totalCount>1000||p.returnedCount!==rows.length||p.seenCount!==seen+rows.length||typeof p.hasNextPage!=='boolean')reject('field value page identity/count mismatch');
   if(pages===1){total=p.totalCount;itemTimestamp=x.itemUpdatedAt;projectTimestamp=x.projectUpdatedAt;}
   if(p.totalCount!==total||x.itemUpdatedAt!==itemTimestamp||x.projectUpdatedAt!==projectTimestamp||itemTimestamp!==expectedUpdatedAt||projectTimestamp!==projectUpdatedAt||p.seenCount>total)reject('field continuation timestamp/count drift');
   seen=p.seenCount;all.push(...rows);
   if(p.hasNextPage){if(!rows.length||!non(p.nextCursor)||!non(p.continuation)||cursors.has(p.nextCursor)||cursors.has(p.continuation)||seen>=total||p.complete!==false)reject('invalid continuation');cursors.add(p.nextCursor);cursors.add(p.continuation);continuation=p.continuation;}
   else{if(p.nextCursor!==null||p.continuation!==null||seen!==total||p.complete!==(pages===1))reject('incomplete final field continuation');continuation=null;}
  }while(continuation);
  return standardize(all);
 }
 return async function readState(){
  const s=checkSnapshot(await read('gh_project_snapshot',{...coord,limit:50}),t);
  const c=verifyCatalog(await read('gh_project_field_list',coord),s,t);
  const views=await read('gh_project_views_list',coord);if(!unique(views,'id')||!eq(views.map(x=>x.id).sort(),s.views.nodes.map(x=>x.id).sort()))reject('view catalogue incomplete');
  const list=await read('gh_project_item_list',{...coord,pageSize:50,archive:'all'});
  if(list.projectId!==t.projectId||!non(list.projectUpdatedAt)||list.archive!=='all'||list.complete!==true||list.hasNextPage!==false||list.nextCursor!==null||!unique(list.items,'id')||list.totalCount!==list.items.length||list.returnedCount!==list.items.length||!eq(list.items.map(x=>x.id),s.items.nodes.map(x=>x.id)))reject('complete item inventory or snapshot mismatch');
  for(const [itemId,fieldId] of [[t.itemId,t.dateFieldId],[t.itemId,t.controlDateFieldId],[t.itemId,t.statusFieldId],[t.controlItemId,t.dateFieldId]])scopes(await read('gh_project_item_scope',{...coord,projectId:t.projectId,itemId,fieldId}),t,itemId,fieldId);
  async function nativeMetadata(item){
   if(item.type==='DRAFT_ISSUE')return null;
   if(item.type!=='ISSUE'||!non(item.content?.repository?.nameWithOwner)||!positive(item.content?.number))reject('native control metadata unsupported');
   const parts=item.content.repository.nameWithOwner.split('/');if(parts.length!==2||!parts.every(non))reject('native repository scope missing');
   const r=await read('gh_issue_inspect',{owner:parts[0],repo:parts[1],number:item.content.number});
   const complete=conn=>Array.isArray(conn?.nodes)&&conn.pageInfo?.hasNextPage===false&&conn.totalCount===conn.nodes.length;
   if(r?.id!==item.content.id||r.number!==item.content.number||r.title!==item.content.title||r.url!==item.content.url||r.state?.toUpperCase()!==item.content.state||!eq(r.unavailable,[])||!Array.isArray(r.labels)||!Array.isArray(r.assignees)||!Object.hasOwn(r,'milestone')||!Object.hasOwn(r,'type')||!Object.hasOwn(r,'parent')||!Object.hasOwn(r,'stateReason')||!complete(r.subIssues)||!complete(r.blockedBy)||!complete(r.blocking)||r.dependencyStatus?.blockedBy?.availability!=='complete'||r.dependencyStatus?.blocking?.availability!=='complete')reject('independent native issue control metadata incomplete');
   return r;
  }
  const items=[];
  // Read every item's values independently, not only those in the page-one snapshot.
  for(const item of list.items){
   const native=s.items.nodes.find(x=>x.id===item.id);if(item.isArchived!==false||!non(item.updatedAt)||item.type!==native.type||item.content?.id!==native.content?.id||item.content?.title!==native.content?.title||typeof item.content?.body!=='string')reject('item content or archive identity unavailable');
   const fields=await values(item.id,item.updatedAt,list.projectUpdatedAt);
   const metadata=await nativeMetadata(item);if(item.type==='DRAFT_ISSUE'&&fields.some(f=>f.key.startsWith('derived:')))reject('draft derived field metadata not independently readable');
   items.push({id:item.id,type:item.type,updatedAt:item.updatedAt,content:item.content,fields,metadata});
  }
  const row=items.find(x=>x.id===t.itemId),control=items.find(x=>x.id===t.controlItemId),status=fld(row.fields,t.statusFieldId);
  if(status?.__typename!==statusType||status.field.name!=='Status'||status.optionId!==t.doneOptionId||status.name!=='Done')reject('target no longer Done');
  for(const item of [row,control]){checkDateValue(fld(item.fields,t.dateFieldId),t.dateFieldName);checkDateValue(fld(item.fields,t.controlDateFieldId),t.controlDateFieldName);}
  const final=checkSnapshot(await read('gh_project_snapshot',{...coord,limit:50}),t);
  if(!eq(s,final)||s.project?.updatedAt&&s.project.updatedAt!==list.projectUpdatedAt)reject('Project state changed while reading continuations');
  const scopeFingerprint=hash([t,erase(s.project,'updatedAt'),c,sorted(views)]);
  const proof=await verifyIsolation({target:copy(t),scopeFingerprint,project:copy(s.project)});
  if(proof?.verified!==true||proof.scopeFingerprint!==scopeFingerprint||proof.owner!==t.owner||proof.number!==t.number||proof.projectId!==t.projectId||proof.itemId!==t.itemId||proof.fieldId!==t.dateFieldId||proof.operation!=='gh_project_item_edit'||proof.value!==t.date||proof.workflowTriggersVerified!==true||proof.externalSideEffectsExcluded!==true||typeof proof.auditId!=='string'||!(/^[a-f0-9]{64}$/.test(proof.auditId))||!Number.isSafeInteger(proof.expiresAt)||proof.expiresAt<=now())reject('fresh independent DATE-event and owner audit unavailable');
  return {project:erase(s.project,'updatedAt'),catalog:c,views:sorted(views),itemOrder:list.items.map(x=>x.id),items,auditId:proof.auditId,auditExpiresAt:proof.expiresAt};
 };
}
function withoutDateAndTargetTimestamp(state,t){
 return {...state,items:state.items.map(i=>i.id===t.itemId?{...erase(i,'updatedAt'),fields:i.fields.filter(f=>f.key!=='field:'+t.dateFieldId)}:i)};
}
export async function createAuditedDatePlan({target,callRead,verifyIsolation,backend,journal,now=Date.now,fieldPageSize,qualificationGuard}={}){
 const t=exactTarget(target);
 if(qualificationGuard!==undefined&&(!isQualificationDateGuard(qualificationGuard,t)||typeof backend?.gqlWithApprovalDeadline!=='function'))reject('opaque qualification guard and native dispatch deadline required');
 if(typeof backend?.gql!=='function'||![journal?.state,journal?.claim,journal?.finish].every(f=>typeof f==='function'))reject('trusted native writer and durable journal required');
 const readState=createDateReadback({target:t,callRead,verifyIsolation,now,fieldPageSize});
 const base=await readState(),item=base.items.find(x=>x.id===t.itemId),old=fld(item.fields,t.dateFieldId);
 if(!blank(old))reject('DATE must be expected blank; no overwrite or clear permitted');
 const operation='gh_project_item_edit',args=Object.freeze({owner:t.owner,number:t.number,projectId:t.projectId,itemId:t.itemId,fieldId:t.dateFieldId,valueType:'date',value:t.date});
 const guardBefore=qualificationGuard?await qualificationGuard.read():null;if(qualificationGuard&&guardBefore.before!==true)reject('full qualification precondition changed');
 const intentKey=hash(['exclusive-date-from-blank-v1',t.projectId,t.itemId,t.dateFieldId]),fingerprint=hash([t,base,...(qualificationGuard?[qualificationGuard.fingerprint]:[])]);
 if(await journal.state(intentKey)!==null)reject('DATE intent already claimed');
 const plan=Object.freeze({operation,intentKey,...(qualificationGuard?{assertPreparationWindow:qualificationGuard.assertPreparationWindow}:{}),display:Object.freeze({operation,owner:t.owner,number:t.number,projectId:t.projectId,itemId:t.itemId,contentId:t.contentId,title:t.title,dateFieldId:t.dateFieldId,dateFieldName:t.dateFieldName,oldDate:null,newDate:t.date,statusFieldId:t.statusFieldId,status:'Done',controlItemId:t.controlItemId,controlDateFieldId:t.controlDateFieldId,...(qualificationGuard?{dateEvidence:qualificationGuard.evidence}:{})}),validate(n,a){if(n!==operation||!eq(args,a))reject('exact date action changed');return args;},
 async read(){const s=await readState(),row=s.items.find(x=>x.id===t.itemId),v=fld(row.fields,t.dateFieldId);const after=v?.__typename===dateType&&v.field.id===t.dateFieldId&&v.field.name===t.dateFieldName&&v.date===t.date&&eq(withoutDateAndTargetTimestamp(s,t),withoutDateAndTargetTimestamp(base,t));const guard=qualificationGuard?await qualificationGuard.read():null;return {before:eq(base,s)&&(!guard||guard.before===true),after:after&&(!guard||guard.after===true),fingerprint,auditExpiresAt:guard?Math.min(s.auditExpiresAt,guard.auditExpiresAt):s.auditExpiresAt};}});
 let nativeStarted=false;
 const writeOnce=async(n,a,deadline)=>{
  plan.validate(n,a);if(await journal.state(intentKey)!=='claimed')reject('exact durable DATE intent claim required');
  const fresh=await plan.read();if(!fresh.before)reject('DATE precondition changed after claim');
  if(qualificationGuard&&await journal.state(intentKey)!=='claimed')reject('exact durable DATE intent claim unavailable');if(now()>=fresh.auditExpiresAt)reject('DATE isolation audit expired before native call');assertApprovalDeadline(deadline);if(nativeStarted)reject('native DATE invocation already consumed');nativeStarted=true;
  const flags=['-f','project='+t.projectId,'-f','item='+t.itemId,'-f','field='+t.dateFieldId,'-f','date='+t.date];
  const r=qualificationGuard?await backend.gqlWithApprovalDeadline(DATE_MUTATION,flags,deadline):await backend.gql(DATE_MUTATION,...flags);
  if(r?.errors?.length||r?.data?.updateProjectV2ItemFieldValue?.projectV2Item?.id!==t.itemId)reject('native DATE acknowledgement identity mismatch');
  return {ok:true,itemId:t.itemId};
 };
 audited.set(plan,Object.freeze({writeOnce,journal}));
 return Object.freeze({datePlan:plan,writeOnce,preflight:{verifiedReadOnly:true,projectId:t.projectId,itemId:t.itemId,fieldId:t.dateFieldId,expectedBlank:true,status:'Done'}});
}
