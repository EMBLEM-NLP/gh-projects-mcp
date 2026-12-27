import test from 'node:test';
import assert from 'node:assert/strict';
import {schema} from '@octokit/graphql-schema';
import {buildSchema,parse,validate} from 'graphql';
import {inventoryPlan,compareInventory} from '../pilots/mobile-approval/private-export-inventory.mjs';

const updatedAt = '2026-01-01T00:00:00Z';
const repository = {id:'R_TEST',nameWithOwner:'FIXTURE/example'};
const target = {owner:'FIXTURE',organizationId:'O_TEST',projectId:'PVT_TEST',number:1,updatedAt,repositories:[repository]};
const project = {id:target.projectId,number:1,title:'Fixture',url:'https://github.com/orgs/FIXTURE/projects/1',closed:false,updatedAt};
const issue = {id:'I_A',__typename:'Issue',number:2,title:'A',issueState:'OPEN',repository,
  url:'https://github.com/FIXTURE/example/issues/2',subIssuesSummary:{completed:0,total:0,percentCompleted:0},
  parent:{id:'I_B',number:3,url:'https://github.com/FIXTURE/example/issues/3',repository}};
const pr = {id:'PR_C',__typename:'PullRequest',number:4,title:'C',prState:'MERGED',repository,
  url:'https://github.com/FIXTURE/example/pull/4'};
const update = {id:'U_1',status:'ON_TRACK',body:null,startDate:null,targetDate:null,createdAt:updatedAt,updatedAt};
const rows = {
  fields:[{id:'F_1',name:'Status',isIssueField:false,dataType:'SINGLE_SELECT',__typename:'ProjectV2SingleSelectField',
    options:[{id:'one',name:'Same'},{id:'two',name:'Same'}]}],
  views:[{id:'V_1',name:'Table',layout:'TABLE_LAYOUT',number:1,filter:null}],
  statusUpdates:[],
  items:[
    {id:'A',type:'ISSUE',content:issue,isArchived:false,status:{optionId:'one',name:'Same'}},
    {id:'B',type:'PULL_REQUEST',content:pr,isArchived:true,status:{optionId:'two',name:'Same'}},
    {id:'C',type:'DRAFT_ISSUE',content:{id:'DI',title:'D',__typename:'DraftIssue'},isArchived:false,status:null}
  ]
};
function fixture(input=rows) {
  const pages=[], pre={id:target.projectId,number:1,public:false};
  const report={project:{...project,owner:'FIXTURE'},scope:{archive:'all',statusField:'Status',statusAvailable:true,unavailableContent:0}};
  const archived = input.items.filter(x=>x.isArchived).length;
  for(const [key,list] of Object.entries(input)) {
    const totalCount=list.length;
    pre[key]={totalCount};
    report[key]={totalCount,complete:true,nodes:structuredClone(list)};
    for(let i=0;i<Math.max(totalCount,1);i++) {
      const pageInfo={hasNextPage:i+1<totalCount,endCursor:totalCount?'c'+i:null};
      const projectV2={...project,public:false,active:{totalCount:input.items.length-archived},archived:{totalCount:archived},
        [key]:{totalCount,nodes:list.slice(i,i+1),pageInfo}};
      pages.push({key,variables:{owner:'FIXTURE',number:1,cursor:i?'c'+(i-1):null},
        response:JSON.stringify({data:{organization:{id:'O_TEST',login:'FIXTURE',projectV2}}})});
    }
  }
  const first={preflight:JSON.stringify({data:{organization:{login:'FIXTURE',projectV2:pre}}}),pages,elapsedMs:400};
  const [a,b]=report.items.nodes;
  delete a.content.repository;
  delete a.content.parent.repository;
  delete b.content.repository;
  a.content.state='OPEN';
  delete a.content.issueState;
  b.content.state='MERGED';
  delete b.content.prState;
  return {first,second:structuredClone(first),report};
}
const compare = f => compareInventory(target,f.first,f.second,JSON.stringify(f.report));
const unavailable = f => assert.deepEqual(compare(f),{kind:'UNAVAILABLE'});
function edit(f,i,fn) {
  const page=f.second.pages[i], r=JSON.parse(page.response);
  const p=r.data.organization.projectV2;
  fn(p[page.key].nodes[0],p,r);
  page.response=JSON.stringify(r);
}

