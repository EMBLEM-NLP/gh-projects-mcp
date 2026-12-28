import test from 'node:test';
import assert from 'node:assert/strict';
import {compareItemTransition} from '../pilots/mobile-approval/swarm-fixtures/item-transition-evidence.mjs';

const repository = {id:'R_EXAMPLE',nameWithOwner:'FIXTURE/example'};
const scope = {owner:'FIXTURE',organizationId:'O_FIX',projectId:'PVT_FIX',number:1,repositories:[repository]};
const time = '2026-01-01T00:00:00Z';
const draft = {type:'DRAFT_ISSUE',id:'DI_S',title:'Draft'};
const issue = {type:'ISSUE',id:'I_S',title:'Issue',repository,number:3,state:'OPEN',
  url:'https://github.com/FIXTURE/example/issues/3'};
const pr = {type:'PULL_REQUEST',id:'PR_S',title:'Change',repository,number:4,state:'MERGED',
  url:'https://github.com/FIXTURE/example/pull/4'};
function item(id,isArchived,{type,repository:_repo,...content}) {
  content.__typename = {ISSUE:'Issue',PULL_REQUEST:'PullRequest',DRAFT_ISSUE:'DraftIssue'}[type];
  if(type==='ISSUE') Object.assign(content,{parent:null,subIssuesSummary:{completed:0,total:0,percentCompleted:0}});
  return {id,type,isArchived,content,status:null};
}
function report(nodes,updatedAt) {
  const section = nodes => ({complete:true,totalCount:nodes.length,nodes});
  return {
    project:{owner:scope.owner,id:scope.projectId,title:'Test',number:1,closed:false,updatedAt,
      url:'https://github.com/orgs/FIXTURE/projects/1'},
    scope:{archive:'all',statusField:'Status',statusAvailable:true,unavailableContent:0},
    fields:section([{id:'F_S',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,
      __typename:'ProjectV2SingleSelectField',options:[{id:'O_1',name:'Todo'}]}]),
    views:section([]),statusUpdates:section([]),items:section(nodes)
  };
}

// Encode fabricated observations in the existing inventory fixture format.
function transcript(input) {
  const {project,fields,views,statusUpdates,items}=structuredClone(input);
  delete project.owner;
  const totals={id:project.id,number:1,public:false}, pages=[];
  const archived=items.nodes.filter(x=>x.isArchived).length;
  for(const {content} of items.nodes) {
    if(content.__typename==='DraftIssue') continue;
    content.repository=repository;
    content[content.__typename==='Issue'?'issueState':'prState']=content.state;
    delete content.state;
  }
  for(const [key,{nodes,totalCount}] of Object.entries({fields,views,statusUpdates,items})) {
    totals[key]={totalCount};
    for(let i=0;i<Math.max(1,totalCount);i++) {
      const pageInfo={hasNextPage:i+1<totalCount,endCursor:totalCount?'cursor'+i:null};
      const projectV2={...project,public:false,archived:{totalCount:archived},
        active:{totalCount:items.totalCount-archived},[key]:{totalCount,pageInfo,nodes:nodes.slice(i,i+1)}};
      const organization={login:scope.owner,id:scope.organizationId,projectV2};
      pages.push({key,variables:{owner:scope.owner,number:1,cursor:i?'cursor'+(i-1):null},
        response:JSON.stringify({data:{organization}})});
    }
  }
  const organization={login:scope.owner,projectV2:totals};
  return {preflight:JSON.stringify({data:{organization}}),pages,elapsedMs:10};
}
function fixture(content=issue,action='archive',edit=()=>{},afterUpdatedAt='2026-01-01T00:00:01Z') {
  const target={scope,beforeUpdatedAt:time,afterUpdatedAt,action,itemId:'PVTI_S',content};
  const a=report([item('PVTI_X',false,{...draft,id:'DI_X'}),item('PVTI_S',action==='remove',content),
    item('PVTI_Y',true,{...draft,id:'DI_Y'})],time);
  const b=structuredClone(a);
  b.project.updatedAt=afterUpdatedAt;
  if(action==='archive') b.items.nodes[1].isArchived=true;
  else { b.items.nodes.splice(1,1); b.items.totalCount--; }
  edit(a,b);
  function sample(n,value) {
    return {observationId:'read'+n,observedAt:new Date(Date.parse(time)+n*300).toISOString(),value};
  }
  function side(r,n) {
    return {first:sample(n,transcript(r)),second:sample(n+1,transcript(r)),projection:JSON.stringify(r),
      underlying:content.type==='DRAFT_ISSUE'?null:sample(n+2,{complete:true,content:structuredClone(content)})};
  }
  return structuredClone([target,side(a,1),side(b,4)]);
}
const unknown = f => assert.deepEqual(compareItemTransition(...f),
  {kind:'UNKNOWN',membership:'UNKNOWN',underlying:'UNKNOWN'});
