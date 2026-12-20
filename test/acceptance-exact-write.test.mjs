// Synthetic operational acceptance reference. No app, network, or GitHub writes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { dispatchProjectOperation } from '../lib/project-operation-policy.mjs';

const exact={owner:'synthetic-org',number:4242,projectId:'PVT_CANARY',itemId:'PVTI_ONE',
  fieldId:'PVSF_STATUS',valueType:'single_select',value:'OPT_IN_PROGRESS'};
const begin='OPT_TODO';
function makeFixture({supported=exact,ack=exact,expired=false,transport='ok',readable=true}={}) {
  let current=begin, consumed=false, mutations=0, reads=0, resolves=0;
  const independent=async target=>{
    reads++;
    if(!readable)return null;
    return {projectId:target.projectId,itemId:target.itemId,fieldId:target.fieldId,value:current};
  };
  const callbacks={
    resolveScope:async ({arguments:args})=>{
      resolves++;
      return {allowed:['owner','number','projectId','itemId','fieldId'].every(k=>args[k]===supported[k]) &&
        args.valueType==='single_select',fingerprint:'read-only-identity+canary+item+field'};
    },
    approve:async ({arguments:args,scopeFingerprint})=>{
      if(expired || consumed || !isDeepStrictEqual(ack,args) ||
         scopeFingerprint!=='read-only-identity+canary+item+field')return false;
      consumed=true;return true;
    },
    invoke:async (name,args)=>{
      assert.equal(name,'gh_project_item_edit');
      mutations++;
      if(transport!=='timeout-before')current=args.value;
      if(transport!=='ok')throw Object.assign(new Error('ambiguous response'),{code:'AMBIGUOUS'});
      return {status:'success', echo:args.value};
    }
  };
  const run=async (target=exact)=>{
    // The mutation result is not readback. Reconcile uncertain outcome with a
    // separate read of the exact owner/project/item/field, and never retry here.
    let uncertain=false;
    try { await dispatchProjectOperation('gh_project_item_edit',target,callbacks); }
    catch(e) { if(e.code!=='AMBIGUOUS')throw e; uncertain=true; }
    const readback=await independent(target);
    const confirmed=['projectId','itemId','fieldId'].every(k=>readback?.[k]===target[k]) &&
      readback?.value===target.value;
    return {status:confirmed?(uncertain?'reconciled':'verified'):'unknown_stop',readback};
  };
  return {run,n:()=>({mutations,reads,resolves,current}),callbacks};
}
test('exact approved item mutation verified by independent readback',async()=>{
  const f=makeFixture();
  const r=await f.run(); assert.equal(r.status,'verified');
  assert.deepEqual(f.n(),{mutations:1,reads:1,resolves:2,current:exact.value});
});
test('replayed approval does not touch item or trigger readback',async()=>{
  const f=makeFixture(); await f.run();
  await assert.rejects(f.run(),/approval required/);
  assert.equal(f.n().mutations,1); assert.equal(f.n().reads,1);
});
test('expired and changed value rejected with no mutation',async()=>{
  for(const config of [{expired:true},{ack:{...exact,value:'OPT_DONE'}}]){
    const f=makeFixture(config);
    await assert.rejects(f.run(),/approval required/);assert.equal(f.n().mutations,0);
  }
});
test('wrong project, item, and field denied even when mock approval matches',async()=>{
  for(const field of ['projectId','itemId','fieldId']){
    const target={...exact,[field]:'WRONG'};
    const f=makeFixture({ack:target});
    await assert.rejects(f.run(target),/scope not verified/); assert.equal(f.n().mutations,0);
  }
});
test('lost response after apply reconciles to actual target without writing twice',async()=>{
  const f=makeFixture({transport:'timeout-after'});
  assert.equal((await f.run()).status,'reconciled');
  assert.deepEqual(f.n(),{mutations:1,reads:1,resolves:2,current:exact.value});
});
test('missing/old independent read after ambiguous response stops with no retry',async()=>{
  for(const config of [{transport:'timeout-before'},{transport:'timeout-after',readable:false}]){
    const f=makeFixture(config);
    assert.equal((await f.run()).status,'unknown_stop');
    assert.equal(f.n().mutations,1);assert.equal(f.n().reads,1);
    await assert.rejects(f.run(),/approval required/);assert.equal(f.n().mutations,1);
  }
});
test('scope changes after approval fail before mutation',async()=>{
  const f=makeFixture();const original=f.callbacks.resolveScope;
  let i=0;
  f.callbacks.resolveScope=async arg=>({...await original(arg),fingerprint:++i===1?
    'read-only-identity+canary+item+field':'different'});
  await assert.rejects(f.run(),/scope changed/);assert.equal(f.n().mutations,0);
});
