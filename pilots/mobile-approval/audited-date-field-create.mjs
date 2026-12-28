// Offline candidate for one owner-approved custom DATE field on the private
// qualification project. No registration, production scope, or public dispatch.
import {createHash} from 'node:crypto';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
const fail=m=>{throw Error('Isolated DATE field creation denied: '+m)};
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const eq=(a,b)=>canonical(a)===canonical(b),hash=x=>createHash('sha256').update(canonical(x)).digest('hex');
const str=x=>typeof x==='string'&&x.length>0&&x.length<=256;
const id=(x,p)=>str(x)&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(x);
const unique=xs=>Array.isArray(xs)&&xs.every(x=>str(x?.id))&&new Set(xs.map(x=>x.id)).size===xs.length;
const byId=xs=>[...xs].sort((a,b)=>a.id.localeCompare(b.id));
const operation='gh_project_field_create';
const capabilities=new WeakMap();
const fixtureScopes=new WeakMap();
const ownerSlug=x=>typeof x==='string'&&/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(x);
const repoSlug=x=>typeof x==='string'&&/^[A-Za-z0-9_.-]{1,100}$/.test(x);
// Only a separately reviewed, authenticated owner host can supply this
// callback and fixed coordinate; they are never accepted from tool args.
// The capability is opaque: structural copies and arbitrary target inputs
// cannot create another fixture scope. No default or production route exists.
export async function mintDateFieldFixtureScope({fixedScope,verifyFixtureScope,now=Date.now}={}){
 const fixed=structuredClone(fixedScope??{});
 if(!eq(Object.keys(fixed).sort(),['owner','number','projectId','repositoryId','repo'].sort())||!ownerSlug(fixed.owner)||!Number.isSafeInteger(fixed.number)||fixed.number<1||!id(fixed.projectId,'PVT')||!id(fixed.repositoryId,'R')||!repoSlug(fixed.repo)||typeof verifyFixtureScope!=='function'||typeof now!=='function')fail('fixed host qualification coordinates required');
 const fingerprint=hash(['isolated-date-field-fixture-v1',fixed]);
 const report=await verifyFixtureScope(Object.freeze({...fixed}),fingerprint);const t=now();
 if(report?.verified!==true||report?.qualificationOnly!==true||report?.scopeFingerprint!==fingerprint||!eq(report.fixedScope,fixed)||!Number.isSafeInteger(t)||t<0||!Number.isSafeInteger(report.auditExpiresAt)||report.auditExpiresAt-t<5*60000||report.auditExpiresAt-t>20*60000)fail('independent owner fixture audit unavailable or stale');
 const capability=Object.freeze({kind:'isolated-date-field-fixture-v1'});
 fixtureScopes.set(capability,{fixed:Object.freeze(fixed),auditExpiresAt:report.auditExpiresAt,now});
 return capability;
}
export const DATE_FIELD_CREATE_MUTATION='mutation ExactDateFieldCreate($project:ID!,$name:String!){createProjectV2Field(input:{projectId:$project,name:$name,dataType:DATE}){projectV2Field{... on ProjectV2FieldCommon{id name dataType isIssueField project{id}}}}}';
export function isAuditedDateFieldPlan(plan){return capabilities.has(plan);}
export function isAuditedDateFieldBinding(plan,writer,journal){const c=capabilities.get(plan);return !!c&&c.writer===writer&&c.journal===journal;}
export async function prepareAuditedDateFieldCapability({trustedScope,target,readState,verifyAudit,backend,journal,delay=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 // Host only chooses one field name. Never accept target or backend from tool args.
 target=structuredClone(target??{});
 const {owner,number,projectId,name}=target;
 const trusted=fixtureScopes.get(trustedScope);
 if(!trusted||!eq(Object.keys(target).sort(),[...Object.keys(trusted.fixed),'name'].sort())||!eq(Object.fromEntries(Object.keys(trusted.fixed).map(k=>[k,target[k]])),trusted.fixed)||!['Implemented','Completed'].includes(name)||![readState,verifyAudit,backend?.gqlWithApprovalDeadline,journal?.state,journal?.claim,journal?.finish,delay].every(f=>typeof f==='function'))fail('opaque fixed isolated Project and single DATE field required');
 const {auditExpiresAt,now}=trusted;
 const checkedNow=()=>{const t=now();if(!Number.isSafeInteger(t)||t<0)fail('trusted clock required');return t;};
 if(!Number.isSafeInteger(auditExpiresAt)||auditExpiresAt<=checkedNow()||auditExpiresAt-checkedNow()>20*60000)fail('fresh audited deadline required');
 const assertAuditLive=()=>{if(checkedNow()>=auditExpiresAt)fail('owner audit expired');};
 const assertPreparationWindow=()=>{if(auditExpiresAt-checkedNow()<5*60000)fail('at least five fresh audit minutes required');};
 const exact=Object.freeze({owner,number,name,dataType:'DATE'});
 const intentKey=hash([operation,projectId,name.toLowerCase(),'DATE']);
 const validate=(n,a)=>{if(n!==operation||!eq(exact,a))fail('different field or extra arguments');return exact;};
 async function collect(){
  const x=await readState();
  if(x?.complete!==true||x.workflowScopeVerified!==true||x.project?.owner!==owner||x.project.number!==number||x.project.id!==projectId||x.project.visibility!=='PRIVATE'||x.project.closed!==false||!['fields','views','items','workflows','repositoryRecords','statusUpdates'].every(k=>unique(x[k]))||!x.repository||x.repository.id!==target.repositoryId||x.repository.owner!==target.owner||x.repository.name!==target.repo||x.repository.visibility!=='PRIVATE'||x.repository.archived!==false||x.repository.hasIssuesEnabled!==true)fail('complete audited private Project and repository inventory required');
  if(x.fields.some(f=>!str(f.name)||!str(f.dataType)||f.isIssueField!==false)||new Set(x.fields.map(f=>f.name.toLowerCase())).size!==x.fields.length)fail('ambiguous or unsupported field catalogue');
  const fieldIds=new Set(x.fields.map(f=>f.id));
  for(const v of x.views){if(!id(v.id,'PVTV')||!str(v.name)||!Number.isSafeInteger(v.number)||!['TABLE_LAYOUT','BOARD_LAYOUT','ROADMAP_LAYOUT'].includes(v.layout)||typeof v.filter!=='string'||v.visibleFieldsComplete!==true||v.sortComplete!==true||v.groupByFieldsComplete!==true||v.verticalGroupByFieldsComplete!==true||!unique(v.visibleFields)||!unique(v.groupByFields)||!unique(v.verticalGroupByFields)||!Array.isArray(v.sortByFields)||!v.visibleFields.concat(v.groupByFields,v.verticalGroupByFields).every(f=>fieldIds.has(f.id))||!v.sortByFields.every(f=>fieldIds.has(f.fieldId)&&['asc','desc'].includes(f.direction)))fail('incomplete view configuration');}
  if(x.items.some(i=>i.archived!==false||!i.projectFieldValues||Array.isArray(i.projectFieldValues)||Object.keys(i.projectFieldValues).some(k=>!fieldIds.has(k))))fail('incomplete item field values');
  const fixed=structuredClone(x);delete fixed.project.updatedAt;
  return {...fixed,fields:byId(fixed.fields),views:byId(fixed.views)};
 }
 assertPreparationWindow();if(await journal.state(intentKey)!==null)fail('intent already claimed or consumed');
 const base=await collect(),scope=await verifyAudit({operation,target:structuredClone(target),state:structuredClone(base)});
 if(!str(scope)||base.fields.some(f=>f.name.toLowerCase()===name.toLowerCase()))fail('field already exists or fresh operation audit absent');
 assertPreparationWindow();const fingerprint=hash([intentKey,scope,base]);
 async function read(){
  const state=await collect(),add=state.fields.filter(f=>!base.fields.some(b=>b.id===f.id)),n=add[0];
  const before=eq(state,base);
  let after=false;
  if(add.length===1&&state.fields.length===base.fields.length+1&&id(n?.id,'PVTF')&&n.name===name&&n.dataType==='DATE'&&n.isIssueField===false){
   const stripped=structuredClone(state);stripped.fields=stripped.fields.filter(f=>f.id!==n.id);
   let unset=true;
   for(const i of stripped.items){if(Object.hasOwn(i.projectFieldValues,n.id)){const value=i.projectFieldValues[n.id];if(!eq(value,{type:'ProjectV2ItemFieldDateValue',date:null}))unset=false;delete i.projectFieldValues[n.id];}}
   // Existing view settings including visible fields must remain exact. If
   // GitHub auto-shows the new field, classify uncertain (no corrective write).
   after=unset&&eq(stripped,base);
  }
  return {before,after,fingerprint,fieldId:after?n.id:null};
 }
 const display=Object.freeze({operation,owner,number,projectId,name,dataType:'DATE',existingValues:'unchanged; new field unset',viewConfigurations:'unchanged'});
 const plan=Object.freeze({operation,intentKey,validate,read,display,assertPreparationWindow,verifyAcknowledgement(ack,state){return ack?.ok===true&&state?.after===true&&id(ack.fieldId,'PVTF')&&ack.fieldId===state.fieldId;}});
 let attempted=false;
 const writer=async(n,a,deadline)=>{
  if(attempted)fail('already attempted');
  validate(n,a);assertAuditLive();assertApprovalDeadline(deadline);if(await journal.state(intentKey)!=='claimed')fail('durable exact intent claim required');
  const fresh=await collect();
  if(!eq(fresh,base)||await verifyAudit({operation,target:structuredClone(target),state:structuredClone(fresh)})!==scope||attempted)fail('baseline or audit changed');
  if(await journal.state(intentKey)!=='claimed'||attempted)fail('durable exact intent claim unavailable');assertAuditLive();assertApprovalDeadline(deadline);attempted=true;
  const raw=await backend.gqlWithApprovalDeadline(DATE_FIELD_CREATE_MUTATION,['-f','project='+projectId,'-f','name='+name],deadline);
  const v=raw?.data?.createProjectV2Field?.projectV2Field;
  if((raw?.errors!==undefined&&(!Array.isArray(raw.errors)||raw.errors.length))||!id(v?.id,'PVTF')||v.name!==name||v.dataType!=='DATE'||v.isIssueField!==false||v.project?.id!==projectId)return {ok:false};
  for(const ms of [0,1000,2500,5000]){if(ms)await delay(ms);try{const r=await read();if(r.after===true&&r.fieldId===v.id)return {ok:true,fieldId:v.id};}catch{}}
  return {ok:false};
 };
 capabilities.set(plan,{writer,journal});
 return Object.freeze({plan,writer,journal});
}
