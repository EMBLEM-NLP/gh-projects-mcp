// Source-only narrow draft-title canary; no HTTP listener, registration, token,
// native live call, or owner approval is created by importing this module.
import {createHash} from 'node:crypto';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
const fail=m=>{throw Error('Audited draft title refused: '+m)};
const canon=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b)=>canon(a)===canon(b),hash=v=>createHash('sha256').update(canon(v)).digest('hex');
export const draftBodySha256=v=>createHash('sha256').update(v,'utf8').digest('hex');
const non=v=>typeof v==='string'&&v.length>0&&v.length<=1024;
const id=(v,p)=>non(v)&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(v);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const unique=(a,k)=>Array.isArray(a)&&a.every(x=>non(x?.[k]))&&new Set(a.map(x=>x[k])).size===a.length;
const sorted=a=>[...a].sort((a,b)=>a.id.localeCompare(b.id));
const operation='gh_project_draft_edit';
const branded=new WeakMap();
export const isAuditedDraftTitleBinding=(p,w,j)=>{const b=p&&branded.get(p);return !!b&&b.writeOnce===w&&b.journal===j;};
export const DRAFT_TITLE_MUTATION='mutation ExactDraftTitle($draft:ID!,$title:String!){updateProjectV2DraftIssue(input:{draftIssueId:$draft,title:$title}){draftIssue{id title body}}}';
function targetOf(t){
 if(!t||!non(t.owner)||!Number.isSafeInteger(t.number)||t.number<1||!id(t.projectId,'PVT')||!id(t.itemId,'PVTI')||!non(t.draftId)||!id(t.controlItemId,'PVTI')||t.itemId===t.controlItemId||!non(t.controlContentId)||t.controlContentId===t.draftId||!non(t.fromTitle)||!non(t.toTitle)||t.fromTitle===t.toTitle||!non(t.controlTitle)||!digest(t.bodySha256)||!digest(t.controlBodySha256)||!non(t.statusFieldId)||!non(t.titleFieldId)||t.statusFieldId===t.titleFieldId||!non(t.statusName)||!non(t.statusOptionId)||!non(t.controlStatusName)||!non(t.controlStatusOptionId)||!non(t.controlRepo)||!Number.isSafeInteger(t.controlNumber)||t.controlNumber<1)fail('fixed private draft, native issue control, titles and body hashes required');
 return structuredClone(t);
}
function decode(r){if(r?.isError||r?.content?.length!==1||r.content[0]?.type!=='text'||typeof r.content[0].text!=='string'||Buffer.byteLength(r.content[0].text)>524288)fail('independent read unavailable');try{return JSON.parse(r.content[0].text)}catch{fail('invalid read')}}
const strip=(x,k)=>Object.fromEntries(Object.entries(x).filter(([a])=>a!==k));
const complete=x=>Array.isArray(x?.nodes)&&x.pageInfo?.hasNextPage===false&&x.totalCount===x.nodes.length;
const derived=new Set(['ProjectV2ItemFieldRepositoryValue','ProjectV2ItemFieldUserValue','ProjectV2ItemFieldLabelValue','ProjectV2ItemFieldMilestoneValue']);
function fieldsOf(v,type){
 const seen=new Set(),out=[];
 for(const x of v){if(!non(x?.__typename))fail('unknown field value');let key;if(non(x.field?.id)&&non(x.field?.name))key='field:'+x.field.id;else if(type==='ISSUE'&&Object.keys(x).length===1&&derived.has(x.__typename))key='derived:'+x.__typename;else fail('unkeyed or unverified derived value');if(seen.has(key))fail('duplicate field value');seen.add(key);out.push({key,value:x});}
 return out.sort((a,b)=>a.key.localeCompare(b.key));
}
const field=(row,id)=>row.fields.find(x=>x.key==='field:'+id)?.value;
function redactExpectedTitle(s,t){
 return {...s,items:s.items.map(r=>r.id!==t.itemId?r:{...strip(r,'updatedAt'),content:strip(r.content,'title'),fields:r.fields.map(f=>f.key==='field:'+t.titleFieldId?{...f,value:strip(f.value,'text')}:f)})};
}
export async function prepareAuditedDraftTitle({target,callRead,verifyIsolation,backend,journal,now=Date.now}={}){
 const t=targetOf(target);
 if(![callRead,verifyIsolation,backend?.gqlWithApprovalDeadline,journal?.state,journal?.claim,journal?.finish,now].every(f=>typeof f==='function'))fail('trusted scoped read, audit, native writer and durable journal required');
 const coord={owner:t.owner,number:t.number},read=(n,a)=>Promise.resolve(callRead(n,a)).then(decode),expected=Object.freeze({itemId:t.itemId,title:t.toTitle});
 const validate=(n,a)=>{if(n!==operation||!eq(expected,a))fail('title-only exact tuple changed');return expected;};
 async function capture(){
  const s=await read('gh_project_snapshot',{...coord,limit:10}),p=s.project,i=s.items;
  if(p?.id!==t.projectId||p.owner!==t.owner||p.number!==t.number||p.visibility!=='PRIVATE'||p.closed!==false||!non(p.updatedAt)||i?.query!==null||i.hasNextPage!==false||i.nextCursor!==null||i.returnedCount!==2||i.githubConnectionTotalCount!==2||!unique(i.nodes,'id')||i.nodes.length!==2)fail('complete private two-item snapshot required');
  for(const c of [s.fields,s.views])if(c?.truncated!==false||!unique(c.nodes,'id')||c.totalCount!==c.nodes.length)fail('complete catalogue required');
  const catalog=await read('gh_project_field_list',coord),views=await read('gh_project_views_list',coord);
  if(!unique(catalog,'id')||!unique(views,'id')||!eq(catalog.map(x=>x.id).sort(),s.fields.nodes.map(x=>x.id).sort())||!eq(views.map(x=>x.id).sort(),s.views.nodes.map(x=>x.id).sort()))fail('catalogue mismatch');
  const status=catalog.find(x=>x.id===t.statusFieldId),title=catalog.find(x=>x.id===t.titleFieldId);
  if(status?.name!=='Status'||status.dataType!=='SINGLE_SELECT'||status.isIssueField!==false||!unique(status.options,'id')||!status.options.some(o=>o.id===t.statusOptionId&&o.name===t.statusName)||!status.options.some(o=>o.id===t.controlStatusOptionId&&o.name===t.controlStatusName)||title?.name!=='Title'||title.isIssueField!==false||!['TITLE','TEXT'].includes(title.dataType))fail('title/status field catalogue differs');
  const list=await read('gh_project_item_list',{...coord,pageSize:10,archive:'all'});
  if(list.projectId!==p.id||list.projectUpdatedAt!==p.updatedAt||list.archive!=='all'||list.complete!==true||list.hasNextPage!==false||list.nextCursor!==null||list.totalCount!==2||list.returnedCount!==2||!unique(list.items,'id')||!eq(list.items.map(x=>x.id),i.nodes.map(x=>x.id)))fail('complete unfiltered archive inventory required');
  const scope=await read('gh_project_item_scope',{...coord,projectId:p.id,itemId:t.itemId,fieldId:t.titleFieldId});if(scope?.owner!==t.owner||scope.number!==t.number||scope.projectId!==p.id||scope.itemId!==t.itemId||scope.fieldId!==t.titleFieldId||scope.isIssueField!==false)fail('draft title membership scope differs');
  const items=[];
  for(const row of list.items){
   const target=row.id===t.itemId,c=row.content,brief=i.nodes.find(x=>x.id===row.id);
   const allowed=target?row.type==='DRAFT_ISSUE'&&c?.__typename==='DraftIssue'&&c.id===t.draftId&&[t.fromTitle,t.toTitle].includes(c.title)&&draftBodySha256(c.body??'')===t.bodySha256:row.id===t.controlItemId&&row.type==='ISSUE'&&c?.__typename==='Issue'&&c.id===t.controlContentId&&c.title===t.controlTitle&&c.repository?.nameWithOwner===t.controlRepo&&c.number===t.controlNumber&&draftBodySha256(c.body??'')===t.controlBodySha256;
   if(!allowed||typeof c.body!=='string'||row.isArchived!==false||brief.archived!==false||brief.type!==row.type||brief.content?.id!==c.id||brief.content?.title!==c.title||!non(row.updatedAt)||!non(row.createdAt))fail('draft or control identity/body differs');
   const x=await read('gh_project_item_list',{...coord,itemId:row.id,fieldValuesPageSize:100}),page=x.fieldValuesPage,values=x.fieldValues;
   if(x.projectId!==p.id||x.projectUpdatedAt!==p.updatedAt||x.itemId!==row.id||x.itemUpdatedAt!==row.updatedAt||x.isArchived!==false||!Array.isArray(values)||values.length>100||page?.complete!==true||page.hasNextPage!==false||page.nextCursor!==null||page.continuation!==null||page.totalCount!==values.length||page.returnedCount!==values.length||page.seenCount!==values.length)fail('independent field values incomplete');
   const r={id:row.id,type:row.type,createdAt:row.createdAt,updatedAt:row.updatedAt,content:c,fields:fieldsOf(values,row.type),metadata:null};
   const sv=field(r,t.statusFieldId),tv=field(r,t.titleFieldId),optionId=target?t.statusOptionId:t.controlStatusOptionId,name=target?t.statusName:t.controlStatusName;
   if(sv?.__typename!=='ProjectV2ItemFieldSingleSelectValue'||sv.field.name!=='Status'||sv.optionId!==optionId||sv.name!==name||!eq(brief.status,{optionId,name})||tv?.__typename!=='ProjectV2ItemFieldTextValue'||tv.field.name!=='Title'||tv.text!==c.title)fail('title/status values differ');
   if(!target){
    const parts=t.controlRepo.split('/');if(parts.length!==2||!parts.every(non))fail('exact repository identity required');
    const m=await read('gh_issue_inspect',{owner:parts[0],repo:parts[1],number:t.controlNumber});
    if(m?.id!==c.id||m.number!==c.number||m.title!==c.title||m.url!==c.url||!non(m.state)||m.state.toUpperCase()!==c.state||!eq(m.unavailable,[])||!Array.isArray(m.labels)||!Array.isArray(m.assignees)||!Object.hasOwn(m,'milestone')||!Object.hasOwn(m,'parent')||!Object.hasOwn(m,'type')||!Object.hasOwn(m,'stateReason')||!complete(m.subIssues)||!complete(m.blockedBy)||!complete(m.blocking)||m.dependencyStatus?.blockedBy?.availability!=='complete'||m.dependencyStatus?.blocking?.availability!=='complete')fail('independent native control metadata incomplete');r.metadata=m;
   }
   items.push(r);
  }
  if(!eq(s,await read('gh_project_snapshot',{...coord,limit:10})))fail('Project changed during independent read');
  const scopeFingerprint=hash([t,strip(p,'updatedAt'),sorted(catalog),sorted(views)]);
  const a=await verifyIsolation({target:structuredClone(t),scopeFingerprint,operation});
  const current=now();
  if(a?.verified!==true||a.scopeFingerprint!==scopeFingerprint||a.operation!==operation||a.projectId!==t.projectId||a.itemId!==t.itemId||a.draftId!==t.draftId||a.fromTitle!==t.fromTitle||a.toTitle!==t.toTitle||a.bodySha256!==t.bodySha256||a.workflowTriggersVerified!==true||a.externalSideEffectsExcluded!==true||a.privateRepositoryVerified!==true||!digest(a.auditId)||!Number.isSafeInteger(a.expiresAt)||a.expiresAt<=current||a.expiresAt-current>1200000)fail('fresh independent draft-title event and isolation audit required');
  return {project:strip(p,'updatedAt'),catalog:sorted(catalog),views:sorted(views),itemOrder:list.items.map(x=>x.id),items,auditId:a.auditId,auditExpiresAt:a.expiresAt};
 }
 const base=await capture(),draft=base.items.find(x=>x.id===t.itemId);
 if(draft.content.title!==t.fromTitle)fail('exact old title changed');
 const intentKey=hash(['exclusive-draft-title-v1',t.projectId,t.itemId,t.draftId,t.fromTitle,t.toTitle,t.bodySha256]),fingerprint=hash([t,base]);
 if(await journal.state(intentKey)!==null)fail('intent already claimed');
 const plan=Object.freeze({operation,intentKey,display:Object.freeze({operation,owner:t.owner,projectNumber:t.number,projectId:t.projectId,itemId:t.itemId,draftId:t.draftId,draftTitle:t.fromTitle,requestedTitle:t.toTitle,body:'unchanged',bodySha256:t.bodySha256,status:t.statusName,controlItemId:t.controlItemId,controlContentId:t.controlContentId}),validate,
  async read(){const s=await capture(),row=s.items.find(x=>x.id===t.itemId);return{before:eq(s,base),after:row.content.title===t.toTitle&&eq(redactExpectedTitle(s,t),redactExpectedTitle(base,t)),fingerprint,auditExpiresAt:s.auditExpiresAt};},
  assertPreparationWindow(){if(base.auditExpiresAt-now()<300000)fail('fresh audit requires five minutes before review');return true;}
 });
 let nativeStarted=false;
 const writeOnce=async(n,a,deadline)=>{
  validate(n,a);assertApprovalDeadline(deadline);if(await journal.state(intentKey)!=='claimed')fail('exact durable draft title claim required');
  const fresh=await plan.read();if(!fresh.before||now()>=fresh.auditExpiresAt)fail('draft title precondition or isolation audit changed after claim');
  if(await journal.state(intentKey)!=='claimed')fail('exact durable draft title claim changed');
  assertApprovalDeadline(deadline);if(now()>=fresh.auditExpiresAt)fail('draft title isolation audit expired before dispatch');if(nativeStarted)fail('native title invocation already consumed');nativeStarted=true;
  const r=await backend.gqlWithApprovalDeadline(DRAFT_TITLE_MUTATION,['-f','draft='+t.draftId,'-f','title='+t.toTitle],deadline),d=r?.data?.updateProjectV2DraftIssue?.draftIssue;
  if((Object.hasOwn(r??{},'errors')&&(!Array.isArray(r.errors)||r.errors.length))||d?.id!==t.draftId||d.title!==t.toTitle||typeof d.body!=='string'||draftBodySha256(d.body)!==t.bodySha256)fail('native draft title acknowledgment differs');
  return{ok:true,id:t.draftId};
 };
 branded.set(plan,Object.freeze({writeOnce,journal}));return Object.freeze({draftTitlePlan:plan,writeOnce});
}
// In-process owner-local entry only. Caller context/HTTP hosting still require
// separately reviewed owner-only composition; do not register globally.
export function createExclusiveDraftTitleOwnerEntry({draftTitlePlan,writeOnce,journal,...config}={}){
 if(!isAuditedDraftTitleBinding(draftTitlePlan,writeOnce,journal)||draftTitlePlan.operation!==operation)fail('exclusive branded title plan required');
 const underlying=createPlannedApprovalBridge({...config,plan:draftTitlePlan,writeOnce,journal});
 const bridge=Object.freeze({...underlying,async request(...a){draftTitlePlan.assertPreparationWindow();const r=await underlying.request(...a);draftTitlePlan.assertPreparationWindow();return r;}});
 return Object.freeze({operation,validate:draftTitlePlan.validate,bridge});
}
