// Source-only durable one-shot membership approval/dispatch admission prototype.
// The owner-local integration must supply its actual signed, independently
// verified setup receipt and exact current source/grant/route proof. This
// module is not a live service, cannot enroll credentials and registers no tool.
import {createHash} from 'node:crypto';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
const fail=m=>{throw Error('Membership dispatch authority denied: '+m);};
const stable=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b)=>stable(a)===stable(b),sha=v=>createHash('sha256').update(stable(v)).digest('hex'),digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const cap=new WeakMap();
const TABLES={
 membership_reservations:'CREATE TABLE membership_reservations (intent_key TEXT PRIMARY KEY, binding_digest TEXT NOT NULL UNIQUE, binding_json TEXT NOT NULL, reserved_at INTEGER NOT NULL)',
 membership_approved_claims:'CREATE TABLE membership_approved_claims (intent_key TEXT PRIMARY KEY, binding_digest TEXT NOT NULL UNIQUE, deadline INTEGER NOT NULL, claimed_at INTEGER NOT NULL)',
 membership_native_dispatches:'CREATE TABLE membership_native_dispatches (intent_key TEXT PRIMARY KEY, binding_digest TEXT NOT NULL UNIQUE, deadline INTEGER NOT NULL, dispatched_at INTEGER NOT NULL)',
 membership_terminal_receipts:"CREATE TABLE membership_terminal_receipts (intent_key TEXT PRIMARY KEY, binding_digest TEXT NOT NULL UNIQUE, outcome TEXT NOT NULL CHECK(outcome IN ('verified','uncertain')), finished_at INTEGER NOT NULL)"
};
const TRIGGERS=Object.fromEntries(Object.keys(TABLES).flatMap(t=>['UPDATE','DELETE'].map(op=>{const n=t+'_no_'+op.toLowerCase();return[n,'CREATE TRIGGER '+n+' BEFORE '+op+' ON '+t+" BEGIN SELECT RAISE(ABORT,'append-only membership authority'); END"];})));
const INTENTS="CREATE TABLE intents (key TEXT PRIMARY KEY, state TEXT NOT NULL CHECK(state IN ('claimed','verified','uncertain')), claimed_at INTEGER NOT NULL, finished_at INTEGER)";
function schema(db,create=false){
 const i=db.prepare("SELECT type,sql FROM sqlite_master WHERE name='intents'").get();if(i?.type!=='table'||i.sql!==INTENTS)fail('original intent schema drifted');
 const entries=Object.entries({...TABLES,...TRIGGERS}),lookup=name=>db.prepare('SELECT type,sql FROM sqlite_master WHERE name=?').get(name),present=entries.map(([name])=>lookup(name));
 // Never repair a partially present/tampered schema (including removed
 // append-only triggers). Creation is allowed only from complete absence.
 if(create&&present.every(x=>!x)){for(const [,sql] of entries)db.exec(sql);}
 else if(present.some(x=>!x))fail('authority schema partially absent');
 for(const [name,sql] of entries){const row=lookup(name);if(!row||row.sql!==sql||row.type!==(name in TABLES?'table':'trigger'))fail('authority schema absent or drifted');}
}
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}
const clock=now=>{const n=now();if(!Number.isSafeInteger(n)||n<0)fail('invalid trusted clock');return n;};
export function isMembershipDispatchAuthority(journal,{intentKey,scopeFingerprint,auditId,expiresAt}){
 const r=cap.get(journal);return !!r&&r.binding.intentKey===intentKey&&r.binding.scopeFingerprint===scopeFingerprint&&r.binding.auditId===auditId&&r.binding.expiresAt===expiresAt;
}
export function membershipDispatchBindingDigest(journal){const r=cap.get(journal);if(!r)fail('opaque membership authority required');return r.bindingDigest;}
export function createMembershipDispatchAuthority({db,binding,verifyOwnerSetup,assertCurrent,now}={}){
 // Binding includes the exact signed setup receipt digest, not a prior issue
 // admission. Owner setup proof verification is an explicit private-host
 // requirement; synthetic callbacks alone do not confer real authority.
 const b=structuredClone(binding??{}),keys=['operation','intentKey','scopeFingerprint','auditId','sessionNonce','sourceSha256','evidenceSha256','ownerSetupReceiptSha256','expiresAt'].sort();
 if(!db||typeof db.exec!=='function'||typeof db.prepare!=='function'||![verifyOwnerSetup,assertCurrent,now].every(f=>typeof f==='function')||!eq(Object.keys(b).sort(),keys)||b.operation!=='gh_project_item_add'||!keys.filter(k=>!['operation','expiresAt'].includes(k)).every(k=>digest(b[k]))||!Number.isSafeInteger(b.expiresAt))fail('exact new membership setup binding required');
 const bindingDigest=sha(b),key=b.intentKey;
 let reserved=false,deadlineObject=null;
 function guard(){if(clock(now)>=b.expiresAt||assertCurrent(structuredClone(b),bindingDigest)!==true||clock(now)>=b.expiresAt)fail('current membership admission closed');}
 function checkReservation(){
  schema(db);const r=db.prepare('SELECT * FROM membership_reservations WHERE intent_key=?').get(key);
  if(!reserved||r?.binding_digest!==bindingDigest||r.binding_json!==stable(b))fail('exact owned reservation absent or drifted');
 }
 function reserve(){
  if(reserved||!eq(verifyOwnerSetup(structuredClone(b),bindingDigest),{verified:true,bindingDigest,ownerSetupReceiptSha256:b.ownerSetupReceiptSha256}))fail('exact verified new owner setup required');
  guard();tx(db,()=>{schema(db,true);guard();if(db.prepare('SELECT key FROM intents WHERE key=?').get(key))fail('intent already consumed');db.prepare('INSERT INTO membership_reservations VALUES(?,?,?,?)').run(key,bindingDigest,stable(b),clock(now));});reserved=true;
 }
 async function claim(k,d){
  if(k!==key||!reserved||deadlineObject!==null)return false;
  try{assertApprovalDeadline(d);guard();tx(db,()=>{checkReservation();guard();assertApprovalDeadline(d);if(d.expiresAt>b.expiresAt||db.prepare('SELECT key FROM intents WHERE key=?').get(key))fail('already claimed or deadline outside audit');const n=clock(now);db.prepare("INSERT INTO intents(key,state,claimed_at) VALUES(?,'claimed',?)").run(key,n);db.prepare('INSERT INTO membership_approved_claims VALUES(?,?,?,?)').run(key,bindingDigest,d.expiresAt,n);});deadlineObject=d;return true;}catch{return false;}
 }
 function consumeDispatch(k,d){
  if(k!==key||d!==deadlineObject||deadlineObject===null)fail('exact signed approval deadline object required');
  assertApprovalDeadline(d);guard();tx(db,()=>{checkReservation();guard();assertApprovalDeadline(d);const a=db.prepare('SELECT * FROM membership_approved_claims WHERE intent_key=?').get(key),r=db.prepare('SELECT state,claimed_at FROM intents WHERE key=?').get(key);if(a?.binding_digest!==bindingDigest||a.deadline!==d.expiresAt||r?.state!=='claimed'||r.claimed_at!==a.claimed_at)fail('exact durable approved claim absent');db.prepare('INSERT INTO membership_native_dispatches VALUES(?,?,?,?)').run(key,bindingDigest,d.expiresAt,clock(now));});
 }
 const journal=Object.freeze({reserve,claim,consumeDispatch,assertReserved(){guard();checkReservation();return true;},
  async state(k){
   // Prior verified issue creation is read-only history. Current membership
   // status is never derived from a generic intent row alone.
   if(k!==key)return db.prepare('SELECT state FROM intents WHERE key=?').get(k)?.state??null;
   const r=db.prepare('SELECT * FROM intents WHERE key=?').get(key);
   if(!reserved){if(r)fail('unbound current intent');return null;}
   checkReservation();
   const a=db.prepare('SELECT * FROM membership_approved_claims WHERE intent_key=?').get(key),d=db.prepare('SELECT * FROM membership_native_dispatches WHERE intent_key=?').get(key),f=db.prepare('SELECT * FROM membership_terminal_receipts WHERE intent_key=?').get(key);
   if(!r){if(a||d||f)fail('current durable intent disappeared');return null;}
   const validTime=x=>Number.isSafeInteger(x)&&x>=0;
   if(!a||a.binding_digest!==bindingDigest||a.claimed_at!==r.claimed_at||!validTime(a.claimed_at)||!validTime(a.deadline)||a.deadline<=a.claimed_at||a.deadline>b.expiresAt||!['claimed','verified','uncertain'].includes(r.state))fail('current approved claim proof drift');
   if(d&&(d.binding_digest!==bindingDigest||d.deadline!==a.deadline||!validTime(d.dispatched_at)||d.dispatched_at<a.claimed_at||d.dispatched_at>=a.deadline))fail('current dispatch proof drift');
   if(r.state==='claimed'){if(r.finished_at!==null||f)fail('claimed receipt has completion timestamp');}
   else if(!validTime(r.finished_at)||r.finished_at<r.claimed_at||d&&r.finished_at<d.dispatched_at||r.state==='verified'&&!d||f?.binding_digest!==bindingDigest||f.outcome!==r.state||f.finished_at!==r.finished_at)fail('current terminal receipt proof drift');
   return r.state;
  },
  async finish(k,state){if(k!==key||!['verified','uncertain'].includes(state))return false;try{return tx(db,()=>{checkReservation();const a=db.prepare('SELECT * FROM membership_approved_claims WHERE intent_key=?').get(key);if(a?.binding_digest!==bindingDigest)return false;if(state==='verified'&&!db.prepare('SELECT intent_key FROM membership_native_dispatches WHERE intent_key=? AND binding_digest=?').get(key,bindingDigest))return false;const finished=clock(now);if(db.prepare("UPDATE intents SET state=?,finished_at=? WHERE key=? AND state='claimed'").run(state,finished,key).changes!==1)return false;db.prepare('INSERT INTO membership_terminal_receipts VALUES(?,?,?,?)').run(key,bindingDigest,state,finished);return true;});}catch{return false;}}
 });
 cap.set(journal,{binding:b,bindingDigest});return journal;
}
