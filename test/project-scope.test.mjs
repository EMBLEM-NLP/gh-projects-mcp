import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifyItemScope, catalog, projectWindow} from '../lib/project-scope.mjs';
import {reportFallback} from '../lib/fallback-audit.mjs';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {createMcpServer} from '../lib/server-factory.mjs';
import {setBackendForTests,resetBackendForTests} from '../lib/gql.mjs';

const scope={projectId:'P',itemId:'I',fieldId:'F',owner:'org',number:4};
function data() {
  return {board:{id:'P',owner:{login:'Org'}, number:4},row:{id:'I',project:{id:'P'}},
    column:{id:'F',project:{id:'P'},isIssueField:false}};
}
test('scope uses live owner, project and both memberships, refusing ambiguous evidence',()=>{
  const query = ()=>({data:data()});
  assert.equal(verifyItemScope(query,scope,['ORG']).owner,'Org');
  for (const patch of [{itemId:'X'},{fieldId:'X'},{projectId:'X'},{owner:'other'},{number:3},{owner:undefined}])
    assert.throws(()=>verifyItemScope(query,{...scope,...patch}));
  for (const part of ['row','column']) {
    const d=data(); d[part].project.id='elsewhere';
    assert.throws(()=>verifyItemScope(()=>({data:d}),scope));
  }
  assert.throws(()=>verifyItemScope(query,scope,[]));
  assert.throws(()=>verifyItemScope(()=>({errors:[{}],data:data()}),scope));
});
test('field enumeration preserves organization source, options and fails on repeated cursors',()=>{
  let count=0;
  const fields=catalog(()=>({data:{repositoryOwner:{projectV2:{fields:{
    pageInfo:{hasNextPage:++count===1,endCursor:'next'},
    nodes:[{id:String(count),__typename:'ProjectV2MultiSelectField',isIssueField:true,multiSelectOptions:[{id:'o'}]}],
  }}}}}),'org',1);
  assert.equal(fields.length,2);
  assert.equal(fields[1].isIssueField,true);
  assert.equal(fields[1].options[0].id,'o');
  assert.throws(()=>catalog(()=>({data:{repositoryOwner:{projectsV2:{
    pageInfo:{hasNextPage:true,endCursor:'loop'},nodes:[{id:String(count++)}],
  }}}}),'org'),/cursor/);
});
test('project limit follows state filter and reports truncation',()=>{
  const p=[{closed:false},{closed:true},{closed:true}];
  assert.deepEqual(projectWindow(p,'closed',1),{projects:[p[1]],totalCount:2,truncated:true});
  assert.equal(projectWindow(p).projects.length,3);
});
test('fallback audit only emits known operation identifiers and backlog links',()=>{
  const lines=[];
  reportFallback('autoadd',{write:s=>lines.push(JSON.parse(s))});
  assert.equal(lines[0].event,'browser_fallback_required');
  assert.match(lines[0].tracking,/issues\/18$/);
  assert.throws(()=>reportFallback('untrusted input'));
});
test('MCP rejects a mismatched owner before writing and passes dates to status creation',async t=>{
  const calls=[];
  setBackendForTests({kind:'gh-cli',gql(q,...args){
    if(q.includes('ItemScope'))return {data:data()};
    calls.push(args);return {data:{createProjectV2StatusUpdate:{statusUpdate:{id:'ok'}}}};
  },gh(...args){calls.push(args);return {stdout:''};}});
  t.after(resetBackendForTests);
  const server=createMcpServer(),client=new Client({name:'test',version:'1'});
  const [a,b]=InMemoryTransport.createLinkedPair();
  await server.connect(b);await client.connect(a);
  t.after(async()=>{await client.close();await server.close()});
  const call=(name,args)=>client.callTool({name,arguments:args});
  const item={...scope,valueType:'single_select',value:'opt'};
  assert.ok((await call('gh_project_item_edit',{...item,owner:'wrong'})).isError);
  const status={projectId:'P',status:'ON_TRACK',startDate:'2026-12-10',targetDate:'2026-12-14'};
  assert.ok((await call('gh_status_update_create',{...status,startDate:'2026-12-15'})).isError);
  assert.equal(calls.length,0);
  assert.ok(!(await call('gh_status_update_create',status)).isError);
  assert.ok(calls[0].includes('sd=2026-12-10') && calls[0].includes('td=2026-12-14'));
  assert.ok(!(await call('gh_project_item_edit',item)).isError);
  assert.equal(calls.length,2);
});

import { compareHosted } from '../scripts/check-hosted-tools.mjs';
test('hosted readiness reports missing inputs and flags a legacy dual-mode write policy',()=>{
  const contract={tools:[{name:'gh_subissue_link',inputSchema:{properties:{apply:{type:'boolean'}}}}]};
  const served={tools:[{name:'gh_subissue_link',inputSchema:{properties:{}}}]};
  const result=compareHosted(contract,served,{dotBridge:{policy:'routine-project-writes-v1'}});
  assert.deepEqual(result.missingInputs,['gh_subissue_link.apply']);
  assert.ok(result.reviewRequired);
  assert.throws(()=>compareHosted(contract,{...served,nextCursor:'unfinished'}));
});
