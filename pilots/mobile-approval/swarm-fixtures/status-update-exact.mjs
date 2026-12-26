// Offline synthetic-only status-update lifecycle. No registration, live
// adapter, credentials, real receipt verifier or activation procedure.
import {createHash,randomUUID,verify,KeyObject} from 'node:crypto';
import {isDeepStrictEqual as eq} from 'node:util';
import {assertApprovalDeadline,mintApprovalDeadline} from '../../../lib/approval-deadline.mjs';

const CREATE='gh_status_update_create',EDIT='gh_status_update_edit';
export const CREATE_STATUS_UPDATE='mutation ExactCreate($project:ID!,$body:String!){createProjectV2StatusUpdate(input:{projectId:$project,status:ON_TRACK,body:$body}){statusUpdate{id project{id} creator{login} body status startDate targetDate createdAt updatedAt}}}';
export const EDIT_STATUS_UPDATE='mutation ExactEdit($update:ID!,$body:String!){updateProjectV2StatusUpdate(input:{statusUpdateId:$update,body:$body}){statusUpdate{id project{id} creator{login} body status startDate targetDate createdAt updatedAt}}}';
const original='Disposable qualification status update';
const revised='Disposable qualification status update revised';
const fail=m=>{throw Error('Synthetic status-update denied: '+m);};
const require=(c,m)=>{if(!c)fail(m);};
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const id=(s,p)=>typeof s==='string'&&new RegExp('^'+p+'_[A-Za-z0-9_-]{1,100}$').test(s);
const login=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(s);
const hash=x=>createHash('sha256').update(JSON.stringify(x,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)).digest('hex');
const date=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const stamp=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(s)&&Number.isFinite(Date.parse(s));
const nullableDate=s=>s===null||date(s);
const unique=xs=>Array.isArray(xs)&&xs.length<100&&xs.every(x=>typeof x?.id==='string'&&x.id.length>0)&&new Set(xs.map(x=>x.id)).size===xs.length;
const controls=['items','fields','views','workflows','repositoryRecords','statusUpdates','access','repositories','teams','labels'];
export const statusSnapshotDigest=hash;
const clock=fn=>{const v=fn();require(Number.isSafeInteger(v)&&v>=0,'invalid clock');return v;};
function anchored(wallNow,monoNow){
 let wall=clock(wallNow),mono=clock(monoNow),anchorWall=wall,anchorMono=mono,invalid=false;
 return ()=>{
  require(!invalid,'clock invalidated');
  try{
   const w=clock(wallNow),m=clock(monoNow);
   require(w>=wall&&m>=mono,'clock rollback');
   const t=anchorWall+(m-anchorMono);require(Number.isSafeInteger(t),'clock overflow');
   wall=w;mono=m;if(w>t){anchorWall=w;anchorMono=m;return w;}return t;
  }catch(error){invalid=true;throw error;}
 };
}
function exactScope(scope){
 const t=structuredClone(scope??{}),edit=t.operation===EDIT;
 const keys=['operation','owner','number','projectId','repositoryId','actorLogin','baselineDigest','auditId','auditExpiresAt'];
 if(edit)keys.push('statusUpdateId','createIntentKey','createReceiptSha256');
 require([CREATE,EDIT].includes(t.operation)&&eq(Object.keys(t).sort(),keys.sort())&&
  t.owner==='SYNTHETIC'&&t.actorLogin==='fixture-owner'&&id(t.projectId,'PVT_FIXTURE')&&id(t.repositoryId,'R_FIXTURE')&&
  Number.isSafeInteger(t.number)&&t.number>0&&sha(t.baselineDigest)&&sha(t.auditId)&&
  Number.isSafeInteger(t.auditExpiresAt)&&(!edit||id(t.statusUpdateId,'PSU_FIXTURE')&&sha(t.createIntentKey)&&sha(t.createReceiptSha256)),'exact scope');
 return Object.freeze(t);
}
function updateShape(row,t){
 require(row&&eq(row,{id:row.id,project:{id:t.projectId},creator:{login:row.creator?.login},body:row.body,status:row.status,
  startDate:row.startDate,targetDate:row.targetDate,createdAt:row.createdAt,updatedAt:row.updatedAt})&&id(row.id,'PSU_FIXTURE')&&
  login(row.creator?.login)&&(row.body===null||typeof row.body==='string')&&
  [null,'ON_TRACK','AT_RISK','OFF_TRACK','COMPLETE','INACTIVE'].includes(row.status)&&
  nullableDate(row.startDate)&&nullableDate(row.targetDate)&&(!row.startDate||!row.targetDate||row.startDate<=row.targetDate)&&
  stamp(row.createdAt)&&stamp(row.updatedAt)&&Date.parse(row.updatedAt)>=Date.parse(row.createdAt),'complete status update required');
 return row;
}
const plans=new WeakMap(),deadlineBindings=new WeakMap();
export const isSyntheticStatusBinding=(plan,writer,journal)=>plans.get(plan)?.writer===writer&&plans.get(plan)?.journal===journal;
// Signed test-only challenge admission. A proposal is bound to one branded
// plan and its configured public fixture key, consumed on any decision, and
// cannot be replaced with an unsigned expiry or a caller-supplied key.
const payload=(proposal,decision)=>Buffer.from(JSON.stringify({proposal,decision}));
export async function requestSyntheticStatusReview(plan,writer,journal){
 require(isSyntheticStatusBinding(plan,writer,journal),'exact synthetic plan required');
 const p=plans.get(plan);
 require(await journal.state(plan.intentKey)===null,'prior claim');
 p.live(299999);
 const read=await plan.read();require(read.before===true,'baseline changed');
 const expiresAt=p.now()+180000;require(Number.isSafeInteger(expiresAt),'approval expiry overflow');
 p.live(299999);
 const proposal={id:randomUUID(),op:plan.operation,args:p.args,key:plan.intentKey,fingerprint:read.fingerprint,expiresAt};
 p.pending.set(proposal.id,structuredClone(proposal));return structuredClone(proposal);
}
export async function claimSyntheticStatusDeadline(plan,writer,journal,proposal,decision,signature){
 require(isSyntheticStatusBinding(plan,writer,journal),'exact synthetic plan required');
 const p=plans.get(plan),saved=p.pending.get(proposal?.id);
 require(saved,'consumed or unknown proposal');p.pending.delete(saved.id);
 require(eq(proposal,saved)&&['approve','deny'].includes(decision)&&p.now()<saved.expiresAt,'altered or expired proposal');
 require(Buffer.isBuffer(signature)&&verify(null,payload(saved,decision),p.publicKey,signature),'forged approval');
 if(decision==='deny')return null;
 const read=await plan.read();require(read.before===true&&read.fingerprint===saved.fingerprint,'baseline changed');
 p.live();
 const deadline=mintApprovalDeadline(saved.expiresAt,p.now);
 require(await journal.claim(plan.intentKey)===true,'durable claim already consumed');
 assertApprovalDeadline(deadline);deadlineBindings.set(deadline,plan);return deadline;
}
export async function prepareSyntheticStatusUpdate({scope,readState,readStatusById,verifyAudit,verifyCreateReceipt,journal,backend,approvalPublicKey,now=Date.now,monotonicNow=()=>Math.floor(performance.now())}={}){
 const t=exactScope(scope),edit=t.operation===EDIT;
 require([readState,readStatusById,verifyAudit,journal?.state,journal?.claim,journal?.finish,backend?.prepareDispatch,backend?.simulateDispatch,now,monotonicNow].every(f=>typeof f==='function')&&backend.syntheticOnly===true&&approvalPublicKey instanceof KeyObject&&approvalPublicKey.type==='public'&&approvalPublicKey.asymmetricKeyType==='ed25519','trusted synthetic interfaces required');
 const prepareDispatch=backend.prepareDispatch.bind(backend),simulateDispatch=backend.simulateDispatch.bind(backend);
 now=anchored(now,monotonicNow);
 const live=(margin=0)=>{const n=now();require(t.auditExpiresAt-n>margin&&t.auditExpiresAt-n<=1200000,'audit expiry or margin');};
 const args=Object.freeze(edit?{statusUpdateId:t.statusUpdateId,body:revised}:{projectId:t.projectId,status:'ON_TRACK',body:original});
 const intentKey=hash([t.operation,t.projectId,...(edit?[t.statusUpdateId,revised]:['ON_TRACK',original])]);
 const expectedCreateKey=hash([CREATE,t.projectId,'ON_TRACK',original]);
 async function audit(){
  live();const request=Object.freeze({operation:t.operation,scope:t,intentKey});
  const r=await verifyAudit(request);
  require(eq(r,{request,verified:true,productionExcluded:true,noExternalReceivers:true,workflowTriggersReviewed:true,quarantinePreserved:true}), 'independent private synthetic audit');
  live();
  if(edit){
   require(t.createIntentKey===expectedCreateKey&&typeof verifyCreateReceipt==='function'&&await journal.state(t.createIntentKey)==='verified','verified separate create claim required');
   const request=Object.freeze({intentKey:t.createIntentKey,receiptSha256:t.createReceiptSha256,projectId:t.projectId,statusUpdateId:t.statusUpdateId,actorLogin:t.actorLogin,status:'ON_TRACK',body:original,startDate:null,targetDate:null});
   require(eq(await verifyCreateReceipt(request),{request,verified:true,receiptBytesVerified:true}),'exact separate create receipt proof');
  }
  live();
 }
 async function collect(){
  await audit();
  const x=await readState();
  require(x?.synthetic===true&&x.complete===true&&x.workflowScopeVerified===true&&x.project?.id===t.projectId&&
   x.project.owner===t.owner&&x.project.number===t.number&&x.project.visibility==='PRIVATE'&&x.project.closed===false&&
   x.repository?.id===t.repositoryId&&x.repository.owner===t.owner&&x.repository.visibility==='PRIVATE'&&
   controls.every(k=>unique(x[k])&&eq(x.inventoryPages?.[k],{total:x[k].length,hasNextPage:false,nextCursor:null})),'complete isolated inventory');
  // The isolated fixture includes two specific project items, both exact
  // DATE definitions, and independent nonempty controls. Empty arrays marked
  // complete cannot substitute for those preserved controls.
  require(['items','fields','views','workflows','repositoryRecords','statusUpdates','access','repositories','labels'].every(k=>x[k].length>0)&&
   eq(x.items.map(i=>i.id),['PVTI_FIXTURE_A','PVTI_FIXTURE_B'])&&x.workflows.every(w=>w.enabled===false),
   'required fixture controls missing');
  const dateFields=[['PVTF_FIXTURE_IMPL','Implemented'],['PVTF_FIXTURE_COMP','Completed']];
  for(const [id,name] of dateFields){
   const defs=x.fields.filter(f=>typeof f.name==='string'&&f.name.toLowerCase()===name.toLowerCase());
   require(defs.length===1&&defs[0].id===id&&defs[0].name===name&&defs[0].dataType==='DATE'&&defs[0].isIssueField===false,'exact DATE definitions missing');
  }
  for(const item of x.items){
   const values=item.projectFieldValues;
   require(values&&Object.getPrototypeOf(values)===Object.prototype&&eq(item.fieldValuesPage,{total:Object.keys(values).length,hasNextPage:false,nextCursor:null})&&
    Object.keys(values).every(k=>x.fields.some(f=>f.id===k))&&dateFields.every(([id])=>!Object.hasOwn(values,id)),
    'complete nested field values and blank DATE controls required');
  }
  for(const r of x.statusUpdates)updateShape(r,t);
  live();return structuredClone(x);
 }
 async function readTwice(){const a=await collect(),b=await collect();require(eq(a,b),'inventory drift');return b;}
 await audit();live(299999);
 const before=await readTwice();
 require(hash(before)===t.baselineDigest&&await journal.state(intentKey)===null,'pinned baseline or prior claim');
 const old=edit?before.statusUpdates.find(x=>x.id===t.statusUpdateId):null;
 const duplicates=before.statusUpdates.filter(x=>[original,revised].includes(x.body));
 if(edit){
  require(old&&duplicates.length===1&&duplicates[0].id===old.id&&old.creator.login===t.actorLogin&&old.body===original&&old.status==='ON_TRACK'&&old.startDate===null&&old.targetDate===null,'exact created fixture required');
  require(eq(await readStatusById(old.id),old),'independent created fixture read');
 }else require(!duplicates.length,'existing fixture status update');
 const fingerprint=hash([intentKey,before,args,t.auditId]);
 function validate(op,input){require(op===t.operation&&eq(input,args),'different exact action');return args;}
 let ackId,ackRow;
 async function read(){
  const state=await readTwice();
  if(eq(state,before)){if(edit){require(eq(await readStatusById(old.id),old),'independent edit precondition drift');live();}return {before:true,after:false,fingerprint};}
  const candidates=edit?state.statusUpdates.filter(x=>x.id===old.id):state.statusUpdates.filter(x=>!before.statusUpdates.some(y=>y.id===x.id));
  if(candidates.length!==1)return {before:false,after:false,fingerprint};
  const row=candidates[0];
  if(!ackId||row.id!==ackId||!eq(row,ackRow))return {before:false,after:false,fingerprint};
  const native=await readStatusById(row.id);live();
  if(!eq(native,row))return {before:false,after:false,fingerprint};
  const valid=edit?row.body===revised&&eq({...row,body:old.body,updatedAt:old.updatedAt},old)&&Date.parse(row.updatedAt)>=Date.parse(old.updatedAt):
   row.creator.login===t.actorLogin&&row.body===original&&row.status==='ON_TRACK'&&row.startDate===null&&row.targetDate===null;
  const restored=edit?state.statusUpdates.map(x=>x.id===old.id?old:x):state.statusUpdates.filter(x=>x.id!==row.id);
  const after=valid&&eq({...state,statusUpdates:restored,inventoryPages:{...state.inventoryPages,statusUpdates:before.inventoryPages.statusUpdates}},before);
  return {before:false,after,fingerprint,statusUpdateId:after?row.id:null};
 }
 const display=Object.freeze({operation:t.operation,projectId:t.projectId,owner:t.owner,number:t.number,status: 'ON_TRACK',oldBody:edit?original:null,newBody:args.body,startDate:null,targetDate:null,statusUpdateId:edit?old.id:null});
 const plan=Object.freeze({operation:t.operation,intentKey,display,validate,read});
 let attempted=false;
 const writer=async(op,input,deadline)=>{
  validate(op,input);require(deadlineBindings.get(deadline)===plan,'exact synthetic deadline required');assertApprovalDeadline(deadline);live();
  require(!attempted&&await journal.state(intentKey)==='claimed'&&(await read()).before===true,'durable claim or baseline');
  await audit();
  const doc=edit?EDIT_STATUS_UPDATE:CREATE_STATUS_UPDATE;
  const flags=Object.freeze(edit?['-f','update='+old.id,'-f','body='+args.body]:['-f','project='+t.projectId,'-f','body='+args.body]);
  // Test-only transport preparation can perform deadline checks, but it
  // cannot dispatch. Recheck time, then durable state, after this final host
  // callback. No clock, audit, property lookup or other callback may run
  // between the final claimed-state check, one-use consumption and primitive.
  await prepareDispatch(doc,flags,deadline);
  assertApprovalDeadline(deadline);live();
  const claimed=await journal.state(intentKey);
  require(claimed==='claimed'&&!attempted,'claim drift or already attempted');
  attempted=true;
  const result=simulateDispatch(doc,flags);
  require(!result||typeof result.then!=='function','synthetic dispatch must be synchronous');
  assertApprovalDeadline(deadline);live();
  const r=result?.data?.[edit?'updateProjectV2StatusUpdate':'createProjectV2StatusUpdate']?.statusUpdate;
  require(!Object.hasOwn(result??{},'errors')||(Array.isArray(result.errors)&&result.errors.length===0),'native errors');
  updateShape(r,t);
  require(r.creator.login===t.actorLogin&&r.body===args.body&&r.status==='ON_TRACK'&&r.startDate===null&&r.targetDate===null&&
   (edit?r.id===old.id&&!before.statusUpdates.some(x=>x.id===r.id&&x.id!==old.id):!before.statusUpdates.some(x=>x.id===r.id)),'native ACK mismatch');
  ackId=r.id;ackRow=structuredClone(r);
  const proof=await read();assertApprovalDeadline(deadline);live();
  require(await journal.state(intentKey)==='claimed','claim drift during readback');
  assertApprovalDeadline(deadline);live();
  require(proof.after===true&&proof.statusUpdateId===ackId&&eq(await readStatusById(ackId),r),'independent readback mismatch');
  assertApprovalDeadline(deadline);live();
  require(await journal.state(intentKey)==='claimed','claim drift after final readback');
  assertApprovalDeadline(deadline);live();
  return {ok:true,statusUpdateId:ackId};
 };
 plans.set(plan,{writer,journal,now,live,args,publicKey:approvalPublicKey,pending:new Map()});
 return Object.freeze({plan,writer,journal,now});
}