test('fixed read-only plans validate against the pinned GitHub schema',()=>{
  const github=buildSchema(schema.idl);
  const {pages,preflight}=inventoryPlan(target);
  for(const query of [preflight.query,...Object.values(pages)]) {
    const doc=parse(query);
    assert.deepEqual(validate(github,doc),[]);
    assert.equal(doc.definitions.length,1);
    assert.equal(doc.definitions[0].operation,'query');
  }
  assert.match(pages.items,/items\(first:1, after:\$cursor, archivedStates:\[ARCHIVED,NOT_ARCHIVED\]/);
});
test('both archives, zero updates, PR state and distinct status IDs',()=>{
  assert.deepEqual(compare(fixture()),{kind:'SYNTHETIC_MATCH',active:2,archived:1,statuses:[['one',1],['two',1],[null,1]],
    counts:{fields:1,views:1,statusUpdates:0,items:3},rows:5,projectionRequests:9,fitsCountBudget:true});
  assert.equal(compare(fixture({...rows,statusUpdates:[update]})).kind,'SYNTHETIC_MATCH');
});
for(const [name,index,mutate] of [
  ['partial errors',0,(x,p,r)=>r.errors=[{}]],
  ['unknown',0,x=>x.extra=1],
  ['org',1,(x,p,r)=>r.data.organization.id='O_OTHER'],
  ['project',2,(x,p)=>p.id='PVT_OTHER'],
  ['number',0,(x,p)=>p.number=2],
  ['timestamp',1,(x,p)=>p.updatedAt='2026-01-02T00:00:00Z'],
  ['closed',1,(x,p)=>p.closed=true],
  ['visibility',0,(x,p)=>p.public=true],
  ['missing page',3,(x,p)=>p.items.nodes=[]],
  ['truncation',3,(x,p)=>p.items.pageInfo.hasNextPage=false],
  ['cursor cycle',5,(x,p)=>p.items.pageInfo.endCursor='c0'],
  ['count drift',4,(x,p)=>p.items.totalCount=4],
  ['duplicate',5,x=>x.id='B'],
  ['archive totals',4,(x,p)=>p.archived.totalCount=0],
  ['issue repository',3,x=>x.content.repository.id='R_OTHER'],
  ['parent URL',3,x=>x.content.parent.url='https://github.com/OTHER/example/issues/3'],
  ['parent repository',3,x=>x.content.parent.repository.nameWithOwner='OTHER/example'],
  ['PR repository',4,x=>x.content.repository.id='R_OTHER'],
  ['PR URL',4,x=>x.content.url+='?other'],
  ['PR state',4,x=>x.content.prState='UNKNOWN'],
  ['unknown status',3,x=>x.status.optionId='missing'],
  ['ambiguous option',0,x=>x.options[1].id='one'],
  ['redacted',4,x=>x.content=null],
  ['response bytes',4,x=>x.content.title='x'.repeat(262144)]
]) test('rejects '+name+' even when both observations agree',()=>{
  const f=fixture();
  edit(f,index,mutate);
  f.first=structuredClone(f.second);
  unavailable(f);
});
test('changed projection, stale second snapshot, missing or replayed pages, timing',()=>{
  for(const mutate of [
    f=>f.report.items.nodes[0].content.title='altered',
    f=>edit(f,3,x=>x.content.title='changed'),
    f=>f.second.pages.pop(),
    f=>f.second.pages[4].variables.cursor='wrong',
    f=>f.second.elapsedMs=30000,
    f=>f.second=f.first,
    f=>f.report.fields.complete=false
  ]) {const f=fixture();mutate(f);unavailable(f);}
});
test('exact 20-request boundary and output limit',()=>{
  const views=Array.from({length:13},(_,i)=>({...rows.views[0],id:'V'+i,number:i+1}));
  assert.equal(compare(fixture({...rows,views:views.slice(0,12)})).projectionRequests,20);
  unavailable(fixture({...rows,views}));
  const f=fixture();
  assert.deepEqual(compareInventory(target,f.first,f.second,' '.repeat(524289)),{kind:'UNAVAILABLE'});
});

test('rejects internally impossible matching evidence across both snapshots and projection',()=>{
  for(const mutate of [
    x=>x.items[0].content.id=x.fields[0].id,
    x=>x.items[0].content.parent.id=x.items[2].content.id,
    x=>x.items[0].content.subIssuesSummary=null,
    x=>x.items[0].content.subIssuesSummary={total:2,completed:0,percentCompleted:100},
    x=>x.items[0].content.subIssuesSummary={total:4,completed:1,percentCompleted:99},
    x=>x.items[0].content.id=target.organizationId
  ]) {
    const x=structuredClone(rows);
    mutate(x);
    unavailable(fixture(x));
  }
});
test('allowlisted repository still requires exact organization owner',()=>{
  const x=structuredClone(rows);
  const foreign={id:'R_OTHER',nameWithOwner:'OTHER/example'};
  x.items[1].content.repository=foreign;
  x.items[1].content.url='https://github.com/OTHER/example/pull/4';
  const f=fixture(x);
  assert.deepEqual(compareInventory({...target,repositories:[repository,foreign]},f.first,f.second,
    JSON.stringify(f.report)),{kind:'UNAVAILABLE'});
});
