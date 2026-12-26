// Fixture-only composition of the existing signed owner view-create host.
// No live adapter, listener, credential, recovery receipt, or registration.
import {createHash,KeyObject,randomUUID,verify} from 'node:crypto';
import {isDeepStrictEqual as eq} from 'node:util';
import {DatabaseSync} from 'node:sqlite';
import {lstatSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,dirname,join} from 'node:path';
import {openCanaryJournal} from '../canary-journal.mjs';
import {assertApprovalDeadline} from '../../../lib/approval-deadline.mjs';
import {VIEW_SELECTION} from '../../../lib/view-api.mjs';
import {REPOSITORY_READ_QUERY,DRAFT_READ_QUERY} from '../membership-conversion-reader.mjs';
import {WORKFLOW_UI_ID_QUERY} from '../audited-membership-host.mjs';
import {prepareAuditedViewCreateHost,VIEW_CREATE_SCOPE_QUERY} from '../audited-view-create-host.mjs';
import {createExclusiveViewCreateOwnerAction} from '../view-create-owner-mode.mjs';
import {viewCreateMutation} from '../view-create-plan.mjs';
const op='gh_project_view_create';
const fail=m=>{throw Error('Synthetic view-create adapter denied: '+m);};
const check=(v,m)=>{if(!v)fail(m);};
const sha=x=>createHash('sha256').update(x).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const bodyBytes=x=>Buffer.from(JSON.stringify(x));
const publicKey=k=>k instanceof KeyObject&&k.type==='public'&&k.asymmetricKeyType==='ed25519';
export const fixtureViewTarget=Object.freeze({
 owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repoOwner:'FIXTURE',githubLogin:'fixture-owner',repo:'private-canary',
 repositoryId:'R_PRIVATE',controlViewId:'PVTV_CONTROL',newName:'Disposable New View',
 visibleFieldIds:Object.freeze(['PVTF_TEXT','PVTSSF_STATUS']),
 dateFieldIds:Object.freeze(['PVTF_IMPLEMENTED','PVTF_COMPLETED']),
 orderedItemIds:Object.freeze(['PVTI_DRAFT','PVTI_DRAFT2'])
});
const t=fixtureViewTarget;
const project='https://github.com/orgs/FIXTURE/projects/22';
const intent=sha(JSON.stringify([op,t.projectId,t.newName.toLowerCase()]));
export const fixtureViewDocuments=Object.freeze({
 scope:VIEW_CREATE_SCOPE_QUERY,repository:REPOSITORY_READ_QUERY,draft:DRAFT_READ_QUERY,workflow:WORKFLOW_UI_ID_QUERY,
 views:`query ProjectViews($login:String!, $number:Int!, $first:Int!, $after:String) {
      organization(login:$login) {
        projectV2(number:$number) {
          id url updatedAt
          views(first:$first, after:$after) {
            totalCount pageInfo { hasNextPage endCursor }
            nodes { ${VIEW_SELECTION} }
          }
        }
      }
    }`
});
const paths=new Set([
 'repos/FIXTURE/private-canary/actions/workflows?per_page=100&page=1',
 'repos/FIXTURE/private-canary/hooks?per_page=100&page=1',
 'orgs/FIXTURE/hooks?per_page=100&page=1','orgs/FIXTURE/installations?per_page=100&page=1'
]);
const coords={owner:t.owner,number:t.number,projectId:t.projectId,repositoryId:t.repositoryId,repo:t.repo};
const viewFlags=['-f','login='+t.owner,'-F','number='+t.number,'-F','first=100'];
const cursor=x=>typeof x==='string'&&/^[A-Za-z0-9_=-]{1,256}$/.test(x);
// This synthetic factory owns its isolated temp SQLite handle and a separate
// read-only lookup on the identical pinned fixture DB. No caller-provided
// asynchronous claim response can substitute for the final synchronous read.
// Trusted local filesystem/same-UID processes only; no production atomicity.
const claimReaders=new WeakMap();
export function createSyntheticViewJournal(dir,{afterAsyncState}={}){
 const root=realpathSync(tmpdir()),directory=realpathSync(dir);
 check(dirname(directory)===root&&basename(directory).startsWith('synthetic-view-adapter-'),'new synthetic temp directory required');
 check(afterAsyncState===undefined||typeof afterAsyncState==='function','fixture test hook only');
 const owner=process.getuid(),d=lstatSync(directory);
 check(d.isDirectory()&&d.uid===owner&&(d.mode&0o7777)===0o700,'owner-only synthetic directory');
 const path=join(directory,'canary-intents.sqlite');let exists=false;try{lstatSync(path);exists=true;}catch(error){if(error.code!=='ENOENT')throw error;}
 check(!exists,'new empty synthetic journal required');
 const base=openCanaryJournal(directory),file=lstatSync(path);
 function pinned(){
  const nowDir=lstatSync(directory),nowFile=lstatSync(path);
  check(nowDir.isDirectory()&&nowDir.uid===owner&&(nowDir.mode&0o7777)===0o700&&nowDir.dev===d.dev&&nowDir.ino===d.ino&&nowFile.isFile()&&nowFile.uid===owner&&(nowFile.mode&0o7777)===0o600&&nowFile.nlink===1&&nowFile.dev===file.dev&&nowFile.ino===file.ino,'synthetic journal identity changed');
 }
 let db;
 try{pinned();db=new DatabaseSync(path,{readOnly:true});pinned();}catch(err){if(db)db.close();base.close();throw err;}
 function schema(){
  const rows=db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY name').all();
  check(rows.length===2&&rows.some(r=>r.type==='index'&&r.name==='sqlite_autoindex_intents_1'&&r.tbl_name==='intents'&&r.sql===null)&&
   rows.some(r=>r.type==='table'&&r.name==='intents'&&r.tbl_name==='intents'&&r.sql==="CREATE TABLE intents (key TEXT PRIMARY KEY, state TEXT NOT NULL CHECK(state IN ('claimed','verified','uncertain')), claimed_at INTEGER NOT NULL, finished_at INTEGER)"),
   'synthetic journal schema changed');
 }
 try{schema();}catch(error){db.close();base.close();throw error;}
 const read=db.prepare('SELECT state FROM intents WHERE key=?');
 let closed=false;
 const journal=Object.freeze({
  claim:base.claim,finish:base.finish,
  async state(key){const result=await base.state(key);if(afterAsyncState)await afterAsyncState(key,result);return result;},
  close(){if(!closed){closed=true;db.close();base.close();}}
 });
 claimReaders.set(journal,key=>{check(!closed&&hex(key),'exact open claim reader');pinned();schema();const value=read.get(key)?.state??null;pinned();schema();return value;});
 return journal;
}

