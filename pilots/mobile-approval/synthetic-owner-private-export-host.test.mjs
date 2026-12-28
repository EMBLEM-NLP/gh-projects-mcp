import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomBytes,sign} from 'node:crypto';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {spawn,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,mkdirSync,realpathSync,readFileSync,writeFileSync,existsSync,rmSync,renameSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSyntheticOwnerPrivateExportHost,SYNTHETIC_OWNER_EXPORT_TARGET as target,SYNTHETIC_OWNER_EXPORT_INPUT as input} from './synthetic-owner-private-export-host.mjs';
import {projectQuery,pageQuery} from '../../lib/project-export-core.mjs';
import {PRIVATE_EXPORT_IDENTITY} from './fixed-private-export.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex'),digest=x=>createHash('sha256').update(x).digest();
const canon=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(canon).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canon(x[k])).join(',')+'}';
const actor={principal:target.principal,audience:target.audience},counts={fields:1,views:1,statusUpdates:0,items:1},auditId='a'.repeat(64);
const p={id:target.projectId,number:target.number,title:'Synthetic owner export',url:'https://github.com/orgs/'+target.owner+'/projects/9001',closed:false,updatedAt:'2026-01-01T00:00:00Z'};
const rows={fields:[{id:'SYNTH_FIELD_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,__typename:'ProjectV2SingleSelectField',options:[{id:'SYNTH_TODO',name:'Todo'}]}],views:[{id:'SYNTH_VIEW',number:1,name:'Synthetic table',layout:'TABLE_LAYOUT',filter:''}],statusUpdates:[],items:[{id:'SYNTH_ITEM',type:'DRAFT_ISSUE',isArchived:false,content:{__typename:'DraftIssue',id:'SYNTH_DRAFT',title:'Synthetic only'},status:{optionId:'SYNTH_TODO',name:'Todo'}}]};
const col=nodes=>({totalCount:nodes.length,complete:true,nodes});
const bytes=Buffer.from(JSON.stringify({project:{...p,owner:target.owner},scope:{archive:'all',statusField:'Status',statusAvailable:true,unavailableContent:0},...Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,col(v)]))})),expectedProjectionSha=hash(bytes);
async function fixture(t,observe=()=>{}){
 const temp=realpathSync(mkdtempSync(join(tmpdir(),'synthetic-owner-export-'))),privateDirectory=join(temp,'dest'),journalDirectory=join(temp,'journal');
 mkdirSync(privateDirectory,{mode:0o700});mkdirSync(journalDirectory,{mode:0o700});const slot=join(privateDirectory,'synthetic-dirfd-export'),slots=[slot];
 let wall=1000,mono=0,counter=0,calls=0,mode='ok',payloadAdvanced=false;
 const hosts=[];t.after(()=>{for(const h of hosts)try{h.close()}catch{}rmSync(temp,{recursive:true,force:true})});
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url'),publicKey=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
 const snap={syntheticOnly:true,complete:true,privateOwnerOnly:true,projectId:target.projectId,owner:target.owner,number:target.number,repositories:target.repositories,counts,projectionSha:expectedProjectionSha,controls:{workflows:[],unchanged:true}};
 const now=()=>{if(mode==='clockRevocation'&&existsSync(join(journalDirectory,'canary-intents.sqlite'))){const db=new DatabaseSync(join(journalDirectory,'canary-intents.sqlite'));try{db.prepare("UPDATE intents SET state='uncertain',finished_at=claimed_at WHERE state='claimed'").run()}finally{db.close()}}return wall};
 const config={syntheticOnly:true,privateDirectory,journalDirectory,pythonExecutable:realpathSync('/usr/bin/python3'),expectedProjectionSha,baselineDigest:hash(canon(snap)),auditId,auditExpiresAt:601000,now,monotonicNow:()=>mono,
 authenticateOperator:async s=>s==='owner'?actor:null,getCredential:async()=>({id,publicKey,counter}),commitCounter:async(_ctx,k,old,next)=>{if(mode==='counter'||k!==id||old!==counter)return false;counter=next;return true},
 verifyDestination:async({scope,fingerprint})=>({verified:true,syntheticOnly:true,scopeFingerprint:fingerprint,destination:scope.destination.digest,canonicalPath:scope.destination.path,ownerOnly:true,aclVerified:mode!=='acl',localVolume:true,nonSync:mode!=='sync'}),
 verifyAudit:async({fingerprint})=>({verified:mode!=='audit',syntheticOnly:true,scopeFingerprint:fingerprint,auditId,auditExpiresAt:601000,productionExcluded:true,noExternalReceivers:true,quarantinePreserved:true,readGrantVerified:true}),
 readIndependent:async()=>{const current=structuredClone(snap);observe(current,slot);if(mode==='latePayload'&&calls===7&&!payloadAdvanced){payloadAdvanced=true;wall+=179600;mono+=179600;}return {...current,...(mode==='drift'||mode==='afterDrift'&&calls===7?{controls:{changed:true}}:{})}},
 backend:{async gql(q,...flags){
   calls++;if(mode==='replacementAttempt'&&calls===1){const db=new DatabaseSync(join(journalDirectory,'canary-intents.sqlite'));try{db.exec('PRAGMA recursive_triggers=OFF');const before=db.prepare("SELECT rowid,* FROM intents").get();assert.throws(()=>db.exec("INSERT OR REPLACE INTO intents(rowid,key,state,claimed_at,finished_at) SELECT rowid,CASE WHEN substr(key,1,1)='0' THEN '1'||substr(key,2) ELSE '0'||substr(key,2) END,'claimed',claimed_at,NULL FROM intents"),/immutable claim/);assert.throws(()=>db.exec("UPDATE OR REPLACE intents SET rowid=rowid+100,state='uncertain',finished_at=claimed_at"),/immutable claim transition/);assert.deepEqual(db.prepare("SELECT rowid,* FROM intents").get(),before);assert.throws(()=>db.exec("INSERT OR REPLACE INTO intents SELECT key,'claimed',claimed_at,NULL FROM intents"),/immutable claim/);}finally{db.close()}}if(mode==='lateRead'&&calls===1){wall+=180001;mono+=180001}assert.match(q,/^query /);assert.doesNotMatch(q,/mutation/i);
   assert(slots.some(s=>existsSync(join(s,'claim.json'))),'exclusive local claim precedes native read');
   if(mode==='backend')throw Error('synthetic backend');
   if(q===PRIVATE_EXPORT_IDENTITY||q===projectQuery)return {data:{repositoryOwner:{login:target.owner,projectV2:{...p,...(q===PRIVATE_EXPORT_IDENTITY?{public:false}:{})}}}};
   const kind=Object.keys(rows).find(k=>q===pageQuery(k,input.archive));assert(kind);assert(flags.includes('-F'));const data=structuredClone(rows[kind]);if(mode==='changed'&&kind==='items')data[0].content.title='Changed';
   return {data:{node:{id:p.id,updatedAt:p.updatedAt,[kind]:{totalCount:data.length,nodes:data,pageInfo:{hasNextPage:false,endCursor:null}}}}};
 }}
 };
 const make=async(overrides={})=>{const host=await createSyntheticOwnerPrivateExportHost({...config,...overrides});hosts.push(host);return host};
 const signed=(r,{badOrigin=false,uv=true,forged=false}={})=>{const client=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:r.options.challenge,origin:badOrigin?'https://other.invalid':'https://fixture.invalid',crossOrigin:false}));const c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([digest('fixture.invalid'),Buffer.from([uv?5:1]),c]);return{id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:client.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:(forged?Buffer.alloc(64):sign('sha256',Buffer.concat([auth,digest(client)]),key.privateKey)).toString('base64url')}}};
 return {make,signed,slot,privateDirectory,journalDirectory,temp,addDestination:()=>{const path=join(temp,'dest2');mkdirSync(path,{mode:0o700});slots.push(join(path,'synthetic-dirfd-export'));return path;},calls:()=>calls,mode:x=>mode=x,advance:x=>{wall+=x;mono+=x}};
}
test('actual WebAuthn verify, persistent claim, guarded native projection and dirfd independent readback',async t=>{
 const f=await fixture(t),h=await f.make(),r=await h.request('owner');assert.equal(r.display.operation,'gh_project_export');assert.equal(r.display.projectionSha,expectedProjectionSha);assert.equal(f.calls(),0);assert(!existsSync(f.slot));
 const result=await h.decide('owner',r.id,{decision:'approve',assertion:f.signed(r)});assert.deepEqual(result,{status:'verified',retryAllowed:false,syntheticOnly:true});assert.equal(f.calls(),7);assert.equal(await h.status(),'verified');assert.deepEqual(readFileSync(join(f.slot,'projection.json')),bytes);
 await assert.rejects(h.request('owner'));await assert.rejects(h.decide('owner',r.id,{decision:'approve',assertion:f.signed(r)}));h.close();await assert.rejects(f.make(),/durable intent/);assert.equal(f.calls(),7)
});
test('denial consumes review, no claim or native reads',async t=>{const f=await fixture(t),h=await f.make(),r=await h.request('owner');assert.equal((await h.decide('owner',r.id,{decision:'deny'})).status,'denied');assert.equal(f.calls(),0);assert.equal(await h.status(),null);assert(!existsSync(f.slot));await assert.rejects(h.request('owner'))});
for(const [mode,signature] of [['forged',{forged:true}],['origin',{badOrigin:true}],['uv',{uv:false}],['counter',{}],['acl',{}],['sync',{}],['audit',{}],['drift',{}]])test(mode+' refused before native dispatch',async t=>{const f=await fixture(t),h=await f.make(),r=await h.request('owner');f.mode(mode);const result=await h.decide('owner',r.id,{decision:'approve',assertion:f.signed(r,signature)});assert.equal(result.status,'uncertain');assert.equal(f.calls(),0);assert(!existsSync(f.slot));await assert.rejects(h.request('owner'))});
for(const mode of ['backend','changed','afterDrift'])test(mode+' retains uncertain claim, no artifact/no retry',async t=>{const f=await fixture(t),h=await f.make(),r=await h.request('owner');f.mode(mode);const result=await h.decide('owner',r.id,{decision:'approve',assertion:f.signed(r)});assert.equal(result.status,'uncertain');assert.equal(await h.status(),'uncertain');assert(existsSync(join(f.slot,'claim.json')));assert(!existsSync(join(f.slot,'projection.json')));await assert.rejects(h.request('owner'))});
test('wrong account and expiry never dispatch',async t=>{const f=await fixture(t),h=await f.make();await assert.rejects(h.request('other'));const r=await h.request('owner');f.advance(180000);await assert.rejects(h.decide('owner',r.id,{decision:'approve',assertion:f.signed(r)}),/expired/);assert.equal(f.calls(),0)});
test('destination pathname replacement denied',async t=>{const f=await fixture(t),h=await f.make(),r=await h.request('owner');renameSync(f.privateDirectory,join(f.temp,'old'));mkdirSync(f.privateDirectory,{mode:0o700});await assert.rejects(h.decide('owner',r.id,{decision:'approve',assertion:f.signed(r)}));assert.equal(f.calls(),0);assert(!existsSync(f.slot))});
test('simultaneous request and decision only one signed dispatch',async t=>{const f=await fixture(t),h=await f.make();const rr=await Promise.allSettled([h.request('owner'),h.request('owner')]);assert.equal(rr.filter(x=>x.status==='fulfilled').length,1);const r=rr.find(x=>x.status==='fulfilled').value,assertion=f.signed(r);const out=await Promise.allSettled([h.decide('owner',r.id,{decision:'approve',assertion}),h.decide('owner',r.id,{decision:'approve',assertion})]);assert.equal(out.filter(x=>x.status==='fulfilled'&&x.value.status==='verified').length,1);assert.equal(f.calls(),7)});

