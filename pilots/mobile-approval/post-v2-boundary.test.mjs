import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
import {createFixedStatusWriter} from './fixed-status-writer.mjs';
import {mintApprovalDeadline} from '../../lib/approval-deadline.mjs';

const actor={principal:'fixture',audience:'fixture-app'};
const proposal={itemId:'fixture-item',title:'Synthetic title'};
function bridge(){
  let claims=0,reads=0,sends=0;
  const auth=session=>session;
  const flow=createPlannedApprovalBridge({
    ...actor,origin:'https://fixture.invalid',rpID:'fixture.invalid',
    authenticateCaller:auth,authenticateOperator:auth,
    journal:{state:()=>null,claim:()=>{claims++;return false;},finish:()=>false},
    plan:{intentKey:'a'.repeat(64),validate:()=>proposal,
      read:()=>{reads++;return {before:true,fingerprint:'fixture'};}},
    writeOnce:()=>{sends++;},now:()=>100,
    getCredential:()=>({id:'fixture',publicKey:Uint8Array.of(1),counter:0}),
    generateAuthenticationOptions:({challenge})=>({challenge:challenge.toString('base64url')}),
    verifyAuthenticationResponse:()=>({verified:false}),commitCounter:()=>false
  });
  return {flow,request:ctx=>flow.request(ctx,'gh_project_draft_edit',proposal),stats:()=>[claims,reads,sends]};
}
for(const entry of ['request','review','decide']){
  for(const kind of ['unverified','inherited','getter']){
    test(entry+' rejects '+kind+' before replacing identity',async()=>{
      let hits=0;
      const bad=kind==='unverified'?{...actor,identityVerified:false}:
        kind==='inherited'?Object.create(actor):{...actor,get audience(){hits++;return actor.audience;}};
      const f=bridge();
      const id=entry==='request'?null:(await f.request(actor)).id;
      const attempt=entry==='request'?f.request(bad):f.flow[entry](bad,id,{decision:'deny'});
      await assert.rejects(attempt,/authenticated caller required/);
      assert.equal(hits,0);
      assert.deepEqual(f.stats(),[0,id?1:0,0]);
      if(id){
        assert.equal(f.flow.isPending(id),true);
        assert.equal((await f.flow.decide(actor,id,{decision:'deny'})).status,'denied');
      }
    });
  }
}
const target={owner:'fixture',projectId:'P',itemId:'I',fieldId:'F',from:'A',to:'B'};
const args={projectId:'P',itemId:'I',fieldId:'F',valueType:'single_select',value:'B'};
for(const mode of ['success','missing-ack','read-failure']){
  test('same deadline, two fixed writers, '+mode,async()=>{
    let sends=0,reads=0;
    const config={target,journal:{state:async()=>'claimed'},
      readCurrent:async()=>{reads++;if(mode==='read-failure')throw Error('unknown prestate');
        return {...target,value:'A',valueType:'single_select',optionIds:['A','B']};},
      backend:{gql(){sends++;if(mode==='missing-ack')throw Error('unknown outcome');
        return {data:{updateProjectV2ItemFieldValue:{projectV2Item:{id:'I'}}}};}}};
    const deadline=mintApprovalDeadline(120,()=>100);
    const attempt=()=>createFixedStatusWriter(config)('gh_project_item_edit',args,deadline);
    const results=await Promise.allSettled([attempt(),attempt()]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,mode==='success'?1:0);
    assert.equal(results[1].status,'rejected');
    assert.match(results[1].reason.message,/consumed/);
    await assert.rejects(attempt(),/consumed/);
    assert.equal(reads,1);
    assert.equal(sends,mode==='read-failure'?0:1);
  });
}