export function validateSyntheticViewReadRequest(q,f,viewCursor=null){
 if(q===fixtureViewDocuments.scope)check(eq(f,['-f','owner='+t.owner,'-F','number='+t.number,'-f','repo='+t.repo]),'scope flags');
 else if(q===fixtureViewDocuments.repository)check(eq(f,['-f','owner='+t.repoOwner,'-f','repo='+t.repo]),'repository flags');
 else if(q===fixtureViewDocuments.draft)check(t.orderedItemIds.some(id=>eq(f,['-f','itemId='+id])),'draft item flags');
 else if(q===fixtureViewDocuments.workflow)check(eq(f,['-f','id='+t.projectId]),'workflow flags');
 else if(q===fixtureViewDocuments.views)check(eq(f,viewFlags)||cursor(viewCursor)&&eq(f,[...viewFlags,'-f','after='+viewCursor]),'view cursor not obtained from prior page');
 else fail('GraphQL document not allowlisted');
 return true;
}
export function validateSyntheticViewRest(cmd,path,extra=[]){
 check(cmd==='api'&&!extra.length&&paths.has(path),'REST read path not allowlisted');return true;
}

// Separate from the native adapter. Never allow a real launch through this
// synthetic module, even if a caller supplies a real token or credentials.
export function liveViewCreateAdapter(){fail('locked: genuine DATE receipts, signed admission, independently observed UI order and measured live timing unavailable');}
function receiptBytes(getReceipt,receiptDigests,dateKey){
 check(Array.isArray(receiptDigests)&&receiptDigests.length===2&&receiptDigests.every(hex)&&new Set(receiptDigests).size===2,'two pinned fixture DATE receipt digests');
 for(const [i,name] of ['Implemented','Completed'].entries()){
  const raw=getReceipt(t.dateFieldIds[i]);
  check(Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=4096&&sha(raw)===receiptDigests[i],'DATE receipt bytes changed');
  const record=JSON.parse(raw.toString('utf8'));
  const facts={schema:'synthetic-date-receipt-v1',operation:'gh_project_field_create',projectId:t.projectId,fieldId:t.dateFieldIds[i],name,dataType:'DATE',blankValues:true,verified:true};
  check(eq(record.facts,facts)&&eq(Object.keys(record).sort(),['facts','signature'])&&typeof record.signature==='string'&&verify(null,bodyBytes(facts),dateKey,Buffer.from(record.signature,'base64url')),'DATE receipt exact signature/scope unavailable');
 }
}
export async function prepareSyntheticViewCreateAdapter({target,auditFile,auditSha256,journal,approvalConfig,wallNow,monotonicNow,readGql,readRest,readTool,prepareDispatch,simulateDispatch,getReceipt,receiptDigests,observe,admissionKey,uiKey,dateKey}={}){
 const claimNow=claimReaders.get(journal);
 check(typeof claimNow==='function'&&eq(target,t)&&hex(auditSha256)&&[wallNow,monotonicNow,readGql,readRest,readTool,prepareDispatch,simulateDispatch,getReceipt,observe,journal?.state].every(f=>typeof f==='function'),'exact fixture adapter input required');
 check([admissionKey,uiKey,dateKey].every(publicKey)&&new Set([admissionKey,uiKey,dateKey].map(k=>k.export({format:'der',type:'spki'}).toString('hex'))).size===3,'independent fixture signing authorities required');
 check(approvalConfig?.origin==='https://fixture.invalid'&&approvalConfig.rpID==='fixture.invalid'&&approvalConfig.principal==='fixture-owner'&&approvalConfig.audience==='fixture-audience'&&approvalConfig.ttlMs===180000,'fixture-only owner approval context required');
 const digests=Object.freeze([...receiptDigests]);receiptBytes(getReceipt,digests,dateKey);
 const session=randomUUID(),issued=wallNow();let last=issued,spent=false,admitted=false;
 check(Number.isSafeInteger(issued)&&issued>=0&&Number.isSafeInteger(issued+1200000),'invalid preliminary clock');
 const expires=issued+1200000;
 function time(){const n=wallNow();if(!Number.isSafeInteger(n)||n<last||n>=expires){spent=true;fail('adapter clock expired or rolled back');}check(!spent,'adapter invalidated');last=n;return n;}
 let proofCount=0;
 async function signedObservation(kind,request,key){
  const challenge=Object.freeze({kind,request:structuredClone(request),session,auditSha256,nonce:randomUUID(),issuedAt:time(),expiresAt:expires});
  check(++proofCount<=200,'bounded independent observation budget');
  const result=structuredClone(await observe(challenge));
  check(eq(result.challenge,challenge)&&typeof result.signature==='string'&&verify(null,bodyBytes({challenge,value:result.value}),key,Buffer.from(result.signature,'base64url')),'invalid independent fixture observation signature');
  time();return result.value;
 }
 let reads=0,viewCursor=null,statusCursor=null,attempted=false,preparedReceipt;
 const readGuard=()=>{time();check(++reads<=1000,'bounded read budget');};
 const guardedGql=(q,...f)=>{
  readGuard();
  validateSyntheticViewReadRequest(q,f,viewCursor);
  if(q===fixtureViewDocuments.views){
   if(eq(f,viewFlags))viewCursor=null;
   const result=readGql(q,...f);check(!result?.then,'view reader must be synchronous');
   const p=result?.data?.organization?.projectV2?.views;
   if(p?.pageInfo?.hasNextPage===true){
    check(cursor(p.pageInfo.endCursor)&&p.pageInfo.endCursor!==viewCursor,'invalid repeated view cursor');viewCursor=p.pageInfo.endCursor;
   }else viewCursor=null;
   check(!Object.hasOwn(result??{},'errors')||Array.isArray(result.errors)&&result.errors.length===0,'partial view read');
   return structuredClone(result);
  }
  const result=readGql(q,...f);
  // Repository/draft callbacks can be async; native view connection cannot.
  return Promise.resolve(result).then(value=>{
   check(!Object.hasOwn(value??{},'errors')||Array.isArray(value.errors)&&value.errors.length===0,'partial GraphQL read');
   return structuredClone(value);
  });
 };
 async function callRead(name,args){
  readGuard();
  const coordinate={owner:t.owner,number:t.number},scope={projectId:t.projectId,pageSize:100};
  if(name==='gh_project_snapshot')check(eq(args,{...coordinate,limit:50}),'snapshot args');
  else if(name==='gh_project_item_list')check(eq(args,{...coordinate,pageSize:50,archive:'all'}),'complete item args');
  else if(name==='gh_project_field_list'||name==='gh_project_views_list')check(eq(args,coordinate),'catalog args');
  else if(name==='gh_project_workflow_list')check(eq(args,scope),'workflow args');
  else if(name==='gh_status_update_list'){
   const first=eq(args,scope);check(first||statusCursor&&eq(args,{...scope,cursor:statusCursor}),'status cursor not obtained from prior page');if(first)statusCursor=null;
  }else fail('read tool not allowlisted');
  const result=structuredClone(await readTool(name,structuredClone(args)));
  if(name==='gh_status_update_list'){
   const data=JSON.parse(result.content[0].text);
   if(data.hasNextPage===true){check(cursor(data.nextCursor)&&data.nextCursor!==statusCursor,'invalid repeated status cursor');statusCursor=data.nextCursor;}
   else statusCursor=null;
  }
  return result;
 }
 const mutation=viewCreateMutation(t),flags=Object.freeze(['-f','project='+t.projectId,'-f','title='+t.newName]);
 const backend=Object.freeze({
  gql:guardedGql,
  async gh(cmd,path,...extra){readGuard();validateSyntheticViewRest(cmd,path,extra);return structuredClone(await readRest(cmd,path));},
  async gqlWithApprovalDeadline(q,f,deadline){
   check(!attempted&&admitted&&q===mutation&&eq(f,flags),'exact admitted one-use view create only');
   assertApprovalDeadline(deadline);
   await prepareDispatch(q,f,deadline);
   receiptBytes(getReceipt,digests,dateKey);
   assertApprovalDeadline(deadline);time();
   // Async journal latency can itself exhaust the deadline. Once the await
   // returns, recheck receipt bytes and clocks, then directly read the same
   // owner-private fixture journal synchronously. No injected callback or
   // await may intervene between this final claim check and the primitive.
   check(await journal.state(intent)==='claimed','durable claim unavailable');
   receiptBytes(getReceipt,digests,dateKey);
   assertApprovalDeadline(deadline);time();
   check(claimNow(intent)==='claimed'&&!attempted,'durable claim or duplicate');attempted=true;
   const result=simulateDispatch(q,f);check(!result?.then,'synchronous fixture mutation required');return structuredClone(result);
  }
 });
 async function verifyQualificationScope(expected,fp){
  check(eq(expected,coords)&&hex(fp),'scope request mismatch');
  const proof=await signedObservation('qualification-scope',{coords,scopeFingerprint:fp},admissionKey);
  check(eq(proof,{fixedScope:coords,scopeFingerprint:fp,verified:true,qualificationOnly:true,productionExcluded:true}),'qualification evidence mismatch');return proof;
 }
 async function verifyViewCreateAdmission(request){
  check(request.operation===op&&request.projectId===t.projectId&&request.repositoryId===t.repositoryId&&request.auditSha256===auditSha256&&request.intentKey===intent&&['prepare','read','dispatch'].includes(request.stage),'admission request mismatch');
  receiptBytes(getReceipt,digests,dateKey);
  const expected={operation:op,projectId:t.projectId,repositoryId:t.repositoryId,auditSha256,intentKey:intent,sessionId:session,dateReceiptDigests:digests,productionExcluded:true,priorQuarantinePreserved:true,approvedScope:true};
  const proof=await signedObservation('view-admission',request,admissionKey);
  check(eq(proof,expected),'distinct view-specific admission observation unavailable');
  const digest=sha(bodyBytes(proof));if(preparedReceipt)check(preparedReceipt===digest,'view admission receipt drift');else preparedReceipt=digest;
  admitted=true;
  return {request,verified:true,productionExcluded:true,priorQuarantinePreserved:true,sessionId:session,continuationReceiptSha256:digest};
 }
 async function verifyIndependentViewOrder(request){
  check(request.operation===op&&request.projectId===t.projectId&&request.auditSha256===auditSha256&&request.defaultViewId===t.controlViewId,'UI scope mismatch');
  const proof=await signedObservation('ui-view-order',request,uiKey);
  check(eq(proof,{verified:true,projectId:t.projectId,auditSha256,order:request.order,defaultViewId:t.controlViewId}),'independently observed UI order mismatch');
  return proof;
 }
 // Only the actual signed owner action is externally returned. No direct
 // plan, mutation backend or writer capability is exposed.
 const prepared=await prepareAuditedViewCreateHost({target:t,backend,callRead,auditFile,auditSha256,journal,verifyQualificationScope,verifyViewCreateAdmission,verifyIndependentViewOrder,now:wallNow,monotonicNow,delay:async()=>{}});
 const action=createExclusiveViewCreateOwnerAction({...approvalConfig,...prepared});
 return Object.freeze({action,counts:()=>Object.freeze({reads,proofCount,attempted}),scope:Object.freeze({synthetic:true,project,operation:op})});
}
