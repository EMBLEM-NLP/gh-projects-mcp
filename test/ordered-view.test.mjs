import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOrderedView } from '../lib/ordered-view.mjs';
import { makeViewCreateHandler, makeViewEditHandler } from '../lib/tools-views-graphql.mjs';

const spec = {
  owner:'team',number:1,name:'Sorted',layout:'table',visibleFieldIds:['F1','F2'],groupByFieldId:'F1',
  sortBy:[{fieldId:'F1',direction:'asc'},{fieldId:'F2',direction:'desc'}],
};
const conn = nodes => ({nodes, totalCount:nodes.length, pageInfo:{hasNextPage:false}});
function fixture(kind='github-api') {
  const calls = [];
  const fields = [{id:'F1',databaseId:31},{id:'F2',databaseId:32}];
  const project = {id:'P',number:1,views:conn([]),fields:conn(fields)};
  const scope = {__typename:'Organization',login:'Team',projectV2:project};
  const view = {id:'V',number:5,name:'Sorted',layout:'TABLE_LAYOUT',
    configuration:{visibleFields:conn(fields)},groupByFields:conn([fields[0]]),
    sortByFields:conn(fields.map((field,i)=>({field,direction:i?'DESC':'ASC'})))};
  const created = {node_id:'V', number:5};
  const backend = {
    kind, apiUrl:'https://api.github.com', headers:()=>({}),
    gql(query) {
      if (query.includes('repositoryOwner')) return {data:{repositoryOwner:scope}};
      assert.match(query,/sortByFields/);
      return {data:{node:{view}}};
    },
    request({url,body,method,headers}) {
      assert.equal(method,'POST');
      assert.equal(headers['X-GitHub-Api-Version'],'2026-03-10');
      calls.push({path:new URL(url).pathname,body});
      return created;
    },
    spawn(cmd,args,options) {
      assert.equal(cmd,'gh');
      assert.equal(args[0],'api');
      assert.deepEqual(args.slice(-2),['--input','-']);
      calls.push({path:args[1],body:JSON.parse(options.input)});
      return {status:0, stdout:JSON.stringify(created)};
    },
  };
  return {backend,project,scope,view,calls};
}

for (const kind of ['github-api','gh-cli']) test(kind+' creates and verifies a multi-sort view without browser access', () => {
  const {backend,calls} = fixture(kind);
  const receipt = createOrderedView(backend,spec);
  assert.deepEqual(calls,[{path:'/orgs/Team/projectsV2/1/views',body:{
    name:'Sorted',layout:'table',visible_fields:[31,32],group_by:[31],sort_by:[[31,'asc'],[32,'desc']],
  }}]);
  assert.equal(receipt.verified,true);
  assert.equal(receipt.view.showHierarchy,null);
});

test('user board columns use the scoped users route and verify the vertical group',()=>{
  const {backend,scope,view,calls}=fixture();
  scope.__typename='User';
  view.layout='BOARD_LAYOUT';
  view.verticalGroupByFields=conn([{id:'F2'}]);
  createOrderedView(backend,{...spec,layout:'board',verticalGroupByFieldId:'F2'});
  assert.equal(calls[0].path,'/users/Team/projectsV2/1/views');
  assert.deepEqual(calls[0].body.vertical_group_by,[32]);
});

test('reject scope drift, duplicate views, missing fields and incomplete lookups before writing',()=>{
  for (const change of [
    f=>{f.scope.login='other';},
    f=>{f.project.number=4;},
    f=>{f.project.views=conn([{id:'old',name:' SORTED '}]);},
    f=>{f.project.fields.nodes[1].databaseId=null;},
    f=>{f.project.views.pageInfo.hasNextPage=true;},
    f=>{f.project.fields.totalCount=200;},
  ]) {
    const f=fixture();
    change(f);
    assert.throws(()=>createOrderedView(f.backend,spec),/No write attempted/);
    assert.equal(f.calls.length,0);
  }
});

test('fail verification on dropped sort, incomplete readback or wrong direction without a second write',()=>{
  for (const change of [v=>{v.sortByFields=null;},v=>{v.sortByFields.pageInfo.hasNextPage=true;},v=>{v.sortByFields.nodes[1].direction='ASC';}]) {
    const {backend,calls,view}=fixture();
    change(view);
    assert.throws(()=>createOrderedView(backend,spec),/attempted once/);
    assert.equal(calls.length,1);
  }
});

test('unsupported hierarchy or existing sort changes fail before partial writes',async()=>{
  for (const display of [{showHierarchy:false},{sortBy:spec.sortBy}]) {
    const api={readProject(){throw new Error('unexpected query');}};
    const batch=await makeViewCreateHandler({api})({views:[{name:'A'},{name:'B',...display}],pruneGhostViews:true});
    const edit=await makeViewEditHandler({api})({viewName:'A',name:'Renamed',...display});
    for (const result of [batch,edit]) {
      assert.equal(result.isError,true);
      assert.match(result.content[0].text,/capability_unavailable/);
    }
  }
});

test('accept documented REST example value wrapper and verify the resulting view',()=>{
  const {backend}=fixture();
  const request=backend.request;
  backend.request=args=>({value:request(args)});
  assert.equal(createOrderedView(backend,spec).verified,true);
});
