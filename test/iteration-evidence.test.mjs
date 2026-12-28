import test from 'node:test';
import assert from 'node:assert/strict';
import { compareIterationEvidence } from '../pilots/mobile-approval/swarm-fixtures/iteration-evidence.mjs';

const target = { projectId:'PVT_FIXTURE', fieldId:'PVTIF_FIXTURE', iterationId:'next',
  beforeTitle:'Next', afterTitle:'Release' };
function fixture() {
  const {projectId,fieldId} = target;
  const before = { projectId, fieldId, complete:true,
    configuration:{ duration:7, startDay:4,
      completedIterations:[{id:'old',title:'Previous',startDate:'2024-02-22',duration:7}],
      iterations:[{id:'next',title:'Next',startDate:'2024-02-29',duration:7},
        {id:'later',title:'Later',startDate:'2024-03-07',duration:5}] },
    active:{complete:true,totalCount:2,nodes:[
      {id:'PVTI_ONE',isArchived:false,fieldId,complete:true,iterationId:null},
      {id:'PVTI_TWO',isArchived:false,fieldId,complete:true,iterationId:'later'}]},
    archived:{complete:true,totalCount:1,nodes:[
      {id:'PVTI_THREE',isArchived:true,fieldId,complete:true,iterationId:'old'}]} };
  const after = structuredClone(before);
  after.configuration.iterations[0].title = target.afterTitle;
  return {before,after};
}

test('observes only the exact unassigned active title change across a leap day',()=>{
  const {before,after} = fixture();
  const copy = structuredClone({before,after});
  assert.equal(compareIterationEvidence(target,before,after),'MATCH');
  assert.deepEqual({before,after},copy);
  for (const state of [before,after]) {
    state.archived = {complete:true,totalCount:0,nodes:[]};
    state.configuration.iterations[1].startDate = '2024-03-10';
  }
  assert.equal(compareIterationEvidence(target,before,after),'MATCH');
});

for (const [name,change] of Object.entries({
  project:s=>s.projectId='PVT_OTHER',
  field:s=>s.fieldId='PVTIF_OTHER',
  incomplete:s=>s.complete=false,
  'missing completed':s=>delete s.configuration.completedIterations,
  'missing archived':s=>delete s.archived,
  'missing active':s=>delete s.active,
  'bad cadence':s=>s.configuration.duration=0,
  'bad weekday':s=>s.configuration.startDay=8,
  'invalid calendar day':s=>s.configuration.iterations[0].startDate='2024-02-30',
  'invalid leap day':s=>s.configuration.completedIterations[0].startDate='2023-02-29',
  'fractional duration':s=>s.configuration.iterations[0].duration=1.5,
  'zero duration':s=>s.configuration.completedIterations[0].duration=0,
  'completed overlap':s=>s.configuration.completedIterations[0].duration++,
  'active overlap':s=>s.configuration.iterations[1].startDate='2024-03-06',
  'repeated period':s=>s.configuration.completedIterations[0].id='later',
  'duplicate target':s=>s.configuration.iterations.push({...s.configuration.iterations[0],startDate:'2024-04-01'}),
  'completed target':s=>s.configuration.completedIterations.push(s.configuration.iterations.shift()),
  'extra property':s=>s.configuration.iterations[1].unknown=true,
  'unavailable archived':s=>s.archived.complete=false,
  'count drift':s=>s.active.totalCount++,
  'incomplete assignment':s=>s.archived.nodes[0].complete=false,
  'archived target assignment':s=>s.archived.nodes[0].iterationId='next',
  'active target assignment':s=>s.active.nodes[0].iterationId='next',
  'unknown assignment':s=>s.active.nodes[0].iterationId='unknown',
  'missing assignment':s=>delete s.active.nodes[0].iterationId,
  'wrong field assignment':s=>s.active.nodes[0].fieldId='PVTIF_OTHER',
  'duplicate item across archives':s=>s.archived.nodes[0].id='PVTI_ONE',
  'noncanonical item ID':s=>s.active.nodes[0].id='I_ONE',
  'wrong archive':s=>s.archived.nodes[0].isArchived=false,
})) test('UNKNOWN even when both observations agree on '+name,()=>{
  const {before,after}=fixture();
  change(before);
  change(after);
  assert.equal(compareIterationEvidence(target,before,after),'UNKNOWN');
});

test('any collateral change or missing proposed title prevents a match',()=>{
  for (const change of [
    s=>s.configuration.iterations[0].title='Next',
    s=>s.configuration.iterations[0].title='Other',
    s=>s.configuration.iterations[1].duration--,
    s=>s.configuration.iterations[1].startDate='2024-03-08',
    s=>s.configuration.iterations.reverse(),
    s=>s.configuration.completedIterations[0].title='Revised',
    s=>s.configuration.startDay++,
    s=>s.configuration.duration++,
    s=>s.active.nodes[0].iterationId='old',
    s=>s.archived.nodes[0].iterationId=null,
    s=>s.archived.nodes[0].id='PVTI_NEW',
    s=>s.active.nodes.reverse(),
  ]) {
    const {before,after}=fixture();
    change(after);
    assert.equal(compareIterationEvidence(target,before,after),'UNKNOWN');
  }
});

test('rejects missing, ambiguous or no-op proposals',()=>{
  const {before,after}=fixture();
  for (const invalid of [null,{}, {...target,iterationId:'absent'}, {...target,extra:true},
    {...target,beforeTitle:'Release'}, {...target,afterTitle:'   '}]) {
    assert.equal(compareIterationEvidence(invalid,before,after),'UNKNOWN');
  }
  assert.equal(compareIterationEvidence(target,after,after),'UNKNOWN');
});
