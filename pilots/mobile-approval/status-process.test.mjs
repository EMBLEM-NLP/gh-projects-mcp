import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {openCanaryJournal} from './canary-journal.mjs';

const key=createHash('sha256').update(JSON.stringify([
  'status-canary-v1','fixture-org','P','I','F','TODO','PROGRESS'
])).digest('hex');
const child=`
import {writeSync} from 'node:fs';
import {once} from 'node:events';
const [url,dir,key,mode]=process.argv.slice(1);
const journal=(await import(url)).openCanaryJournal(dir);
const mark=s=>writeSync(1,s);
mark('ready');
await once(process.stdin,'data');
if(await journal.claim(key)){
  mark(' claimed');
  if(mode==='before')process.exit(31);
  mark(' fake-send');
  if(mode==='after')process.exit(32);
  if(!await journal.finish(key,mode))throw Error('completion failed');
}else mark(' denied');
journal.close();
process.exit(0);
`;
function contender(t,dir,mode){
  const url=new URL('./canary-journal.mjs',import.meta.url).href;
  const p=spawn(process.execPath,['--input-type=module','-e',child,url,dir,key,mode],
    {env:{},timeout:10000,stdio:['pipe','pipe','inherit']});
  t.after(()=>{if(p.exitCode===null&&!p.signalCode)p.kill();});
  let out='';
  const ready=new Promise((resolve,reject)=>{
    p.once('error',reject);
    p.stdout.on('data',b=>{out+=b;if(out==='ready')resolve();});
    p.once('close',()=>reject(Error('worker failed before barrier')));
  });
  const done=once(p,'close').then(([code,signal])=>{
    assert.equal(signal,null);
    return [code,out];
  });
  return {pid:p.pid,ready,release(){p.stdin.end('go');return done;}};
}
for(const mode of ['before','after','uncertain','verified']){
  test('two OS processes and cold restart, '+mode,async t=>{
    const dir=mkdtempSync(join(tmpdir(),'status-race-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    openCanaryJournal(dir).close();
    const racers=[contender(t,dir,mode),contender(t,dir,mode)];
    assert.notEqual(racers[0].pid,racers[1].pid);
    await Promise.all(racers.map(p=>p.ready));
    const results=await Promise.all(racers.map(p=>p.release()));
    const exit=mode==='before'?31:mode==='after'?32:0;
    const winner='ready claimed'+(mode==='before'?'':' fake-send');
    assert.deepEqual(results.sort((a,b)=>a[1].localeCompare(b[1])),
      [[exit,winner],[0,'ready denied']]);
    const restart=contender(t,dir,'verified');
    await restart.ready;
    assert.deepEqual(await restart.release(),[0,'ready denied']);
    const journal=openCanaryJournal(dir);
    try{assert.equal(await journal.state(key),exit?'claimed':mode);}
    finally{journal.close();}
  });
}
