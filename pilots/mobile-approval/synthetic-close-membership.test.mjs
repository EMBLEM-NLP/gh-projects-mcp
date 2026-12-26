import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {mkdtempSync,rmSync,lstatSync,chmodSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {prepareSyntheticCloseHost,syntheticCloseBaseline,syntheticCloseExpected,syntheticCloseEvidence,syntheticCloseSignatureBytes} from './swarm-fixtures/close-membership-exact.mjs';
import {CLOSE_ISSUE_MUTATION} from './audited-disposable-issue-lifecycle.mjs';
const start=Date.parse('2031-01-01T00:00:00.000Z');
async function fixture(t,mode='ok'){
 const directory=mkdtempSync(join(tmpdir(),'synthetic-close-'));
 const {dev,ino}=lstatSync(directory),audit=generateKeyPairSync('ed25519'),owner=generateKeyPairSync('ed25519');
 let wall=start,mono=0,reads=0,writes=0,host,claimedSamples=0,dispatchSamples=0,closeAtSample=null;
 let inventory=syntheticCloseBaseline();
 const pub=k=>k.publicKey.export({format:'pem',type:'spki'}),signed=(k,type,value)=>sign(null,syntheticCloseSignatureBytes(type,value),k.privateKey);
 const values=syntheticCloseEvidence(start,start+600000),receiptBundle=Object.fromEntries(Object.entries(values).map(([k,value])=>[k,{value,signature:signed(audit,k,value).toString('base64url')}]));
 const config={directory,pinnedDirectory:[dev,ino],receiptBundle,auditPublicKey:pub(audit),ownerPublicKey:pub(owner),now:()=>{if(host){try{if(host.status()==='claimed'){claimedSamples++;if(claimedSamples===closeAtSample)host.shutdown();}}catch{}}return wall;},monotonicNow:()=>mono,
 readState:async()=>{reads++;if(mode==='claimExpiry'){try{if(host?.status()==='claimed'){wall+=180001;mono+=180001;mode='expired';}}catch{}}return structuredClone(inventory);},
 simulateDispatch(doc,flags){dispatchSamples=claimedSamples;assert.equal(doc,CLOSE_ISSUE_MUTATION);if(mode==='replaceClaim'){const db=new DatabaseSync(join(directory,'synthetic-close.sqlite'));try{assert.equal(db.prepare('PRAGMA recursive_triggers').get().recursive_triggers,0);const r=db.prepare('SELECT rowid,* FROM close_intents').get();assert.equal(r.state,'claimed');assert.throws(()=>db.prepare("INSERT OR REPLACE INTO close_intents VALUES(?,'claimed')").run(r.key),/claim already exists/);assert.throws(()=>db.prepare("INSERT OR REPLACE INTO close_intents(rowid,key,state) VALUES(?,?,'claimed')").run(r.rowid,'f'.repeat(64)),/claim already exists/);assert.throws(()=>db.prepare("UPDATE OR REPLACE close_intents SET rowid=?,state='verified' WHERE key=?").run(r.rowid+100,r.key),/terminal close claim retained/);assert.deepEqual(db.prepare('SELECT rowid,* FROM close_intents').get(),r);assert.equal(db.prepare('SELECT count(*) AS n FROM close_intents').get().n,1);}finally{db.close();}}assert.deepEqual(flags,['-f','issue=I_FIXTURE_DISPOSABLE']);writes++;
  const closedAt=new Date(wall).toISOString();const after=syntheticCloseExpected(closedAt),r=after.repositoryRecords.at(-1);
  if(mode!=='noChange')inventory=after;
  if(mode==='missingDone')inventory.items.at(-1).projectFieldValues=syntheticCloseBaseline().items.at(-1).projectFieldValues;
  if(mode==='dateDrift')inventory.items.at(-1).projectFieldValues.FIELD_FIXTURE_COMPLETED={date:'2031-01-01'};
  if(mode==='views')inventory.views[0].name='Changed';
  if(mode==='control')inventory.repositoryRecords[0].body='Changed';
  if(mode==='workflow')inventory.workflows[0].enabled=false;
  if(mode==='membership')inventory.items.pop();
  if(mode==='lost')throw Error('lost');
  if(mode==='late'){wall+=180001;mono+=180001;}
  const issue={id:r.id,number:r.number,title:r.title,body:r.body,url:r.url,state:'CLOSED',stateReason:mode==='wrongReason'?'NOT_PLANNED':'COMPLETED',closedAt,repository:{id:r.repositoryId}};
  return {data:{closeIssue:{issue}},...(mode==='errors'?{errors:[]}:{})};
 }};
 t.after(()=>{host?.shutdown();rmSync(directory,{recursive:true,force:true});});
 const open=async()=>{host=await prepareSyntheticCloseHost(config);return host;};
 return {config,open,sign:(p,d)=>signed(owner,'decision',{proposal:p,decision:d}),signAudit:(kind,v)=>signed(audit,kind,v).toString('base64url'),calls:()=>writes,reads:()=>reads,change:fn=>fn(inventory),setMode:x=>{mode=x},advance:x=>{wall+=x;mono+=x;},wall:x=>{wall+=x;},mono:x=>{mono+=x;},closeAtSample:x=>{closeAtSample=x;},dispatchSamples:()=>dispatchSamples};
}
test('exact separate owner challenge closes only verified member; one claim; stale inventory restart refused',async t=>{
 const f=await fixture(t),h=await f.open(),p=await h.request();
 assert.equal(await h.decide(p,'approve',f.sign(p,'approve')),'verified');assert.equal(f.calls(),1);
 assert.equal(h.status(),'verified');await assert.rejects(h.decide(p,'approve',f.sign(p,'approve')));await assert.rejects(h.request());
 h.shutdown();f.change(x=>Object.assign(x,syntheticCloseBaseline()));await assert.rejects(f.open());assert.equal(f.calls(),1);
});
test('signed denial no claim or dispatch',async t=>{const f=await fixture(t),h=await f.open(),p=await h.request();assert.equal(await h.decide(p,'deny',f.sign(p,'deny')),'denied');assert.equal(h.status(),null);assert.equal(f.calls(),0);await assert.rejects(h.request());});
for(const kind of ['create','membership','audit'])test('missing or modified signed prerequisite '+kind,async t=>{const f=await fixture(t);f.config.receiptBundle[kind].value.verified=false;await assert.rejects(f.open());assert.equal(f.calls(),0);});
test('even correctly signed mismatched membership item fails',async t=>{const f=await fixture(t),r=f.config.receiptBundle.membership;r.value.projectItemId='PVTI_FIXTURE_A';r.signature=f.signAudit('membership',r.value);await assert.rejects(f.open());assert.equal(f.calls(),0);});
for(const defect of ['forged','expired','wrongOperation','rollback','monotonicExpiry'])test(defect+' refuses decision before claim',async t=>{const f=await fixture(t),h=await f.open(),p=await h.request();let sig=f.sign(p,'approve');if(defect==='forged')sig=Buffer.alloc(64);if(defect==='expired')f.advance(180000);if(defect==='wrongOperation')p.operation='gh_issue_edit';if(defect==='rollback')f.wall(-1);if(defect==='monotonicExpiry')f.mono(180000);await assert.rejects(h.decide(p,'approve',sig));assert.equal(f.calls(),0);assert.equal(h.status(),null);});
for(const defect of ['noChange','missingDone','dateDrift','views','control','workflow','membership','lost','late','wrongReason','errors'])test(defect+' uncertain; one mock dispatch; no retry',async t=>{const f=await fixture(t),h=await f.open(),p=await h.request();f.setMode(defect);assert.equal(await h.decide(p,'approve',f.sign(p,'approve')),'uncertain');assert.equal(h.status(),'uncertain');assert.equal(f.calls(),1);await assert.rejects(h.request());});
test('preclaim inventory drift is refused',async t=>{const f=await fixture(t),h=await f.open(),p=await h.request();f.change(x=>x.items.pop());await assert.rejects(h.decide(p,'approve',f.sign(p,'approve')));assert.equal(f.calls(),0);assert.equal(h.status(),null);});
test('claimed read expiry retains uncertain claim without dispatch',async t=>{const f=await fixture(t),h=await f.open(),p=await h.request();f.setMode('claimExpiry');assert.equal(await h.decide(p,'approve',f.sign(p,'approve')),'uncertain');assert.equal(f.calls(),0);assert.equal(h.status(),'uncertain');});
test('final measured clock callback shuts down private journal before dispatch',async t=>{const a=await fixture(t),h=await a.open(),p=await h.request();assert.equal(await h.decide(p,'approve',a.sign(p,'approve')),'verified');const n=a.dispatchSamples();assert(n>0);const b=await fixture(t),g=await b.open(),q=await g.request();b.closeAtSample(n);assert.equal(await g.decide(q,'approve',b.sign(q,'approve')),'uncertain');assert.equal(b.calls(),0);});
test('concurrent duplicate signed decisions invoke at most once',async t=>{const f=await fixture(t),h=await f.open(),p=await h.request(),s=f.sign(p,'approve');const r=await Promise.allSettled([h.decide(p,'approve',s),h.decide(p,'approve',s)]);assert.equal(r.filter(x=>x.value==='verified').length,1);assert.equal(f.calls(),1);});

test('weak preexisting table without primary key and triggers is refused',async t=>{
 const f=await fixture(t),path=join(f.config.directory,'synthetic-close.sqlite'),db=new DatabaseSync(path);
 chmodSync(path,0o600);db.exec("CREATE TABLE close_intents (key TEXT, state TEXT)");db.close();
 await assert.rejects(f.open());assert.equal(f.calls(),0);
});
test('two independent hosts with same genuine durable journal and unchanged baseline claim once',async t=>{
 const f=await fixture(t,'noChange'),a=await f.open(),b=await prepareSyntheticCloseHost(f.config);t.after(()=>b.shutdown());
 const pa=await a.request(),pb=await b.request(),out=await Promise.allSettled([a.decide(pa,'approve',f.sign(pa,'approve')),b.decide(pb,'approve',f.sign(pb,'approve'))]);
 assert.equal(f.calls(),1);assert.equal(out.filter(x=>x.status==='fulfilled'&&x.value==='uncertain').length,1);
 assert.equal(a.status(),'uncertain');assert.equal(b.status(),'uncertain');
});
test('removed append-only trigger after preparation refuses before new claim',async t=>{
 const f=await fixture(t),h=await f.open(),p=await h.request(),db=new DatabaseSync(join(f.config.directory,'synthetic-close.sqlite'));
 db.exec('DROP TRIGGER close_intents_no_delete');db.close();
 await assert.rejects(h.decide(p,'approve',f.sign(p,'approve')));assert.equal(f.calls(),0);
});

test('default-pragma external connection cannot replace claimed or terminal close row',async t=>{
 const f=await fixture(t,'replaceClaim'),h=await f.open(),p=await h.request();
 assert.equal(await h.decide(p,'approve',f.sign(p,'approve')),'verified');assert.equal(f.calls(),1);
 const db=new DatabaseSync(join(f.config.directory,'synthetic-close.sqlite'));try{
  assert.equal(db.prepare('PRAGMA recursive_triggers').get().recursive_triggers,0);const row=db.prepare('SELECT rowid,* FROM close_intents').get();
  assert.equal(row.state,'verified');assert.throws(()=>db.prepare("INSERT OR REPLACE INTO close_intents VALUES(?,'claimed')").run(row.key),/claim already exists/);
  assert.throws(()=>db.prepare("INSERT OR REPLACE INTO close_intents(rowid,key,state) VALUES(?,?,'claimed')").run(row.rowid,'f'.repeat(64)),/claim already exists/);
  assert.throws(()=>db.prepare("UPDATE OR REPLACE close_intents SET rowid=?,state='verified' WHERE key=?").run(row.rowid+100,row.key),/terminal close claim retained/);
  assert.deepEqual(db.prepare('SELECT rowid,* FROM close_intents').get(),row);assert.equal(db.prepare('SELECT count(*) AS n FROM close_intents').get().n,1);
 }finally{db.close();}
 assert.equal(h.status(),'verified');await assert.rejects(h.request());
});