test('claim revoked synchronously during trusted clock callback cannot dispatch',async t=>{const f=await fixture(t),h=await f.make(),r=await h.request('owner');f.mode('clockRevocation');const result=await h.decide('owner',r.id,{decision:'approve',assertion:f.signed(r)});assert.equal(result.status,'uncertain');assert.equal(await h.status(),'uncertain');assert.equal(f.calls(),0);assert(!existsSync(join(f.slot,'projection.json')))});
test('approval deadline expires after first fake native read; no second query, artifact or retry',async t=>{const f=await fixture(t),h=await f.make(),r=await h.request('owner');f.mode('lateRead');const result=await h.decide('owner',r.id,{decision:'approve',assertion:f.signed(r)});assert.equal(result.status,'uncertain');assert.equal(await h.status(),'uncertain');assert.equal(f.calls(),1);assert(!existsSync(join(f.slot,'projection.json')));await assert.rejects(h.request('owner'))});

for(const stage of ['after_payload','before_artifact','before_receipt_write'])test('parent deadline and child lease stop late '+stage+', no new verified receipt',async t=>{
 const f=await fixture(t),h=await f.make({fixtureWorkerDelay:{stage,ms:700}}),r=await h.request('owner');
 f.mode('latePayload');const result=await h.decide('owner',r.id,{decision:'approve',assertion:f.signed(r)});
 assert.equal(result.status,'uncertain');assert.equal(await h.status(),'uncertain');assert.equal(f.calls(),7);
 assert(existsSync(join(f.slot,'claim.json')));
 if(stage!=='before_receipt_write')assert(!existsSync(join(f.slot,'projection.json')));
 assert(!existsSync(join(f.slot,'complete.json')));await assert.rejects(h.request('owner'));
});
for(const kind of ['weak','trigger'])test('refuse preexisting '+kind+' journal schema before claim, no artifact',async t=>{
 const f=await fixture(t),path=join(f.journalDirectory,'canary-intents.sqlite');
 if(kind==='weak'){const db=new DatabaseSync(path);db.exec("CREATE TABLE intents (key TEXT, state TEXT, claimed_at INTEGER, finished_at INTEGER)");db.close();chmodSync(path,0o600)}
 else{const h=await f.make();h.close();const db=new DatabaseSync(path);db.exec("CREATE TRIGGER bad AFTER INSERT ON intents BEGIN SELECT 1; END");db.close()}
 await assert.rejects(f.make(),/exact journal schema/);assert.equal(f.calls(),0);assert(!existsSync(f.slot));
});
test('schema altered after prepare refuses status and dispatch',async t=>{
 const f=await fixture(t),h=await f.make(),r=await h.request('owner');
 const db=new DatabaseSync(join(f.journalDirectory,'canary-intents.sqlite'));db.exec("CREATE TRIGGER bad AFTER INSERT ON intents BEGIN SELECT 1; END");db.close();
 await assert.rejects(h.status(),/exact journal schema/);
 const result=await h.decide('owner',r.id,{decision:'approve',assertion:f.signed(r)});assert.equal(result.status,'uncertain');assert.equal(f.calls(),0);assert(!existsSync(f.slot));
});
test('two independently prepared destinations share one exact durable claim',async t=>{
 const f=await fixture(t),other=f.addDestination();
 // Both independently signed approvals may proceed to the real SQLite claim;
 // a shared counter cannot mask the one-claim race in this fixture.
 const a=await f.make({commitCounter:async()=>true}),b=await f.make({privateDirectory:other,commitCounter:async()=>true});
 const ra=await a.request('owner'),rb=await b.request('owner');
 const outcomes=await Promise.all([a.decide('owner',ra.id,{decision:'approve',assertion:f.signed(ra)}),b.decide('owner',rb.id,{decision:'approve',assertion:f.signed(rb)})]);
 assert.equal(outcomes.filter(r=>r.status==='verified').length,1);assert.equal(f.calls(),7);
 assert.equal([f.slot,join(other,'synthetic-dirfd-export')].filter(s=>existsSync(join(s,'projection.json'))).length,1);
});
const workerPath=fileURLToPath(new URL('./synthetic-owner-export-dirfd-worker.py',import.meta.url)),python=realpathSync('/usr/bin/python3');
function lease(ms){const issuedWallMs=Date.now();return {issuedWallMs,deadlineWallMs:issuedWallMs+ms,budgetMs:ms}}
function inspectWorker(path){const r=spawnSync(python,['-B',workerPath],{input:JSON.stringify({mode:'inspect',syntheticOnly:true,path,lease:lease(3000)})+'\n',encoding:'utf8',timeout:4000});assert.equal(r.status,0,r.stdout);return JSON.parse(r.stdout).destination;}
async function childPersist(path,stage){
 const destination=inspectWorker(path);
 return new Promise((resolve,reject)=>{
  const child=spawn(python,['-B',workerPath],{stdio:['pipe','pipe','ignore']});let buffer='',messages=[];
  const watchdog=setTimeout(()=>{child.kill('SIGKILL');reject(Error('test watchdog, not approval deadline'))},4000);
  child.on('error',reject);
  child.stdout.on('data',chunk=>{buffer+=chunk.toString();for(let i;(i=buffer.indexOf('\n'))>=0;){const m=JSON.parse(buffer.slice(0,i));buffer=buffer.slice(i+1);messages.push(m);
   if(m.state==='CLAIMED')child.stdin.end(JSON.stringify({payload:bytes.toString('base64'),lease:lease(stage?300:3000)})+'\n');
  }});
  child.on('close',code=>{clearTimeout(watchdog);resolve({code,messages})});
  child.stdin.write(JSON.stringify({mode:'persist',syntheticOnly:true,path,destination,sha256:expectedProjectionSha,lease:lease(3000),...(stage?{fixtureDelay:{stage,ms:700}}:{})})+'\n');
 });
}
for(const stage of ['after_payload','before_artifact','before_receipt_write'])test('child alone independently enforces original/tightened deadline at '+stage,async t=>{
 const f=await fixture(t),r=await childPersist(f.privateDirectory,stage);
 assert.equal(r.code,1);assert.deepEqual(r.messages.map(m=>m.state),['CLAIMED','DENIED']);
 assert(existsSync(join(f.slot,'claim.json')));assert(!existsSync(join(f.slot,'complete.json')));
 if(stage==='before_receipt_write')assert(existsSync(join(f.slot,'projection.json')));else assert(!existsSync(join(f.slot,'projection.json')));
});
test('child independent verification refuses after late final readback, retaining only earlier bytes',async t=>{
 const f=await fixture(t),r=await childPersist(f.privateDirectory,null);assert.equal(r.code,0);const receipt=r.messages[1].receipt;
 const before=readFileSync(join(f.slot,'complete.json'));
 const result=spawnSync(python,['-B',workerPath],{input:JSON.stringify({mode:'verify',syntheticOnly:true,path:f.privateDirectory,receipt,lease:lease(300),fixtureDelay:{stage:'after_verify',ms:700}})+'\n',encoding:'utf8',timeout:4000});
 assert.equal(result.status,1);assert.equal(JSON.parse(result.stdout).state,'DENIED');assert.deepEqual(readFileSync(join(f.slot,'complete.json')),before);
});

