// Offline owner-local source: strict one isolated table view, no listener,
// credential access, registration, production fallback or generic mutation.
import {createHash} from 'node:crypto';
import {constants,openSync,fstatSync,lstatSync,readFileSync,closeSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute} from 'node:path';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {createMembershipReadQuery} from './membership-conversion-reader.mjs';
import {externalInventory,verifyWorkflowUiIds} from './audited-membership-host.mjs';
import {createFixedViewCreateReader,createFixedViewCreatePlan,createFixedViewCreateWriter,viewCreateMutation} from './view-create-plan.mjs';
const fail=m=>{throw Error('Audited owner-local view creation denied: '+m)};
const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const eq=(a,b)=>canonical(a)===canonical(b),hash=x=>createHash('sha256').update(x).digest('hex');
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const login=x=>typeof x==='string'&&/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(x);
const id=(x,p)=>typeof x==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(x);
const s=x=>typeof x==='string'&&x.length>0&&x.length<=1024;
const owned=(st,dir)=>st.uid===process.getuid()&&(st.mode&0o077)===0&&(dir?st.isDirectory():st.isFile())&&!st.isSymbolicLink();
const MAX=20*60000,MIN=5*60000,op='gh_project_view_create',bindings=new WeakMap();
const projectUrl=t=>'https://github.com/orgs/'+t.owner+'/projects/'+t.number;
const repoUrl=t=>'https://github.com/'+t.repoOwner+'/'+t.repo;
const orgUrl=t=>'https://github.com/organizations/'+t.owner+'/settings';
const events=['project','project_card','project_column','projects_v2','projects_v2_item','projects_v2_status_update'];
const unchanged=['existingViewOrder','peerViews','projectItems','fieldValues','repositoryRecords','workflows','statusUpdates'];
// Same permanent rollback latch/forward reanchor pattern as issue creation.
// The exact owner bridge mints its deadline with this branded clock.
function anchoredClock(wallNow,monoNow){
 const sample=f=>{const v=f();if(!Number.isSafeInteger(v)||v<0)fail('invalid trusted clock');return v;};
 let wall=sample(wallNow),mono=sample(monoNow),anchorWall=wall,anchorMono=mono,failed=false;
 return ()=>{if(failed)fail('view session clock invalidated');try{
  const w=sample(wallNow),m=sample(monoNow);if(w<wall||m<mono)fail('view session clock rollback');
  const projected=anchorWall+(m-anchorMono);if(!Number.isSafeInteger(projected))fail('view session clock overflow');
  wall=w;mono=m;if(w>projected){anchorWall=w;anchorMono=m;return w;}return projected;
 }catch(error){failed=true;throw error;}};
}

