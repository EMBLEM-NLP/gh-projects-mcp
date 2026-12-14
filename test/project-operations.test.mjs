import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerProjectOperationsTools } from '../lib/tools-project-operations.mjs';

const target = {projectId:'P', workflowNumber:4, workflowId:'W', confirm:true};
const one = workflow => ({data:{node:{id:'P',workflow}}});
const workflow = one({id:'W',number:4,project:{id:'P'}});
const deleted = {data:{deleteProjectV2Workflow:{deletedWorkflowId:'W',projectV2:{id:'P'}}}};
const page = (id, cursor) => ({data:{node:{id:'P',page:{
  nodes:[{id}], totalCount:2, pageInfo:{hasNextPage:!!cursor,endCursor:cursor},
}}}});
function mock(...responses) {
  const calls = [], tools = {};
  registerProjectOperationsTools({tool(name, _, schema, run) { tools[name] = run; }}, (...args) => {
    calls.push(args);
    return responses.shift();
  });
  return {calls, async call(name, args = target) {
    const response = await tools['gh_' + name](args);
    if (response.isError) throw new Error(response.content[0].text);
    return JSON.parse(response.content[0].text);
  }};
}

test('workflow list follows explicit cursor and view checks the board', async () => {
  const {calls,call} = mock(page('W','c1'),page('V',null),workflow,one(null));
  const first = await call('project_workflow_list',{projectId:'P',pageSize:1});
  assert.equal(first.nextCursor, 'c1');
  const last = await call('project_workflow_list',{projectId:'P',cursor:first.nextCursor});
  assert.equal(last.hasNextPage, false);
  assert.ok(calls[1].includes('after=c1'));
  assert.equal((await call('project_workflow_view')).id,'W');
  await assert.rejects(call('project_workflow_view'),/not found/);
});
test('status updates preserve array shape across pages and expose manual page mode', async () => {
  const {calls,call} = mock(page('A','c1'),page('B',null),page('A','c1'));
  assert.deepEqual(await call('status_update_list'),[{id:'A'},{id:'B'}]);
  assert.ok(calls[1].includes('after=c1'));
  assert.equal((await call('status_update_list',{projectId:'P',pageSize:1})).totalCount,2);
});
test('partial, unsupported and stuck reads are never treated as empty', async () => {
  const {call} = mock({errors:[{message:'unknown field'}]},one(null),page('A','c1'),page('B','c1'));
  await assert.rejects(call('project_workflow_list'),/schema/);
  await assert.rejects(call('project_workflow_list'),/Incomplete/);
  await assert.rejects(call('status_update_list'),/cursor/);
});
test('deletion requires explicit confirmation and verified identity before mutation', async () => {
  const {calls,call} = mock(workflow,one({...workflow.data.node.workflow,project:{id:'OTHER'}}));
  await assert.rejects(call('project_workflow_delete',{...target,confirm:false}),/confirm:true/);
  assert.equal(calls.length,0);
  await assert.rejects(call('project_workflow_delete',{...target,workflowId:'OTHER'}),/does not match/);
  await assert.rejects(call('project_workflow_delete'),/identity/);
  assert.ok(calls.every(([doc])=>doc.startsWith('query')));
});
test('deletion requires matching mutation receipt and independent readback', async () => {
  const {calls,call} = mock(workflow,deleted,one(null),workflow,deleted,workflow,workflow,deleted,{errors:[{}]});
  assert.equal((await call('project_workflow_delete')).verified,true);
  await assert.rejects(call('project_workflow_delete'),/unverified/);
  await assert.rejects(call('project_workflow_delete'),/unverified/);
  assert.equal(calls.filter(([doc])=>doc.startsWith('mutation')).length,3);
});
