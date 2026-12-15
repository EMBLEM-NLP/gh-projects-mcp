// Optional single-host commercial ledger (Node 24+). NOT wired into MCP/HTTP.
// The caller must be an authenticated internal service that has independently
// resolved the billing workspace, time period, exact call and authorization.
// No tokens, GitHub arguments or response content are stored here.
import { DatabaseSync } from 'node:sqlite';
import { PLANS, CATALOG_VERSION, MAX_CREDITS } from './pricing.mjs';
const ID=/^[A-Za-z0-9_-]{1,128}$/;
const HASH=/^[a-f0-9]{64}$/;
function id(value,label){if(typeof value!=='string'||!ID.test(value))throw new TypeError(`Invalid ${label}`);return value;}
function period(value){if(typeof value!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(value))throw new TypeError('Invalid UTC billing period (YYYY-MM)');return value;}
function amount(value){if(!Number.isSafeInteger(value)||value<0||value>MAX_CREDITS)throw new RangeError('Invalid credits');return value;}
function binding(value){if(typeof value!=='string'||!HASH.test(value))throw new TypeError('Invalid operation digest');return value;}
export class UsageLedger {
  #db;
  constructor(filename){
    if(typeof filename!=='string'||!filename.length)throw new TypeError('Explicit database filename required');
    this.#db=new DatabaseSync(filename);
    try{this.#db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS usage_periods (
        workspace TEXT NOT NULL, period TEXT NOT NULL, catalog TEXT NOT NULL, plan TEXT NOT NULL,
        max_credits INTEGER NOT NULL CHECK(max_credits>=0), concurrency INTEGER NOT NULL CHECK(concurrency>0),
        PRIMARY KEY(workspace,period)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS usage_receipts (
        workspace TEXT NOT NULL, request_id TEXT NOT NULL, period TEXT NOT NULL, digest TEXT NOT NULL,
        reserved_credits INTEGER NOT NULL CHECK(reserved_credits>=0),
        state TEXT NOT NULL CHECK(state IN ('reserved','committed','released')),
        actual_credits INTEGER,
        CHECK((state='reserved' AND actual_credits IS NULL) OR (state='released' AND actual_credits IS NOT NULL AND actual_credits=0) OR
          (state='committed' AND actual_credits IS NOT NULL AND actual_credits BETWEEN 0 AND reserved_credits)),
        PRIMARY KEY(workspace,request_id),FOREIGN KEY(workspace,period) REFERENCES usage_periods(workspace,period)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS usage_receipts_period ON usage_receipts(workspace,period,state);`)}catch(error){this.#db.close();throw error}
  }
  close(){this.#db.close()}
  #transaction(fn){this.#db.exec('BEGIN IMMEDIATE');try{const result=fn();this.#db.exec('COMMIT');return result}catch(e){this.#db.exec('ROLLBACK');throw e}}
  #config(workspace,month){return this.#db.prepare('SELECT * FROM usage_periods WHERE workspace=? AND period=?').get(workspace,month)}
  #receipt(workspace,requestId){return this.#db.prepare('SELECT * FROM usage_receipts WHERE workspace=? AND request_id=?').get(workspace,requestId)}
  #usage(workspace,month){
    const row=this.#db.prepare(`SELECT COALESCE(SUM(CASE WHEN state='reserved' THEN reserved_credits ELSE 0 END),0) AS reserved,
      COALESCE(SUM(CASE WHEN state='committed' THEN actual_credits ELSE 0 END),0) AS committed
      FROM usage_receipts WHERE workspace=? AND period=?`).get(workspace,month);
    const {inFlight}=this.#db.prepare("SELECT COUNT(*) AS inFlight FROM usage_receipts WHERE workspace=? AND state='reserved'").get(workspace);
    return {reserved:row.reserved,committed:row.committed,inFlight};
  }
  // Immutable plan snapshot per month. Plan changes need an explicit future
  // period or a separately reviewed amendment/migration, never silent rewriting.
  configure({workspace,month,planId,maxCredits,allowOverage=false}){
    id(workspace,'workspace');period(month);if(typeof allowOverage!=='boolean')throw new TypeError('Invalid overage consent');
    const plan=PLANS.find(p=>p.id===planId);if(!plan)throw new RangeError('Unknown self-service plan');
    const budget=amount(maxCredits??plan.credits);
    if(budget>plan.credits&&(!allowOverage||plan.overagePerThousandCents===null))throw new RangeError('Overage requires explicit paid-plan consent and a bounded budget');
    return this.#transaction(()=>{
      const current=this.#config(workspace,month);
      if(current){if(current.plan!==planId||current.max_credits!==budget||current.catalog!==CATALOG_VERSION||current.concurrency!==plan.concurrency)throw Error('Billing period already has a different immutable configuration');return {created:false}}
      this.#db.prepare('INSERT INTO usage_periods VALUES (?,?,?,?,?,?)').run(workspace,month,CATALOG_VERSION,planId,budget,plan.concurrency);return {created:true};
    });
  }
  // A replay is explicitly NOT permission to execute again. The caller must
  // return the previous receipt or reconcile an unresolved operation.
  reserve({workspace,month,requestId,digest,credits}){
    id(workspace,'workspace');period(month);id(requestId,'requestId');binding(digest);amount(credits);
    return this.#transaction(()=>{
      const previous=this.#receipt(workspace,requestId);
      if(previous){if(previous.period!==month||previous.digest!==digest||previous.reserved_credits!==credits)throw Error('Idempotency key reused for a different operation');return {admitted:false,replay:true,receipt:{...previous}}}
      const config=this.#config(workspace,month);if(!config)throw Error('No billing-period entitlement configured');
      const usage=this.#usage(workspace,month);
      if(usage.inFlight>=config.concurrency)return {admitted:false,replay:false,reason:'concurrency_limit'};
      if(usage.reserved+usage.committed+credits>config.max_credits)return {admitted:false,replay:false,reason:'credit_limit'};
      this.#db.prepare("INSERT INTO usage_receipts VALUES (?,?,?,?,?,'reserved',NULL)").run(workspace,requestId,month,digest,credits);
      return {admitted:true,replay:false,receipt:{...this.#receipt(workspace,requestId)}};
    });
  }
  // Settle only after verifying outcome. Unknown/ambiguous executions stay
  // reserved across restart. No automatic release/retry; reconcile explicitly.
  settle({workspace,requestId,digest,state,actualCredits=0}){
    id(workspace,'workspace');id(requestId,'requestId');binding(digest);amount(actualCredits);
    if(!['committed','released'].includes(state)||state==='released'&&actualCredits!==0)throw Error('Invalid settlement');
    return this.#transaction(()=>{
      const receipt=this.#receipt(workspace,requestId);
      if(!receipt||receipt.digest!==digest)throw Error('Receipt/binding not found');
      if(actualCredits>receipt.reserved_credits)throw Error('Settlement exceeds reserved credits');
      if(receipt.state!=='reserved'){
        if(receipt.state!==state||receipt.actual_credits!==actualCredits)throw Error('Conflicting terminal settlement');
        return {replay:true,receipt:{...receipt}};
      }
      this.#db.prepare('UPDATE usage_receipts SET state=?,actual_credits=? WHERE workspace=? AND request_id=?').run(state,actualCredits,workspace,requestId);
      return {replay:false,receipt:{...this.#receipt(workspace,requestId)}};
    });
  }
  inspect({workspace,month}){
    id(workspace,'workspace');period(month);
    return this.#transaction(()=>{const config=this.#config(workspace,month);if(!config)throw Error('No billing-period entitlement configured');const usage=this.#usage(workspace,month);return {workspace,month,planId:config.plan,catalogVersion:config.catalog,maxCredits:config.max_credits,concurrency:config.concurrency,...usage,available:config.max_credits-usage.reserved-usage.committed};});
  }
}
