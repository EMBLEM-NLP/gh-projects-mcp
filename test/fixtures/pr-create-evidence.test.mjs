import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareDraftCreation as compare} from './pr-create-evidence.mjs';
const repo={id:'R_fixture',nameWithOwner:'fixture/demo'};
const expected={headRef:'refs/heads/topic',baseRef:'refs/heads/main',
  headSha:'a'.repeat(40),baseSha:'b'.repeat(40),title:'Example',body:'Body'};
const returned={prId:'PR_new',number:2};
const created={...expected,...returned,headRepositoryId:repo.id,baseRepositoryId:repo.id,isDraft:true,state:'OPEN'};
const peer={...created,prId:'PR_peer',number:1,state:'CLOSED'};
const rows=(...nodes)=>({complete:true,totalCount:nodes.length,nodes});
const before={observationId:'one',observedAt:1,repository:repo,allStates:true,
  refs:rows({ref:expected.headRef,sha:expected.headSha},{ref:expected.baseRef,sha:expected.baseSha}),
  pulls:rows(peer)};
const after={...structuredClone(before),observationId:'two',observedAt:2,pulls:rows(created,structuredClone(peer))};
test('one new same-repo draft',()=>assert.equal(compare(repo,expected,returned,before,after),'MATCH'));
for(const [name,edit] of Object.entries({
  foreign:s=>s.repository.id='R_other',name:s=>s.repository.nameWithOwner='other/demo',
  missing:s=>s.pulls.complete=false,scope:s=>s.allStates=false,count:s=>s.pulls.totalCount++,
  active:s=>s.pulls.nodes[0].isDraft=false,closed:s=>s.pulls.nodes[0].state='CLOSED',
  head:s=>s.pulls.nodes[0].headSha='c'.repeat(40),base:s=>s.pulls.nodes[0].baseRef='refs/heads/test',
  fork:s=>s.pulls.nodes[0].headRepositoryId='R_fork',body:s=>s.pulls.nodes[0].body='',
  title:s=>s.pulls.nodes[0].title='changed',peer:s=>s.pulls.nodes[1].title='changed',
  identity:s=>s.pulls.nodes[0].prId='PR_other',duplicate:s=>s.pulls.nodes[0].prId='PR_peer',
  number:s=>s.pulls.nodes[0].number=1,ref:s=>s.refs.nodes[0].sha='c'.repeat(40),
  partial:s=>s.refs.complete=false,reused:s=>s.observationId='one',stale:s=>s.observedAt=1,
  more:s=>{s.pulls.nodes.push({...peer,prId:'PR_extra',number:3});s.pulls.totalCount++;}
}))test(name,()=>{
  const s=structuredClone(after);edit(s);
  assert.equal(compare(repo,expected,returned,before,s),'UNKNOWN');
});
for(const [name,change] of Object.entries({
  existing:s=>s.pulls.nodes.at(-1).state='OPEN',
  ambiguous:s=>{s.refs.nodes.push(s.refs.nodes[0]);s.refs.totalCount++;},
  absent:s=>s.refs=rows(),unknown:s=>s.pulls.complete=false
}))test(name,()=>{
  const a=structuredClone(before),b=structuredClone(after);change(a);change(b);
  assert.equal(compare(repo,expected,returned,a,b),'UNKNOWN');
});
test('untrusted accessor never evaluated',()=>{
  let read=false;
  const s={...after,get observationId(){read=true;return 'two';}};
  assert.equal(compare(repo,expected,returned,before,s),'UNKNOWN');
  assert.equal(read,false);
});
