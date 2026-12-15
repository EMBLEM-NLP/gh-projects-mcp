import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {UsageLedger} from '../commercial/usage-ledger.mjs';
const d='a'.repeat(64),e='b'.repeat(64),month='2026-12',workspace='w1';
const args=(requestId,credits=1,extra={})=>({workspace,month,requestId,digest:d,credits,...extra});
function memory(fn){const l=new UsageLedger(':memory:');try{return fn(l)}finally{l.close()}}

test('config is immutable and budget/overage validation fails closed',()=>memory(l=>{
  assert.throws(()=>l.reserve(args('x')), /entitlement/);
  assert.throws(()=>l.configure({workspace,month,planId:'community',maxCredits:1001,allowOverage:true}),/Overage/);
  assert.throws(()=>l.configure({workspace,month,planId:'developer',maxCredits:10001}),/Overage/);
  assert.equal(l.configure({workspace,month,planId:'developer',maxCredits:11000,allowOverage:true}).created,true);
  assert.equal(l.configure({workspace,month,planId:'developer',maxCredits:11000,allowOverage:true}).created,false);
  assert.throws(()=>l.configure({workspace,month,planId:'developer'}),/immutable/);
}));
test('atomic budget, replay binding and settlement behavior',()=>memory(l=>{
  l.configure({workspace,month,planId:'developer',maxCredits:10});
  assert.equal(l.reserve(args('a',8)).admitted,true);assert.equal(l.reserve(args('b',3)).reason,'credit_limit');
  assert.equal(l.reserve(args('a',8)).replay,true);assert.equal(l.reserve(args('a',8)).admitted,false);
  assert.throws(()=>l.reserve(args('a',8,{digest:e})),/Idempotency/);
  assert.throws(()=>l.reserve(args('a',9)),/Idempotency/);
  assert.throws(()=>l.settle({workspace,requestId:'a',digest:d,state:'committed',actualCredits:9}),/exceeds/);
  l.settle({workspace,requestId:'a',digest:d,state:'committed',actualCredits:5});
  assert.equal(l.settle({workspace,requestId:'a',digest:d,state:'committed',actualCredits:5}).replay,true);
  assert.throws(()=>l.settle({workspace,requestId:'a',digest:d,state:'released'}),/Conflicting/);
  assert.equal(l.inspect({workspace,month}).available,5);
  assert.equal(l.reserve(args('b',5)).admitted,true);
  l.settle({workspace,requestId:'b',digest:d,state:'released'});
  assert.deepEqual(l.inspect({workspace,month}),{workspace,month,planId:'developer',catalogVersion:'2026-12-pilot.1',maxCredits:10,concurrency:10,reserved:0,committed:5,inFlight:0,available:5});
}));
test('tenant isolation, invalid values, zero-credit concurrency and rollover',()=>memory(l=>{
  for(const w of [workspace,'w2'])l.configure({workspace:w,month,planId:'community'});
  l.configure({workspace,month:'2027-01',planId:'community'});
  for(const invalid of [-1,1.2,NaN,Infinity,'1'])assert.throws(()=>l.reserve(args('invalid',invalid)));
  assert.throws(()=>l.reserve(args('invalid',1,{digest:'secret-token'})),/digest/);
  assert.equal(l.reserve(args('a',0)).admitted,true);assert.equal(l.reserve(args('b',0)).admitted,true);
  assert.equal(l.reserve(args('c',0,{month:'2027-01'})).reason,'concurrency_limit');
  assert.equal(l.reserve(args('a',1,{workspace:'w2'})).admitted,true);
  assert.throws(()=>l.settle({workspace:'w2',requestId:'b',digest:d,state:'released'}),/not found/);
  assert.throws(()=>l.settle({workspace,requestId:'a',digest:e,state:'released'}),/not found/);
  assert.equal(l.inspect({workspace:'w2',month}).reserved,1);
  l.settle({workspace,requestId:'a',digest:d,state:'released'});
  assert.equal(l.reserve(args('c',0,{month:'2027-01'})).admitted,true);
  assert.throws(()=>l.reserve(args('a',0,{month:'2027-01'})),/Idempotency/);
}));
test('restart preserves unresolved reservation and prevents duplicate execution',()=>{
  const dir=mkdtempSync(join(tmpdir(),'gh-usage-')),file=join(dir,'usage.sqlite');let l;
  try{l=new UsageLedger(file);l.configure({workspace,month,planId:'developer',maxCredits:3});l.reserve(args('a',3));l.close();l=new UsageLedger(file);assert.equal(l.inspect({workspace,month}).available,0);assert.equal(l.reserve(args('a',3)).replay,true);assert.equal(l.reserve(args('b',1)).reason,'credit_limit');l.settle({workspace,requestId:'a',digest:d,state:'committed',actualCredits:2});assert.equal(l.inspect({workspace,month}).available,1)}finally{l?.close();rmSync(dir,{recursive:true,force:true})}
});
test('two simultaneous processes cannot overspend the same workspace budget',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'gh-usage-race-')),file=join(dir,'usage.sqlite');let l;
  const worker = requestId => new Promise((resolve,reject)=>{
    const code=`import {UsageLedger} from ${JSON.stringify(new URL('../commercial/usage-ledger.mjs',import.meta.url).href)};const l=new UsageLedger(${JSON.stringify(file)});console.log(JSON.stringify(l.reserve(${JSON.stringify(args(requestId,1))})));l.close();`;
    const child=spawn(process.execPath,['--input-type=module','-e',code],{stdio:['ignore','pipe','pipe']});let stdout='',stderr='';child.stdout.on('data',x=>stdout+=x);child.stderr.on('data',x=>stderr+=x);child.on('error',reject);child.on('exit',n=>{if(n!==0)reject(new Error(stderr));else resolve(JSON.parse(stdout))});
  });
  try{l=new UsageLedger(file);l.configure({workspace,month,planId:'developer',maxCredits:1});const rs=await Promise.all([worker('one'),worker('two')]);assert.equal(rs.filter(x=>x.admitted).length,1);assert.equal(rs.filter(x=>x.reason==='credit_limit').length,1);assert.equal(l.inspect({workspace,month}).reserved,1)}finally{l?.close();rmSync(dir,{recursive:true,force:true})}
});
