import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compareHosted,verifySurface} from '../lib/surface-parity.mjs';
import {POLICY_ID,routineWrites} from '../lib/project-operation-policy.mjs';
const contract=JSON.parse(readFileSync(new URL('../contracts/tools.json',import.meta.url)));
const revision='a'.repeat(40);
const served=()=>({tools:structuredClone(contract.tools)});
const preflight=()=>({rest:'ready',graphql:'ready',projectsRead:'ready',projectsWrite:'ready',issuePr:'ready',details:{live:true},
  dotBridge:{policy:POLICY_ID,routineWrites:[...routineWrites],destructiveWrites:'locked',conditionalApproval:{tool:'gh_subissue_link',parameter:'apply',equals:true,otherwise:'readOnly',bind:['parentNodeId','childNodeId']}}});
const input=()=>({surface:'chatgpt',served:served(),preflight:preflight(),runtime:{version:contract.serverVersion,commit:revision,trackedChanges:false},expectedRevision:revision});
test('synthetic contract receipt passes static checks only, on each explicitly named surface',()=>{
  for(const surface of ['chatgpt','codex','codex-cloud','dot']){
    const r=verifySurface({...input(),surface});assert.equal(r.reviewRequired,false);assert.equal(r.liveMutationAcceptance,'not-tested-by-this-check');
  }
});
test('missing tools, altered required inputs and type/enum drift fail independently',()=>{
  for(const mutate of [ts=>ts.pop(),ts=>ts.find(t=>t.name==='gh_subissue_link').inputSchema.properties.apply.type='string',
    ts=>ts.find(t=>t.name==='gh_subissue_link').inputSchema.required.push('apply'),
    ts=>ts.find(t=>t.name==='gh_project_create').inputSchema.properties.title.type='number',
    ts=>ts.find(t=>t.name==='gh_project_edit').inputSchema.properties.visibility.enum.push('OTHER')]){
    const list=served();mutate(list.tools);
    assert.equal(compareHosted(contract,list,preflight()).reviewRequired,true);
  }
  assert.throws(()=>compareHosted(contract,{...served(),nextCursor:'more'},preflight()),/pages/);
});
test('legacy and overbroad policies never pass even with all 61 schemas',()=>{
  const p=preflight();p.dotBridge.policy='routine-project-writes-v1';
  assert.equal(compareHosted(contract,served(),p).reviewRequired,true);
  const q=preflight();q.dotBridge.routineWrites.push('gh_subissue_link');
  assert.equal(compareHosted(contract,served(),q).reviewRequired,true);
  const r=preflight();delete r.dotBridge.conditionalApproval;
  assert.equal(compareHosted(contract,served(),r).reviewRequired,true);
});
test('revision, real preflight and surface identity are separate blockers',()=>{
  const data=input();data.runtime.commit='b'.repeat(40);
  assert.equal(verifySurface(data).reviewRequired,true);
  const next=input();next.preflight.details.live=false;
  assert.equal(verifySurface(next).reviewRequired,true);
  assert.throws(()=>verifySurface({...input(),surface:'other'}),/surface/);
});
