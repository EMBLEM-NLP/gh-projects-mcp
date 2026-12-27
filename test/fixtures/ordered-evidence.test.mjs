import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareOrderedCreation as compare} from './ordered-evidence.mjs';
const project={ownerId:'O',owner:'fixture',projectId:'P',number:1};
const expected={name:'Ordered',layout:'board',filter:'',visibleFieldIds:['F','G'],
  groupByFieldIds:['F'],verticalGroupByFieldIds:[],sortBy:[{fieldId:'G',direction:'asc'},{fieldId:'F',direction:'desc'}]};
const returned={node_id:'V3',number:3};
const rows=(...nodes)=>({complete:true,totalCount:nodes.length,nodes});
const view=n=>({...structuredClone(expected),name:n===3?'Ordered':'Peer'+n,id:'V'+n,number:n,settingsComplete:true});
const before={observationId:'one',observedAt:1,project,fields:rows({id:'F',digest:'1'.repeat(64)},
  {id:'G',digest:'2'.repeat(64)}),items:rows({id:'I',digest:'3'.repeat(64)}),views:rows(view(1),view(2))};
const after={...structuredClone(before),observationId:'two',observedAt:2,views:rows(view(1),view(2),view(3))};
test('ordered append only',()=>assert.equal(compare(project,expected,returned,before,after),'MATCH'));
for(const [name,edit] of Object.entries({
  foreign:s=>s.project.number++,incomplete:s=>s.items.complete=false,count:s=>s.views.totalCount++,
  duplicate:s=>s.views.nodes[2].id='V1',number:s=>s.views.nodes[2].number=1,
  duplicateName:s=>s.views.nodes[2].name='PEER1',order:s=>s.views.nodes.reverse(),
  collateral:s=>s.items.nodes[0].digest='4'.repeat(64),field:s=>s.fields.nodes.reverse(),
  peer:s=>s.views.nodes[0].filter='changed',defaults:s=>delete s.views.nodes[2].filter,
  sort:s=>s.views.nodes[2].sortBy.reverse(),group:s=>s.views.nodes[2].groupByFieldIds=[],
  visible:s=>s.views.nodes[2].visibleFieldIds.reverse(),partial:s=>s.views.nodes[0].settingsComplete=false,
  receipt:s=>s.views.nodes[2].id='OTHER',stale:s=>s.observedAt=1,
  omitted:s=>s.views.nodes.pop(),extra:s=>s.views.nodes[2].unknown=true
}))test(name,()=>{
  const s=structuredClone(after);edit(s);
  assert.equal(compare(project,expected,returned,before,s),'UNKNOWN');
});
test('matching but unsupported settings and ambiguous sort rejected',()=>{
  for(const change of [{layout:'roadmap'},{sortBy:[expected.sortBy[0],expected.sortBy[0]]},
    {visibleFieldIds:['missing']},{groupByFieldIds:[],sortBy:[]}]){
    const s=structuredClone(after);Object.assign(s.views.nodes[2],change);
    assert.equal(compare(project,{...expected,...change},returned,before,s),'UNKNOWN');
  }
});
test('untrusted accessor never evaluated',()=>{
  let read=false;
  const s={...after,get observationId(){read=true;return 'two';}};
  assert.equal(compare(project,expected,returned,before,s),'UNKNOWN');
  assert.equal(read,false);
});

for(const [kind,collision] of Object.entries({owner:'O',project:'P',field:'F',item:'I'})){
  test('new view and returned receipt both reuse '+kind+' ID',()=>{
    const s=structuredClone(after);
    s.views.nodes[2].id=collision;
    assert.equal(compare(project,expected,{...returned,node_id:collision},before,s),'UNKNOWN');
  });
}
for(const [pair,change] of Object.entries({
  ownerProject:s=>s.project.ownerId='P',
  ownerField:s=>s.project.ownerId='F',
  ownerItem:s=>s.project.ownerId='I',
  projectField:s=>s.project.projectId='G',
  projectItem:s=>s.project.projectId='I',
  fieldItem:s=>s.items.nodes[0].id='F',
  peerField:s=>s.views.nodes[0].id='F'
})){
  test('stable collateral collision '+pair,()=>{
    const a=structuredClone(before),b=structuredClone(after);
    change(a);change(b);
    assert.equal(compare(a.project,expected,returned,a,b),'UNKNOWN');
  });
}
