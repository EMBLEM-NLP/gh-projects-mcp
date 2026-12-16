import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareProjectOperation, dispatchProjectOperation, routineWrites, candidateRoutineWrites } from '../lib/project-operation-policy.mjs';

const project = {owner:'EMBLEM-NLP',number:1};
const create = { owner:project.owner, title:'canary' };
const pair = {parentNodeId:'P',childNodeId:'C'};
const approved = () => true;
const verified = async () => ({allowed:true,fingerprint:'fixture:identity:target'});
function fixture() {
  const calls=[];
  return {calls, hooks:{resolveScope:verified,approve:approved,invoke:async(name,args)=>{calls.push({name,args});return 'ok';}}};
}
test('candidate has only five new routine operations, native pair is separately conditional',()=>{
  assert.equal(routineWrites.length,12);
  assert.equal(candidateRoutineWrites.length,5);
  for(const name of ['gh_project_delete','gh_project_field_delete','gh_project_item_delete','gh_pr_merge','gh_project_collaborator_set','gh_project_workflow_autoadd_configure','gh_subissue_unlink','gh_project_export','unknown'])
    assert.throws(()=>prepareProjectOperation(name,{}),/locked/);
});
test('metadata, repo link, and views refuse lifecycle, access, pruning and browser paths',()=>{
  for(const [name,args] of [
    ['gh_project_edit',{...project,visibility:'PUBLIC'}],
    ['gh_project_edit',{...project,closed:false}],
    ['gh_project_edit',{...project}],
    ['gh_project_link',{...project,team:'EMBLEM-NLP/team'}],
    ['gh_project_link',{...project,repo:'other/repo'}],
    ['gh_project_view_create',{...project,views:[{name:'canary'}],pruneGhostViews:true}],
    ['gh_project_view_create',{...project,views:[{name:'canary',groupBy:'Status'}]}],
    ['gh_project_view_edit',{...project,viewName:'canary',groupBy:'Status'}],
    ['gh_project_create',{...create,approved:true}],
    ['gh_subissue_link',{...pair,apply:'true'}],
    ['gh_subissue_link',{parentNodeId:'P',childNodeId:'P'}],
  ]) assert.throws(()=>prepareProjectOperation(name,args),/denied/);
});
test('all new routine operations prepare without browser, require approval and immutable payload',async()=>{
  for(const [name,args] of [
    ['gh_project_create',create],
    ['gh_project_edit',{...project,description:'canary'}],
    ['gh_project_link',{...project,repo:'EMBLEM-NLP/example'}],
    ['gh_project_draft_convert',{itemId:'I',repoOwner:'EMBLEM-NLP',repo:'example'}],
    ['gh_project_field_create',{...project,name:'Canary',dataType:'TEXT'}],
  ]) {
    const f=fixture();
    await assert.rejects(dispatchProjectOperation(name,args,{...f.hooks,approve:undefined}),/approval required/);
    assert.equal(f.calls.length,0);
    await dispatchProjectOperation(name,args,{...f.hooks,approve:p=>{
      assert.ok(Object.isFrozen(p.arguments)); assert.deepEqual(p.arguments,args);
      return true;
    }});
    assert.equal(f.calls.length,1);
  }
});
test('scope resolution fails closed, changed target after approval never invokes',async()=>{
  const f=fixture();
  await assert.rejects(dispatchProjectOperation('gh_project_create',create,{...f.hooks,resolveScope:async()=>({allowed:false})}),/scope not verified/);
  let count=0;
  await assert.rejects(dispatchProjectOperation('gh_project_create',create,{...f.hooks,resolveScope:async()=>({allowed:true,fingerprint:String(++count)})}),/scope changed/);
  await assert.rejects(dispatchProjectOperation('gh_project_create',create,{...f.hooks,approve:()=>false}),/approval required/);
  assert.equal(f.calls.length,0);
});
test('sub-issue preview requires verified scope but not write approval; apply binds exact pair',async()=>{
  const f=fixture();
  for(const args of [pair,{...pair,apply:false}]) await dispatchProjectOperation('gh_subissue_link',args,{...f.hooks,approve:()=>{throw Error('preview requested approval');}});
  await assert.rejects(dispatchProjectOperation('gh_subissue_link',{...pair,apply:true},{...f.hooks,approve:undefined}),/approval required/);
  await dispatchProjectOperation('gh_subissue_link',{...pair,apply:true},{...f.hooks,approve:p=>p.arguments.parentNodeId==='P'&&p.arguments.childNodeId==='C'&&p.arguments.apply===true});
  assert.equal(f.calls.length,3);
});