test('same-key and same-rowid/new-key replacement, rowid relocation and delete refused even with recursive triggers off, before and after terminal state',async t=>{
 const f=await fixture(t),h=await f.make(),r=await h.request('owner');f.mode('replacementAttempt');
 assert.equal((await h.decide('owner',r.id,{decision:'approve',assertion:f.signed(r)})).status,'verified');assert.equal(f.calls(),7);
 const db=new DatabaseSync(join(f.journalDirectory,'canary-intents.sqlite'));try{
  db.exec('PRAGMA recursive_triggers=OFF');
  const before=db.prepare('SELECT rowid,* FROM intents').get();
  assert.throws(()=>db.exec("INSERT OR REPLACE INTO intents(rowid,key,state,claimed_at,finished_at) SELECT rowid,CASE WHEN substr(key,1,1)='0' THEN '1'||substr(key,2) ELSE '0'||substr(key,2) END,'claimed',claimed_at,NULL FROM intents"),/immutable claim/);
  assert.throws(()=>db.exec("INSERT OR REPLACE INTO intents SELECT key,'claimed',claimed_at,NULL FROM intents"),/immutable claim/);
  assert.throws(()=>db.exec('DELETE FROM intents'),/immutable claim/);
  assert.throws(()=>db.exec("UPDATE intents SET state='claimed',finished_at=NULL"),/immutable claim transition/);
  assert.deepEqual(db.prepare('SELECT rowid,* FROM intents').get(),before);
 }finally{db.close()}
 assert.equal(await h.status(),'verified');await assert.rejects(f.make(),/durable intent/);
});

