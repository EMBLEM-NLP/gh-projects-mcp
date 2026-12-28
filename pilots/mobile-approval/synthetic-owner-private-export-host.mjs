// Isolated source-only owner approval + actual guarded export + synthetic
// dirfd artifact integration. Fixed fabricated target only. No HTTP route.
import {createHash,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {realpathSync,lstatSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {createFixedPrivateExport,PRIVATE_EXPORT_IDENTITY} from './fixed-private-export.mjs';
import {projectQuery,pageQuery} from '../../lib/project-export-core.mjs';
import {openCanaryJournal} from './canary-journal.mjs';
import {mintApprovalDeadline,assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
const deny=r=>{throw Error('Synthetic owner export refused: '+r)};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
function canon(x){if(x===null||typeof x==='string'||typeof x==='boolean'||typeof x==='number'&&Number.isSafeInteger(x))return JSON.stringify(x);if(Array.isArray(x))return '['+x.map(canon).join(',')+']';if(obj(x))return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}';deny('noncanonical JSON')}
const eq=(a,b)=>canon(a)===canon(b),hash=x=>createHash('sha256').update(typeof x==='string'||Buffer.isBuffer(x)?x:canon(x)).digest('hex'),sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const target=Object.freeze({principal:'fixture-owner',audience:'private-export-fixture',projectId:'PVT_SYNTHETIC_EXPORT_FIXTURE',owner:'SYNTHETIC_EXPORT_FIXTURE',number:9001,visibility:'PRIVATE',repositories:Object.freeze(['SYNTHETIC_EXPORT_FIXTURE/disposable']),archives:Object.freeze(['all']),statusField:'Status'});
const input=Object.freeze({owner:target.owner,number:target.number,archive:'all',pageSize:1,format:'json',statusField:'Status'});
const op='gh_project_export',origin='https://fixture.invalid',rpID='fixture.invalid',ctx=Object.freeze({principal:target.principal,audience:target.audience});
const counts=Object.freeze({fields:1,views:1,statusUpdates:0,items:1});
const queryAllowed=new Set([PRIVATE_EXPORT_IDENTITY,projectQuery,...Object.keys(counts).map(k=>pageQuery(k,'all'))]);
const worker=fileURLToPath(new URL('./synthetic-owner-export-dirfd-worker.py',import.meta.url));
const freeze=v=>{if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v)}return v;};
function fixedClock(now,mono){const checked=f=>{const t=f();if(!Number.isSafeInteger(t)||t<0)deny('clock invalid');return t};let w=checked(now),m=checked(mono),aw=w,am=m,invalid=false;return()=>{if(invalid)deny('clock invalidated');try{const nw=checked(now),nm=checked(mono);if(nw<w||nm<m)deny('clock rollback');const p=aw+nm-am;if(!Number.isSafeInteger(p))deny('clock overflow');w=nw;m=nm;if(nw>p){aw=nw;am=nm;return nw}return p}catch(e){invalid=true;throw e}}}
function localPath(path){return typeof path==='string'&&isAbsolute(path)&&realpathSync(path)===path;}
function validateDir(path){if(!localPath(path))deny('canonical path');const s=lstatSync(path);if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid()||(s.mode&0o777)!==0o700)deny('owner-only directory');return [s.dev,s.ino]}
// The opaque deadline remains host-only. Only a decreasing time allowance
// derived from it is sent to the fixed synthetic child over stdin. A real-time
// wall ceiling also accounts for process startup before child monotonic clock.
function runWorker(python,config,onClaim,check,remaining){
 check();let stop=Math.floor(performance.now())+Math.min(120000,Math.floor(remaining()));
 function lease(){
  check();const budgetMs=Math.min(120000,Math.floor(remaining()),Math.floor(stop-performance.now()));
  if(!Number.isSafeInteger(budgetMs)||budgetMs<=0)deny('worker deadline');
  const issuedWallMs=Date.now(),deadlineWallMs=issuedWallMs+budgetMs;
  if(!Number.isSafeInteger(deadlineWallMs))deny('worker deadline overflow');
  stop=Math.min(stop,performance.now()+budgetMs);
  return {issuedWallMs,deadlineWallMs,budgetMs};
 }
 const initialLease=lease();
 return new Promise((resolve,reject)=>{
  let ended=false,claimed=false,final=null,buf='',size=0,timer,watch;
  const p=spawn(python,['-B',worker],{stdio:['pipe','pipe','ignore'],shell:false,env:{PATH:'/usr/bin:/bin',LANG:'C.UTF-8'}});
  function arm(){clearTimeout(timer);timer=setTimeout(fail,Math.max(0,Math.floor(stop-performance.now())))}
  function fail(){if(ended)return;ended=true;clearTimeout(timer);clearInterval(watch);p.kill('SIGKILL');reject(Error('Synthetic export worker refused'))}
  arm();
  if(config.mode!=='inspect')watch=setInterval(()=>{try{check();if(performance.now()>=stop)deny('worker deadline')}catch{fail()}},25);
  p.on('error',fail);p.stdin.on('error',fail);
  p.stdout.on('data',chunk=>{
   if(ended)return;size+=chunk.length;if(size>65536){fail();return}buf+=chunk.toString('utf8');
   for(let i;(i=buf.indexOf('\n'))>=0;){const line=buf.slice(0,i);buf=buf.slice(i+1);let msg;try{msg=JSON.parse(line);check();if(performance.now()>=stop)deny('worker deadline')}catch{fail();return}
    if(msg?.state==='CLAIMED'&&config.mode==='persist'&&!claimed&&!final&&Object.keys(msg).length===1){claimed=true;
     Promise.resolve().then(onClaim).then(payload=>{if(ended)return;check();if(!Buffer.isBuffer(payload)||payload.length>524288)deny('payload limit');const nextLease=lease();arm();p.stdin.end(JSON.stringify({payload:payload.toString('base64'),lease:nextLease})+'\n')}).catch(fail);
    }else if(!final&&(config.mode==='inspect'&&msg?.state==='INSPECTED'||config.mode==='persist'&&claimed&&msg?.state==='VERIFIED'||config.mode==='verify'&&msg?.state==='VERIFIED'))final=msg;
    else{fail();return}
   }
  });
  p.on('close',code=>{if(ended)return;ended=true;clearTimeout(timer);clearInterval(watch);try{check();if(performance.now()>=stop||code!==0||buf!==''||!final)throw Error();resolve(final)}catch{reject(Error('Synthetic export worker refused'))}});
  try{check();p.stdin.write(JSON.stringify({...config,syntheticOnly:true,lease:initialLease})+'\n');if(config.mode!=='persist')p.stdin.end()}catch{fail()}
 });
}
export async function createSyntheticOwnerPrivateExportHost({syntheticOnly,privateDirectory,journalDirectory,pythonExecutable,getCredential,commitCounter,authenticateOperator,readIndependent,verifyAudit,verifyDestination,backend,expectedProjectionSha,baselineDigest,auditId,auditExpiresAt,fixtureWorkerDelay,now=Date.now,monotonicNow=()=>Math.floor(performance.now())}={}){
 if(syntheticOnly!==true||![getCredential,commitCounter,authenticateOperator,readIndependent,verifyAudit,verifyDestination,backend?.gql].every(f=>typeof f==='function')||![expectedProjectionSha,baselineDigest,auditId].every(sha)||!Number.isSafeInteger(auditExpiresAt)||!localPath(pythonExecutable))deny('explicit synthetic host required');
 if(fixtureWorkerDelay!==undefined&&(!obj(fixtureWorkerDelay)||!eq(Object.keys(fixtureWorkerDelay).sort(),['ms','stage'])||!['after_payload','before_artifact','before_receipt_write','before_verify','after_verify'].includes(fixtureWorkerDelay.stage)||!Number.isSafeInteger(fixtureWorkerDelay.ms)||fixtureWorkerDelay.ms<1||fixtureWorkerDelay.ms>1000))deny('fixture delay');
 const delay=fixtureWorkerDelay?Object.freeze({...fixtureWorkerDelay}):undefined;
 const destID=validateDir(privateDirectory),journalID=validateDir(journalDirectory);
 if(eq(destID,journalID)||privateDirectory.startsWith(journalDirectory+'/')||journalDirectory.startsWith(privateDirectory+'/'))deny('separate synthetic journal');
 const clock=fixedClock(now,monotonicNow);let closed=false,busy=false,consumed=false,activeDeadline=null,activeRealStop=null,journalFileID=null,claimOwned=false;
 const journalFile=join(journalDirectory,'canary-intents.sqlite');
 const fileIdentity=()=>{const s=lstatSync(journalFile);if(!s.isFile()||s.isSymbolicLink()||s.uid!==process.getuid()||s.nlink!==1||(s.mode&0o777)!==0o600)deny('journal identity');return [s.dev,s.ino]};
 const storage=()=>{if(closed||!eq(validateDir(privateDirectory),destID)||!eq(validateDir(journalDirectory),journalID)||journalFileID&&!eq(fileIdentity(),journalFileID))deny('directory or journal changed')};
 const check=(margin=0)=>{const t=clock();if(auditExpiresAt-t<=margin||auditExpiresAt-t>1200000)deny('audit expired');if(activeDeadline){assertApprovalDeadline(activeDeadline);activeRealStop=Math.min(activeRealStop,performance.now()+activeDeadline.expiresAt-clock());if(!Number.isFinite(activeRealStop)||performance.now()>=activeRealStop)deny('original real-time approval deadline')}storage()};
 check(299999);
 const remaining=()=>{const t=clock();if(claimOwned&&stateSync()!=='claimed')deny('claim invalidated');return Math.min(auditExpiresAt-t,activeDeadline?activeDeadline.expiresAt-t:Infinity,activeRealStop===null?Infinity:activeRealStop-performance.now())};
 const inspect=async()=>{const r=await runWorker(pythonExecutable,{mode:'inspect',path:privateDirectory},null,()=>check(),remaining);if(!sha(r.destination)||!eq(Object.keys(r).sort(),['destination','state']))deny('destination identity');return r.destination};
 const destination=await inspect();
 // Exact fixture schema and append-only transitions. A BEFORE INSERT duplicate
 // key or rowid collision guard catches INSERT OR REPLACE even with recursive_triggers disabled.
 const guards=[
  {name:'intents_claim_insert',sql:"CREATE TRIGGER intents_claim_insert BEFORE INSERT ON intents WHEN EXISTS(SELECT 1 FROM intents WHERE key=NEW.key OR rowid=NEW.rowid) OR NEW.state!='claimed' OR NEW.finished_at IS NOT NULL OR typeof(NEW.key)!='text' OR length(NEW.key)!=64 OR typeof(NEW.claimed_at)!='integer' OR NEW.claimed_at<0 BEGIN SELECT RAISE(ABORT,'immutable claim'); END"},
  {name:'intents_no_delete',sql:"CREATE TRIGGER intents_no_delete BEFORE DELETE ON intents BEGIN SELECT RAISE(ABORT,'immutable claim'); END"},
  {name:'intents_terminal_only',sql:"CREATE TRIGGER intents_terminal_only BEFORE UPDATE ON intents WHEN OLD.state!='claimed' OR NEW.state NOT IN ('verified','uncertain') OR NEW.key!=OLD.key OR NEW.rowid!=OLD.rowid OR NEW.claimed_at!=OLD.claimed_at OR OLD.finished_at IS NOT NULL OR typeof(NEW.finished_at)!='integer' OR NEW.finished_at<OLD.claimed_at BEGIN SELECT RAISE(ABORT,'immutable claim transition'); END"}
 ];
 function exactSchema(db){const rows=db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY name').all();if(rows.length!==2+guards.length||!rows.some(r=>r.type==='index'&&r.name==='sqlite_autoindex_intents_1'&&r.tbl_name==='intents'&&r.sql===null)||!rows.some(r=>r.type==='table'&&r.name==='intents'&&r.tbl_name==='intents'&&r.sql==="CREATE TABLE intents (key TEXT PRIMARY KEY, state TEXT NOT NULL CHECK(state IN ('claimed','verified','uncertain')), claimed_at INTEGER NOT NULL, finished_at INTEGER)")||!guards.every(g=>rows.some(r=>r.type==='trigger'&&r.name===g.name&&r.tbl_name==='intents'&&r.sql===g.sql)))deny('exact journal schema required')}
 // Refuse a preexisting weak or triggered same-name table before opening the
 // writable journal, including separately prepared destinations sharing it.
 let present=false;try{lstatSync(journalFile);present=true;}catch(e){if(e.code!=='ENOENT')throw e}
 if(present){journalFileID=fileIdentity();const existing=new DatabaseSync(journalFile,{readOnly:true});try{storage();exactSchema(existing);storage()}finally{existing.close()}}
 const journal=openCanaryJournal(journalDirectory);const openedFileID=fileIdentity();if(journalFileID&&!eq(journalFileID,openedFileID)){journal.close();deny('journal identity changed')}journalFileID=openedFileID;let stateProbe;
 try{
  // Initialize only the newly created synthetic journal. Existing unguarded
  // or mismatched history is refused, never upgraded/replaced automatically.
  if(!present){const init=new DatabaseSync(journalFile);try{storage();init.exec('BEGIN IMMEDIATE;'+guards.map(g=>g.sql+';').join('')+'COMMIT;');exactSchema(init);storage()}finally{init.close()}}
  stateProbe=new DatabaseSync(journalFile,{readOnly:true});storage();exactSchema(stateProbe)
 }catch(e){stateProbe?.close();journal.close();throw e}
 const stateQuery=stateProbe.prepare('SELECT state FROM intents WHERE key=?');
 const scope=freeze({operation:op,target,input,ownerOnly:true,syntheticOnly:true,destination:{path:privateDirectory,digest:destination},artifact:'projection.json',projectionSha:expectedProjectionSha,counts,baselineDigest,auditId,auditExpiresAt,journalFingerprint:hash({path:journalDirectory,dir:journalID,file:journalFileID})});
 const fingerprint=hash(scope),intentKey=hash(['synthetic-owner-export-intent-v1',target.projectId,input]);
 const stateSync=()=>{storage();exactSchema(stateProbe);const state=stateQuery.get(intentKey)?.state??null;storage();exactSchema(stateProbe);return state};
 const sameOwner=async session=>{const r=await authenticateOperator(session);check();if(!eq(r,ctx))deny('owner authentication')};
 async function evidence(){
  check();if(await inspect()!==destination)deny('destination changed');
  const v=await verifyDestination({scope,fingerprint});check();
  if(!eq(v,{verified:true,syntheticOnly:true,scopeFingerprint:fingerprint,destination,canonicalPath:privateDirectory,ownerOnly:true,aclVerified:true,localVolume:true,nonSync:true}))deny('synthetic destination proof differs');
  if(await inspect()!==destination)deny('destination changed');
  const a=await verifyAudit({scope,fingerprint});check();if(!eq(a,{verified:true,syntheticOnly:true,scopeFingerprint:fingerprint,auditId,auditExpiresAt,productionExcluded:true,noExternalReceivers:true,quarantinePreserved:true,readGrantVerified:true}))deny('synthetic audit differs');
  const first=await readIndependent(),second=await readIndependent();check();
  if(!eq(first,second)||!obj(first)||first.syntheticOnly!==true||first.complete!==true||first.privateOwnerOnly!==true||first.projectId!==target.projectId||first.owner!==target.owner||first.number!==target.number||!eq(first.repositories,target.repositories)||!eq(first.counts,counts)||first.projectionSha!==expectedProjectionSha||hash(first)!==baselineDigest)deny('exact independent inventory differs');
  return first;
 }
 const pending=new Map(),realDeadlines=new WeakMap();
 const sessionCapability=Object.freeze({});
 let nativeClaim=false;
 const boundedBackend={async gql(q,...flags){check();if(!nativeClaim||!activeDeadline||!queryAllowed.has(q)||stateSync()!=='claimed')deny('read outside exact claimed scope');check();if(closed||!nativeClaim||stateSync()!=='claimed')deny('claim invalidated');return backend.gql(q,...flags)}};
 const guarded=createFixedPrivateExport({target,backend:boundedBackend,authenticate:async s=>s===sessionCapability?ctx:null,authorizeScope:async()=>{await evidence();if(!nativeClaim||stateSync()!=='claimed')deny('claim unavailable');return{allowed:true,projectId:target.projectId,audience:ctx.audience,privateOwnerOnly:true}},maxRows:99,maxPages:20,maxOutputBytes:524288,maxResponseBytes:262144,maxDurationMs:30000});
 try{await evidence();if(stateSync()!==null)deny('durable intent already consumed')}catch(e){stateProbe.close();journal.close();throw e}
 const close=()=>{if(busy)deny('export in flight');if(!closed){closed=true;pending.clear();stateProbe.close();journal.close()}};
 return Object.freeze({intentKey,async status(){return stateSync()},close,
  async request(session){await sameOwner(session);check(299999);if(consumed||pending.size||stateSync()!==null)deny('review unavailable');if(consumed||pending.size)deny('review unavailable');consumed=true;await evidence();const credential=await getCredential(ctx);check();if(!credential?.id)deny('credential unavailable');const expiresAt=clock()+180000,realStop=performance.now()+180000,id=randomUUID(),digest=hash({id,fingerprint,intentKey,expiresAt,credentialId:credential.id});const options=await generateAuthenticationOptions({rpID,challenge:Buffer.from(digest,'hex'),allowCredentials:[{id:credential.id,transports:credential.transports}],userVerification:'required',timeout:180000});check();if(options.challenge!==Buffer.from(digest,'hex').toString('base64url')||clock()>=expiresAt||performance.now()>=realStop)deny('challenge expired');const review=freeze({id,digest,expiresAt,options:structuredClone(options),display:scope});pending.set(id,review);realDeadlines.set(review,realStop);return structuredClone(review)},
  async decide(session,id,{decision,assertion}={}){await sameOwner(session);const r=pending.get(id);if(!r||!['approve','deny'].includes(decision))deny('unknown decision');pending.delete(id);check();if(clock()>=r.expiresAt)deny('expired');if(decision==='deny')return {status:'denied',retryAllowed:false};
   busy=true;let claimed=false,result='uncertain';
   try{const deadline=mintApprovalDeadline(r.expiresAt,clock);activeDeadline=deadline;activeRealStop=realDeadlines.get(r);const within=()=>{check();assertApprovalDeadline(deadline);storage();if(claimOwned&&stateSync()!=='claimed')deny('claim invalidated')};within();const cred=await getCredential(ctx);check();if(!cred||assertion?.id!==cred.id||r.options.allowCredentials?.length!==1||r.options.allowCredentials[0].id!==cred.id)deny('credential changed');const signed=await verifyAuthenticationResponse({response:assertion,expectedChallenge:r.options.challenge,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true,credential:{id:cred.id,publicKey:cred.publicKey,counter:cred.counter,transports:cred.transports}});check();if(signed?.verified!==true||signed.authenticationInfo?.userVerified!==true||!Number.isSafeInteger(signed.authenticationInfo.newCounter)||signed.authenticationInfo.newCounter<0||await commitCounter(ctx,cred.id,cred.counter,signed.authenticationInfo.newCounter)!==true)deny('signed decision not verified');
    within();await evidence();within();if(stateSync()!==null)deny('intent consumed');if(await journal.claim(intentKey)!==true)deny('intent consumed');claimed=true;claimOwned=true;within();
    if(stateSync()!=='claimed')deny('claim invalidated');nativeClaim=true;
    const response=await runWorker(pythonExecutable,{mode:'persist',path:privateDirectory,destination,sha256:expectedProjectionSha,...(delay&&['after_payload','before_artifact','before_receipt_write'].includes(delay.stage)?{fixtureDelay:delay}:{})},async()=>{
      within();if(stateSync()!=='claimed')deny('claim drift');await evidence();within();if(stateSync()!=='claimed')deny('claim drift');
      const proof=await guarded(sessionCapability,input);within();if(proof?.ok!==true||proof.status!=='COMPLETE'||proof.format!=='json'||proof.projectionOnly!==true||typeof proof.content!=='string')deny('native export refused');
      const bytes=Buffer.from(proof.content);if(hash(bytes)!==expectedProjectionSha||bytes.length>524288)deny('projection changed');
      await evidence();within();if(stateSync()!=='claimed')deny('claim drift');return bytes;
    },within,remaining);
    nativeClaim=false;within();if(response.receipt?.sha256!==expectedProjectionSha||response.receipt?.destination!==destination||!eq(response.receipt?.counts,counts))deny('receipt mismatch');
    const verified=await runWorker(pythonExecutable,{mode:'verify',path:privateDirectory,receipt:response.receipt,...(delay&&['before_verify','after_verify'].includes(delay.stage)?{fixtureDelay:delay}:{})},null,within,remaining);within();await evidence();within();
    within();if(verified.state!=='VERIFIED'||stateSync()!=='claimed')deny('receipt or claim drift');
    // The final independent reads can invalidate the earlier worker receipt.
    // Reopen against the original identities and bytes before journal success.
    const finalRead=await runWorker(pythonExecutable,{mode:'verify',path:privateDirectory,receipt:response.receipt},null,within,remaining);
    within();if(finalRead.state!=='VERIFIED'||stateSync()!=='claimed')deny('final receipt or claim drift');
    result='verified';
   }catch{}finally{nativeClaim=false;}
   if(claimed){try{if(result==='verified'){check();if(stateSync()!=='claimed')result='uncertain'}if(stateSync()!=='claimed'||await journal.finish(intentKey,result)!==true||stateSync()!==result)result='uncertain'}catch{result='uncertain';try{if(stateSync()==='claimed')await journal.finish(intentKey,'uncertain')}catch{}}}
   activeDeadline=null;activeRealStop=null;claimOwned=false;busy=false;
   return {status:result,retryAllowed:false,syntheticOnly:true};
  }
 })
}
export const SYNTHETIC_OWNER_EXPORT_TARGET=target;
export const SYNTHETIC_OWNER_EXPORT_INPUT=input;
