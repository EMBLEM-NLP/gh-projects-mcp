import test from 'node:test';
import assert from 'node:assert/strict';
import {comparePrEvidence} from '../pilots/mobile-approval/swarm-fixtures/pr-evidence.mjs';

const repository = {id:'R_FIX',nameWithOwner:'Example/example'};
const refs = {headRef:'refs/heads/topics/test',headSha:'a'.repeat(40),
  baseRef:'refs/heads/main',baseSha:'b'.repeat(40)};
const result = 'c'.repeat(40);
const at = n => '2026-01-01T00:00:0'+n+'Z';
function fixture(method='merge') {
  const isDraft = method === 'draft';
  const target = {repository:{...repository},prId:'PR_FIX',number:7,...refs,method,resultSha:isDraft?null:result};
  const pr = {headRepositoryId:'R_FIX',baseRepositoryId:'R_FIX',prId:'PR_FIX',number:7,...refs,
    state:'OPEN',isDraft,mergedAt:null,mergeCommit:null};
  function read(n,kind,value) {
    return {observationId:'read'+n,observedAt:at(n),repository:{...repository},kind,value:{...value}};
  }
  const e = {
    before:read(1,'pullRequest',pr),
    beforeRefs:read(2,'branches',refs),
    after:read(4,'pullRequest',isDraft?pr:{...pr,state:'MERGED',baseSha:result,mergedAt:at(3),mergeCommit:result}),
    afterRefs:read(5,'branches',isDraft?refs:{...refs,baseSha:result})
  };
  const ancestry = (n,ancestor) => read(n,'ancestry',{ancestor,descendant:result,isAncestor:true});
  if (!isDraft) e.baseAncestry=ancestry(6,refs.baseSha);
  if (method==='merge') e.headAncestry=ancestry(7,refs.headSha);
  return [target,e];
}

for (const method of ['draft','merge','squash','rebase']) {
  test(method+' exact same-repository observations',()=>{
    const [t,e]=fixture(method);
    assert.equal(comparePrEvidence(t,e),'MATCH');
    for (const key of Object.keys(e)) {
      const missing=structuredClone(e);
      delete missing[key];
      assert.equal(comparePrEvidence(t,missing),'UNKNOWN');
    }
  });
}
for (const [name,change] of Object.entries({
  foreignId:e=>e.after.repository.id='R_OTHER',
  foreignName:e=>e.beforeRefs.repository.nameWithOwner='Other/example',
  fork:e=>e.before.value.headRepositoryId='R_FORK',
  foreignBase:e=>e.after.value.baseRepositoryId='R_OTHER',
  pr:e=>e.after.value.prId='PR_OTHER',
  number:e=>e.before.value.number=8,
  head:e=>e.after.value.headSha=result,
  base:e=>e.before.value.baseSha=result,
  staleBranch:e=>e.afterRefs.value.baseSha=refs.baseSha,
  renamed:e=>e.afterRefs.value.headRef='refs/heads/new',
  branchOnly:e=>e.before.kind='branches',
  missing:e=>delete e.after.value.headRef,
  deletion:e=>e.afterRefs.value.headSha=null,
  spoof:e=>e.after.value.extra=true,
  reused:e=>e.afterRefs.observationId=e.before.observationId,
  sameTime:e=>e.afterRefs.observedAt=e.after.observedAt,
  impossible:e=>e.before.observedAt='2025-02-29T00:00:00Z',
  reversed:e=>e.after.value.mergedAt=at(1),
  differentResult:e=>e.after.value.mergeCommit=refs.baseSha,
  foreignAncestry:e=>e.baseAncestry.repository.id='R_OTHER',
  headAncestor:e=>e.headAncestry.value.ancestor=refs.baseSha,
  wrongAncestor:e=>e.baseAncestry.value.ancestor=refs.headSha,
  wrongDescendant:e=>e.baseAncestry.value.descendant=refs.headSha,
  noAncestry:e=>e.baseAncestry.value.isAncestor=false
})) test('reject '+name,()=>{
  const [t,e]=fixture();
  change(e);
  assert.equal(comparePrEvidence(t,e),'UNKNOWN');
});
test('consistent but malformed bindings never match',()=>{
  for (const [key,value] of [['headSha','a'.repeat(39)],['baseSha','0'.repeat(40)],
    ['headRef','refs/heads/topic..tmp'],['baseRef','refs/tags/main'],['headRef',refs.baseRef]]) {
    const [t,e]=fixture('draft');
    t[key]=value;
    for(const r of Object.values(e)) r.value[key]=value;
    assert.equal(comparePrEvidence(t,e),'UNKNOWN');
  }
});
test('malformed records cannot run getters or timestamp coercion',()=>{
  let touched=false;
  function trap() { touched=true; throw Error(); }
  for (const change of [
    e=>e.after.value=new Proxy(e.after.value,{getOwnPropertyDescriptor:trap}),
    e=>Object.defineProperty(e.after.value,'mergedAt',{get:trap}),
    e=>e.after.observedAt={valueOf:trap},
  ]) {
    const [t,e]=fixture();
    change(e);
    assert.equal(comparePrEvidence(t,e),'UNKNOWN');
  }
  assert.equal(touched,false);
});