for(const c of [issue,pr,draft]) for(const action of ['archive','remove']) {
  test(c.type+' '+action+' distinguishes membership and record fate',()=>{
    const f=fixture(c,action), copy=structuredClone(f);
    const unresolved=c===draft && action==='remove';
    assert.deepEqual(compareItemTransition(...f),{kind:unresolved?'UNKNOWN':'MATCH',
      membership:action==='archive'?'ARCHIVED':'REMOVED',
      underlying:unresolved?'UNKNOWN':c===draft?'DRAFT_RETAINED':'RECORD_RETAINED'});
    assert.deepEqual(f,copy);
  });
}
test('same source second still requires distinct ordered reads and a real delta',()=>{
  assert.equal(compareItemTransition(...fixture(issue,'archive',undefined,time)).kind,'MATCH');
  unknown(fixture(issue,'archive',(a,b)=>b.items.nodes[1].isArchived=false,time));
  unknown(fixture(issue,'archive',undefined,'2025-12-31T23:59:59Z'));
});
for(const [name,change] of Object.entries({
  partial:(_t,a)=>a.first.value.pages.pop(),
  stale:(_t,a,b)=>b.first.observedAt=a.second.observedAt,
  reused:(_t,a,b)=>b.second.observationId=a.first.observationId,
  alias:(_t,a)=>a.second.value=a.first.value,
  missing:(_t,a)=>a.underlying=null,
  unavailable:(_t,a,b)=>b.underlying.value.content=null,
  incomplete:(_t,a,b)=>b.underlying.value.complete=false,
  wrongRepo:(_t,a)=>a.underlying.value.content.repository.id='R_OTHER',
  wrongOwner:(_t,a,b)=>b.underlying.value.content.repository.nameWithOwner='OTHER/example',
  wrongUrl:(_t,a)=>a.underlying.value.content.url+='?q',
  wrongType:(_t,a,b)=>b.underlying.value.content.type='PULL_REQUEST',
  wrongId:(_t,a)=>a.underlying.value.content.id='I_FOREIGN',
  wrongNumber:(_t,a)=>a.underlying.value.content.number=10,
  wrongTitle:(_t,a,b)=>b.underlying.value.content.title='changed',
  wrongState:(_t,a,b)=>b.underlying.value.content.state='CLOSED',
  timestamp:t=>t.afterUpdatedAt=time,
  org:t=>t.scope.organizationId='O_OTHER',
  project:t=>t.scope.projectId='PVT_OTHER',
  item:t=>t.itemId='PVTI_X',
  errors:(_t,a,b)=>b.second.value.pages[0].response='{"errors":[{}]}'
})) test('unknown on '+name,()=>{
  for(const action of ['archive','remove']) {
    const f=fixture(issue,action);
    change(...f);
    unknown(f);
  }
});
for(const [name,edit] of Object.entries({
  order:(a,b)=>b.items.nodes.reverse(),
  peerTitle:(a,b)=>b.items.nodes[0].content.title='changed',
  peerFlag:(a,b)=>b.items.nodes[0].isArchived=true,
  status:(a,b)=>b.items.nodes[0].status={optionId:'O_1',name:'Todo'},
  field:(a,b)=>b.fields.nodes[0].options[0].name='Changed',
  metadata:(a,b)=>b.project.title='Changed',
  extraLoss:(a,b)=>{b.items.nodes.pop();b.items.totalCount--;}
})) test('reject internally complete observations with drift in '+name,()=>{
  for(const action of ['archive','remove']) unknown(fixture(pr,action,edit));
});
test('reject re-added content in either archive and reused membership ID',()=>{
  for(const flag of [true,false]) {
    unknown(fixture(issue,'remove',(a,b)=>{b.items.nodes.push(item('PVTI_NEW',flag,issue));b.items.totalCount++;}));
    unknown(fixture(issue,'remove',(a,b)=>{b.items.nodes[0]=item('PVTI_S',flag,draft);}));
  }
  unknown(fixture(issue,'remove',a=>a.items.nodes[1].isArchived=false));
});
test('archive preserves exact draft identity, title and status',()=>{
  for(const edit of [r=>r.content.title='different',r=>r.content.id='DI_OTHER',
    r=>r.id='PVTI_NEW',r=>r.status={optionId:'O_1',name:'Todo'}])
    unknown(fixture(draft,'archive',(a,b)=>edit(b.items.nodes[1])));
});
test('the changed source second cannot predate the final before observation',()=>{
  const f=fixture(issue,'archive',undefined,time);
  f[1].underlying.observedAt='2026-01-01T00:00:01.050Z';
  unknown(f);
});