export const VIEW_CREATE_SCOPE_QUERY='query ExactViewCreateScope($owner:String!,$number:Int!,$repo:String!){viewer{login} organization(login:$owner){login projectV2(number:$number){id number public closed url} repository(name:$repo){id nameWithOwner visibility isArchived hasIssuesEnabled}}}';
function fixed(t){t=structuredClone(t??{});if(!eq(Object.keys(t).sort(),['controlViewId','githubLogin','newName','number','owner','projectId','repo','repoOwner','repositoryId','visibleFieldIds','dateFieldIds','orderedItemIds'].sort())||!login(t.owner)||!login(t.githubLogin)||t.repoOwner!==t.owner||typeof t.repo!=='string'||!/^[A-Za-z0-9_.-]{1,100}$/.test(t.repo)||!id(t.projectId,'PVT')||!id(t.repositoryId,'R')||!id(t.controlViewId,'PVTV')||!Number.isSafeInteger(t.number)||t.number<1||!s(t.newName)||t.newName.trim()!==t.newName||!Array.isArray(t.visibleFieldIds)||t.visibleFieldIds.length!==2||new Set(t.visibleFieldIds).size!==2||!t.visibleFieldIds.every(x=>typeof x==='string'&&/^PVT[A-Z]*_[A-Za-z0-9_-]+$/.test(x)))fail('fixed private owner, control, title and exactly two ordered columns required');if(!Array.isArray(t.dateFieldIds)||t.dateFieldIds.length!==2||!t.dateFieldIds.every(x=>id(x,'PVTF'))||new Set(t.dateFieldIds).size!==2||!Array.isArray(t.orderedItemIds)||!t.orderedItemIds.length||!t.orderedItemIds.every(x=>id(x,'PVTI'))||new Set(t.orderedItemIds).size!==t.orderedItemIds.length)fail('exact DATE identity and item order required');return Object.freeze({...t,visibleFieldIds:Object.freeze([...t.visibleFieldIds]),dateFieldIds:Object.freeze([...t.dateFieldIds]),orderedItemIds:Object.freeze([...t.orderedItemIds])});}
function bytes(file){
 if(typeof process.getuid!=='function'||typeof file!=='string'||!isAbsolute(file)||realpathSync(file)!==file||!owned(lstatSync(dirname(file)),true))fail('owner-only audit directory required');
 const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{const st=fstatSync(fd);if(!owned(st,false)||st.nlink!==1||st.size<2||st.size>65536)fail('private pinned audit file required');const b=readFileSync(fd);if(b.length!==st.size)fail('audit changed');return b;}finally{closeSync(fd);}
}
function evidence(e,url,time){const when=Date.parse(e?.observedAt);if(e?.sourceUrl!==url||!sha(e?.evidenceSha256)||!Number.isFinite(when)||when>time||time-when>MAX)fail('fresh owner reviewed evidence missing');}
function audit({target,file,digest,now},preparing=false){
 const raw=bytes(file),t=now();if(!sha(digest)||hash(raw)!==digest)fail('pinned audit hash changed');
 let a;try{a=JSON.parse(raw.toString('utf8'));}catch{fail('audit invalid');}
 const made=Date.parse(a?.auditedAt),expires=Date.parse(a?.expiresAt);
 if(a?.schema!=='view-create-owner-audit-v1'||a.qualificationOnly!==true||a.reviewerLogin!==target.githubLogin||!eq(a.target,target)||!Number.isSafeInteger(t)||!Number.isFinite(made)||!Number.isFinite(expires)||made>t||expires<=t||expires-made>MAX||t-made>MAX||preparing&&expires-t<MIN)fail('fresh exact isolated owner audit required');
 if(!eq(a.expectedEffect,{operation:op,projectId:target.projectId,name:target.newName,layout:'TABLE_LAYOUT',visibleFieldIds:target.visibleFieldIds,filter:'',sort:[],group:[],position:'append',unchanged,dateFieldIds:target.dateFieldIds,orderedItemIds:target.orderedItemIds,bothDateFieldsBlank:true}))fail('exact view creation effect required');
 if(a.viewReview?.method!=='independently-reviewed-ui-tab-order-and-default-view'||!Array.isArray(a.viewReview?.order)||!a.viewReview.order.includes(target.controlViewId)||new Set(a.viewReview.order).size!==a.viewReview.order.length||!a.viewReview.order.every(x=>id(x,'PVTV'))||a.viewReview?.newTitleAbsent!==true)fail('reviewed UI order and unique title required');
 evidence(a.viewReview,projectUrl(target),t);
 const e=a.external,repo=repoUrl(target),org=orgUrl(target);
 if(!e||!['repoActions','repoHooks','orgHooks','installations','knownAutomations'].every(k=>eq(e[k]?.observed,[]))||e.knownAutomations.method!=='independently-reviewed-known-automation-registry'||!eq(e.eventModel?.possibleProjectEvents,events)||e.eventModel?.assumesNoWebhook!==false)fail('strict no external automation scope required');
 for(const [k,u] of [['repoActions',repo+'/actions'],['repoHooks',repo+'/settings/hooks'],['orgHooks',org+'/hooks'],['installations',org+'/installations'],['knownAutomations',org+'/installations'],['eventModel','https://docs.github.com/en/webhooks/webhook-events-and-payloads']])evidence(e[k],u,t);
 return a;
}
async function nativeScope(backend,t){
 const r=await backend.gql(VIEW_CREATE_SCOPE_QUERY,'-f','owner='+t.owner,'-F','number='+t.number,'-f','repo='+t.repo),d=r?.data,o=d?.organization,p=o?.projectV2,q=o?.repository;
 if((r?.errors!==undefined&&(!Array.isArray(r.errors)||r.errors.length))||d?.viewer?.login!==t.githubLogin||o?.login!==t.owner||p?.id!==t.projectId||p.number!==t.number||p.public!==false||p.closed!==false||p.url!==projectUrl(t)||q?.id!==t.repositoryId||q.nameWithOwner!==t.repoOwner+'/'+t.repo||q.visibility!=='PRIVATE'||q.isArchived!==false||q.hasIssuesEnabled!==true)fail('independent native private scope unavailable');
}
async function verifyWorkflows(backend,t,workflows,a,now){
 const native=await verifyWorkflowUiIds(backend,workflows,t),seen=a.workflows;
 if(!Array.isArray(seen)||seen.length!==native.length||new Set(seen.map(x=>x.id)).size!==seen.length)fail('workflow inventory incomplete');
 for(const w of native){
  const r=seen.find(x=>x.id===w.id);
  if(!r||!['id','number','name','enabled','updatedAt'].every(k=>r[k]===w[k])||String(r.fullDatabaseId)!==String(w.fullDatabaseId)||r.triggeredByViewCreation!==false||r.dependsOnViewNameOrOrder!==false||r.ruleReviewed!==true)fail('workflow review absent or drift');
  evidence(r,projectUrl(t)+'/workflows/'+w.fullDatabaseId,now);
 }
}
export function isAuditedViewCreateBinding(plan,writer,journal){const b=bindings.get(plan);return !!b&&b.writer===writer&&b.journal===journal;}
export function auditedViewCreateClock(plan,writer,journal){if(!isAuditedViewCreateBinding(plan,writer,journal))fail('owner clock not bound');return bindings.get(plan).now;}
export function auditedViewCreateSummary(plan,writer,journal){if(!isAuditedViewCreateBinding(plan,writer,journal))fail('owner summary not bound');return bindings.get(plan).summary;}
export async function prepareAuditedViewCreateHost({target,backend,callRead,auditFile,auditSha256,journal,verifyQualificationScope,verifyViewCreateAdmission,verifyIndependentViewOrder,now=Date.now,monotonicNow=()=>Math.floor(performance.now()),delay}={}){
 target=fixed(target);
 if(![backend?.gql,backend?.gqlWithApprovalDeadline,backend?.gh,callRead,journal?.state,journal?.claim,journal?.finish,verifyQualificationScope,verifyViewCreateAdmission,verifyIndependentViewOrder,now,monotonicNow].every(f=>typeof f==='function'))fail('trusted deadline-capable native adapter, fixed disposable scope and journal required');
 now=anchoredClock(now,monotonicNow);const cfg={target,file:auditFile,digest:auditSha256,now},initial=audit(cfg,true);
 const coords=Object.freeze({owner:target.owner,number:target.number,projectId:target.projectId,repositoryId:target.repositoryId,repo:target.repo});
 const scopeFingerprint=hash(canonical(['view-create-qualification-v1',coords]));
 async function exactQualification(){
  const result=await verifyQualificationScope(coords,scopeFingerprint);
  if(result?.verified!==true||result.qualificationOnly!==true||result.scopeFingerprint!==scopeFingerprint||!eq(result.fixedScope,coords)||result.productionExcluded!==true)fail('reviewed isolated qualification scope unavailable');
 }
 await exactQualification();await nativeScope(backend,target);
 const nativeReadState=createFixedViewCreateReader({target,callRead,query:createMembershipReadQuery(backend),backend,ownerRoot:()=> 'organization',
  verifyIsolation:async({project,repository,workflows,scopeFingerprint:fp})=>{
   const a=audit(cfg);await exactQualification();await nativeScope(backend,target);
   await verifyWorkflows(backend,target,workflows,a,now());
   if(!eq(await externalInventory(backend,target),[]))fail('installed app detected');audit(cfg);
   return {verified:true,projectId:project.id,repositoryId:repository.id,scopeFingerprint:fp,auditId:auditSha256,externalSideEffectsExcluded:true,workflowTriggersVerified:true};
  }});
 let first,admission,planIntent;
 // Source-only host seam. An operation-specific new-session authority must
 // independently implement this proof; no recovered issue capability is reused.
 async function checkAdmission(stage){
  const request=Object.freeze({operation:op,stage,scopeFingerprint,auditSha256,intentKey:planIntent,projectId:target.projectId,repositoryId:target.repositoryId});
  const result=await verifyViewCreateAdmission(request);
  if(!result||!eq(result.request,request)||result.verified!==true||result.productionExcluded!==true||result.priorQuarantinePreserved!==true||!sha(result.continuationReceiptSha256)||!s(result.sessionId)||admission&&!eq(admission,{sessionId:result.sessionId,continuationReceiptSha256:result.continuationReceiptSha256}))fail('new exact view session admission unavailable');
  if(!admission)admission=Object.freeze({sessionId:result.sessionId,continuationReceiptSha256:result.continuationReceiptSha256});
  audit(cfg);
 }
 const readState=async()=>{const state=await nativeReadState(),a=audit(cfg),added=state.views.filter(v=>!a.viewReview.order.includes(v.id));
  if(!eq(state.viewOrder,a.viewReview.order)&&!(added.length===1&&added[0].name===target.newName&&eq(state.viewOrder,[...a.viewReview.order,added[0].id])))fail('native and independently reviewed UI tab order disagree');
  const defaultView=state.views.find(v=>v.number===1);const observed=await verifyIndependentViewOrder(Object.freeze({operation:op,projectId:target.projectId,auditSha256,order:Object.freeze([...state.viewOrder]),defaultViewId:defaultView?.id}));if(!defaultView||!eq(observed,{verified:true,projectId:target.projectId,auditSha256,order:state.viewOrder,defaultViewId:defaultView.id}))fail('independent UI order or default view unavailable');audit(cfg);
  if(planIntent)await checkAdmission('read');if(!first){if(!eq(state.viewOrder,initial.viewReview.order))fail('native and independently reviewed UI tab order disagree');first=structuredClone(state);}
  return state;};
 const plan0=await createFixedViewCreatePlan({target,readState});planIntent=plan0.intentKey;await checkAdmission('prepare');
 if(await journal.state(plan0.intentKey)!==null)fail('intent already claimed');
 const orderedFields=Object.freeze(target.visibleFieldIds.map(id=>{const f=first.fields.find(x=>x.id===id);if(!f)fail('field label missing');return Object.freeze({id,name:f.name});}));
 const plan=Object.freeze({...plan0,display:Object.freeze({...plan0.display,orderedFields,position:'Append after existing views',sort:'None',group:'None'}),assertPreparationWindow(){audit(cfg,true);}});
 plan.assertPreparationWindow();
 const expected=['-f','project='+target.projectId,'-f','title='+target.newName],document=viewCreateMutation(target);
 let nativeAttempted=false;
 const writer=createFixedViewCreateWriter({plan,target,journal,delay,backend:Object.freeze({
  async gqlWithApprovalDeadline(q,flags,deadline){
   if(nativeAttempted||q!==document||!eq(flags,expected)||await journal.state(plan.intentKey)!=='claimed')fail('only exact claimed native view creation');
   assertApprovalDeadline(deadline);await checkAdmission('dispatch');if(await journal.state(plan.intentKey)!=='claimed')fail('durable claim changed after admission');assertApprovalDeadline(deadline);audit(cfg);
   // Final pre-dispatch guard after last awaited claim. The launcher must
   // enforce the same trusted deadline inside its actual spawn/HTTP adapter.
   if(nativeAttempted)fail('already attempted');nativeAttempted=true;
   return backend.gqlWithApprovalDeadline(document,expected,deadline);
  }
 })});
 const summary=Object.freeze({title:'Create one new table view',viewName:target.newName,projectNumber:target.number,layout:'Table',orderedFields,filter:'Blank',sort:'None',group:'None',position:'Append after existing views',existingViewsUnchanged:true,bothDateFieldsBlank:true,dateFieldIds:target.dateFieldIds,orderedItemIds:target.orderedItemIds});
 bindings.set(plan,{writer,journal,summary,now});
 return Object.freeze({plan,writer,journal,summary,preflight:Object.freeze({verifiedReadOnly:true,scopeFingerprint,auditSha256,expiresAt:initial.expiresAt})});
}
