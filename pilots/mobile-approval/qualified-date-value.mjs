// Offline host-only guard for the FIRST isolated Completed DATE value on a
// separately completed disposable issue. No production registration or launcher.
import {createHash} from 'node:crypto';
const reject=m=>{throw Error('Qualification DATE value denied: '+m)};
const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b)=>canonical(a)===canonical(b),hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const str=x=>typeof x==='string'&&x.length>0&&x.length<=256;
const node=(x,p)=>str(x)&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(x);
const unique=xs=>Array.isArray(xs)&&xs.every(x=>str(x?.id))&&new Set(xs.map(x=>x.id)).size===xs.length;
const ids=xs=>xs.map(x=>x.id).sort();
const dateType='ProjectV2ItemFieldDateValue';
const issued=new WeakMap();
export const CLOSED_FIXTURE_QUERY='query QualificationCompletedEvidence($issue:ID!){node(id:$issue){... on Issue{id number title closed closedAt state stateReason repository{id nameWithOwner visibility} projectItems(first:50){totalCount pageInfo{hasNextPage} nodes{id isArchived project{id}}}}}}';
export const isQualificationDateGuard=(g,t)=>!!g&&issued.has(g)&&eq(issued.get(g).target,t);
export async function prepareQualificationDateGuard({target,fixedScope,readCompleteState,readEvidence,verifyAudit,now=Date.now}={}){
 target=structuredClone(target??{});fixedScope=structuredClone(fixedScope??{});
 const t=target,f=fixedScope;
 if(t.owner!==f.owner||t.number!==f.number||t.projectId!==f.projectId||!node(f.repositoryId,'R')||!str(f.repo)||!str(f.owner)||!Number.isSafeInteger(f.number)||f.number<1||!node(t.projectId,'PVT')||!node(t.itemId,'PVTI')||!node(t.contentId,'I')||t.itemType!=='ISSUE'||t.dateFieldName!=='Completed'||t.controlDateFieldName!=='Implemented'||!node(t.dateFieldId,'PVTF')||!node(t.controlDateFieldId,'PVTF')||!node(t.statusFieldId,'PVTSSF')||!Number.isSafeInteger(f.disposableIssueNumber)||f.disposableIssueNumber<1||!Array.isArray(f.controlItemIds)||f.controlItemIds.length<2||new Set(f.controlItemIds).size!==f.controlItemIds.length||f.controlItemIds.includes(t.itemId)||!f.controlItemIds.includes(t.controlItemId)||!f.controlItemIds.every(x=>node(x,'PVTI'))||!Array.isArray(f.controlRecordIds)||f.controlRecordIds.length<f.controlItemIds.length||new Set(f.controlRecordIds).size!==f.controlRecordIds.length||f.controlRecordIds.includes(t.contentId)||!f.controlRecordIds.every(x=>node(x,'I'))||![readCompleteState,readEvidence,verifyAudit,now].every(x=>typeof x==='function'))reject('exact disposable completed issue plus independent retained controls required');
 async function evidence(){
  const r=await readEvidence(CLOSED_FIXTURE_QUERY,{issue:t.contentId}),n=r?.data?.node,p=n?.projectItems,stamp=Date.parse(n?.closedAt);
  if(!n||r?.errors?.length||n.id!==t.contentId||n.number!==f.disposableIssueNumber||n.title!==t.title||n.closed!==true||n.state!=='CLOSED'||n.stateReason!=='COMPLETED'||n.repository?.id!==f.repositoryId||n.repository.nameWithOwner!==f.owner+'/'+f.repo||n.repository.visibility!=='PRIVATE'||typeof n.closedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(n.closedAt)||!Number.isFinite(stamp)||!Number.isSafeInteger(now())||stamp>now()||new Date(stamp).toISOString().slice(0,10)!==t.date||p?.pageInfo?.hasNextPage!==false||p.totalCount!==1||p.nodes?.length!==1||p.nodes[0]?.id!==t.itemId||p.nodes[0]?.isArchived!==false||p.nodes[0]?.project?.id!==t.projectId)reject('native completed-close timestamp or unique membership evidence differs');
  return {kind:'native-completed-close',issueId:n.id,issueNumber:n.number,projectItemId:t.itemId,closedAt:new Date(stamp).toISOString(),date:t.date,dateConvention:'UTC-calendar-date'};
 }
 async function collect(){
  const x=await readCompleteState();
  if(x?.complete!==true||x.workflowScopeVerified!==true||x.project?.id!==t.projectId||x.project.owner!==t.owner||x.project.number!==t.number||x.project.visibility!=='PRIVATE'||x.project.closed!==false||x.repository?.id!==f.repositoryId||x.repository.owner!==f.owner||x.repository.name!==f.repo||x.repository.visibility!=='PRIVATE'||!['fields','views','items','repositoryRecords','workflows','statusUpdates'].every(k=>unique(x[k])))reject('complete isolated native inventory required');
  if(!eq(ids(x.items),[...f.controlItemIds,t.itemId].sort())||!eq(ids(x.repositoryRecords),[...f.controlRecordIds,t.contentId].sort()))reject('unexpected project/repository record inventory');
  const i=x.items.find(i=>i.id===t.itemId),record=x.repositoryRecords.find(i=>i.id===t.contentId),a=x.fields.find(v=>v.id===t.dateFieldId),b=x.fields.find(v=>v.id===t.controlDateFieldId),status=x.fields.find(v=>v.id===t.statusFieldId);
  if(i.archived!==false||i.content?.id!==t.contentId||i.content.kind!=='ISSUE'||i.content.title!==t.title||i.content.state!=='CLOSED'||!eq(record,i.content)||a?.name!=='Completed'||a.dataType!=='DATE'||a.isIssueField!==false||b?.name!=='Implemented'||b.dataType!=='DATE'||b.isIssueField!==false||status?.name!=='Status'||status.dataType!=='SINGLE_SELECT'||status.isIssueField!==false||status.options?.filter(v=>v.id===t.doneOptionId&&v.name==='Done').length!==1||i.projectFieldValues?.[t.statusFieldId]?.optionId!==t.doneOptionId||i.projectFieldValues?.[t.statusFieldId]?.name!=='Done')reject('immutable Done closed issue or DATE catalogue differs');
  if(x.views.some(v=>v.visibleFieldsComplete!==true||v.sortComplete!==true||v.groupByFieldsComplete!==true||v.verticalGroupByFieldsComplete!==true))reject('incomplete view collection');
  const ev=await evidence(),copy=structuredClone(x);delete copy.project.updatedAt;
  const {project,repository,workflows}=copy;
  const scopeFingerprint=hash([f,t,ev,project,repository,workflows]);
  const proof=await verifyAudit({fixedScope:structuredClone(f),target:structuredClone(t),evidence:ev,scopeFingerprint,workflows:structuredClone(workflows)});
  if(proof?.verified!==true||proof.qualificationOnly!==true||proof.scopeFingerprint!==scopeFingerprint||proof.externalSideEffectsExcluded!==true||proof.workflowTriggersVerified!==true||typeof proof.auditId!=='string'||!/^[a-f0-9]{64}$/.test(proof.auditId)||!Number.isSafeInteger(proof.expiresAt)||proof.expiresAt<=now()||proof.expiresAt-now()>20*60000)reject('fresh owner audit of exact DATE scope unavailable');
  return {state:copy,evidence:ev,scopeFingerprint,auditId:proof.auditId,auditExpiresAt:proof.expiresAt};
 }
 const base=await collect(),row=base.state.items.find(i=>i.id===t.itemId),v=row.projectFieldValues[t.dateFieldId];
 const blank=v===undefined||eq(v,{type:dateType,date:null});
 if(!blank||base.auditExpiresAt-now()<5*60000)reject('expected blank and five fresh audit minutes required');
 const fingerprint=hash(base);
 function withoutDate(x){const r=structuredClone(x);delete r.state.items.find(i=>i.id===t.itemId).projectFieldValues[t.dateFieldId];return r;}
 const guard=Object.freeze({fingerprint,evidence:Object.freeze(base.evidence),assertPreparationWindow(){if(base.auditExpiresAt-now()<5*60000)reject('five fresh audit minutes required');},async read(){const x=await collect(),v=x.state.items.find(i=>i.id===t.itemId).projectFieldValues[t.dateFieldId];return {before:eq(x,base),after:eq(v,{type:dateType,date:t.date})&&eq(withoutDate(x),withoutDate(base)),fingerprint,auditExpiresAt:x.auditExpiresAt};}});
 issued.set(guard,{target:structuredClone(t)});
 return guard;
}