for(const fault of ['inventory drift','slot moved','artifact replaced','receipt changed','claim changed']){
 test('final inventory callback after independent receipt verification: '+fault,async t=>{
  let reads=0,retained;
  const f=await fixture(t,(snapshot,slot)=>{
   if(!existsSync(join(slot,'complete.json'))||++reads!==2)return;
   retained=slot;
   if(fault==='inventory drift')snapshot.complete=false;
   else if(fault==='slot moved'){
    retained=slot+'.retained';
    renameSync(slot,retained);
   }else if(fault==='artifact replaced'){
    const file=join(slot,'projection.json');
    renameSync(file,file+'.retained');
    writeFileSync(file,bytes,{flag:'wx',mode:0o600});
   }else{
    writeFileSync(join(slot,fault==='claim changed'?'claim.json':'complete.json'),'{}',{flag:'r+'});
   }
  });
  const h=await f.make(),review=await h.request('owner');
  const decision={decision:'approve',assertion:f.signed(review)};
  const result=await h.decide('owner',review.id,decision);
  assert.equal(reads,2);
  assert.equal(f.calls(),7);
  assert.ok(existsSync(join(retained,'claim.json')));
  assert.ok(existsSync(join(retained,'complete.json')));
  assert.deepEqual(readFileSync(join(retained,'projection.json')),bytes);
  if(fault==='slot moved')assert.equal(existsSync(f.slot),false);
  const state=await h.status();
  await assert.rejects(h.decide('owner',review.id,decision));
  h.close();
  await assert.rejects(f.make(),/durable intent/);
  assert.equal(f.calls(),7);
  assert.deepEqual({result,state},{result:{status:'uncertain',retryAllowed:false,syntheticOnly:true},state:'uncertain'});
 });
}
