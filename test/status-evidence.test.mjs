import test from 'node:test';
import assert from 'node:assert/strict';
import {schema} from '@octokit/graphql-schema';
import {buildSchema,execute,parse,validate} from 'graphql';
import {compareStatusEvidence,statusReads} from '../pilots/mobile-approval/swarm-fixtures/status-evidence.mjs';

const at = n => new Date(Date.UTC(2026,0,1,0,0,n)).toISOString().replace('.000Z','Z');
const original = 'Disposable qualification status update';
function fixture(action='create') {
  const edit = action === 'body-edit';
  const target = {action,ownerId:'O_FIXTURE_A',projectId:'PVT_FIXTURE_P',actorId:'U_FIXTURE_A',
    number:1,updateId:'PSU_FIXTURE_NEW',createdAt:at(edit?5:20),beforeUpdatedAt:at(6),afterUpdatedAt:at(21)};
  function side(after) {
    let n=after?30:10;
    const project = {id:target.projectId,number:1,public:false,closed:false,
      updatedAt:after?at(21):at(6),owner:{__typename:'Organization',id:target.ownerId,login:'SYNTHETIC'}};
    const peer = i => ({__typename:'ProjectV2StatusUpdate',id:'PSU_FIXTURE_'+i,project,
      creator:{__typename:'User',id:target.actorId,login:'fixture-owner'},body:null,status:null,
      startDate:null,targetDate:null,createdAt:at(i),updatedAt:at(i)});
    const row = { ...peer(0),id:target.updateId,body:edit&&after?original+' revised':original,
      status:'ON_TRACK',createdAt:target.createdAt,updatedAt:after?at(20):at(5) };
    const rows=[peer(3),peer(2),peer(1)];
    if(edit||after) rows.unshift(row);
    const read = (variables,node) => structuredClone({observationId:'r'+n,observedAt:at(n++),variables,response:{data:{node}}});
    const list = () => [0,1].map(i=>read({project:project.id,cursor:i?'c0':null},
      {...project,__typename:'ProjectV2',statusUpdates:{totalCount:rows.length,
        pageInfo:{hasNextPage:i===0,endCursor:'c'+i},nodes:rows.slice(i*2,i*2+2)}}));
    return {first:list(),second:list(),single:read({id:target.updateId},edit||after?row:null)};
  }
  return [target,side(false),side(true)];
}
const node=r=>r.response.data.node;
const conn=(s,i=0)=>node(s.first[i]).statusUpdates;
const unknown=f=>assert.deepEqual(compareStatusEvidence(...f),{kind:'UNKNOWN'});

test('execute only fixed read plans against pinned schema and fabricated data',async()=>{
  const github=buildSchema(schema.idl);
  const f=fixture();
  for(const q of Object.values(statusReads)){
    const doc=parse(q);
    assert.deepEqual(validate(github,doc),[]);
    assert.equal(doc.definitions.length,1);
    assert.equal(doc.definitions[0].operation,'query');
  }
  for(const s of f.slice(1)) for(const r of [...s.first,...s.second,s.single]){
    const document=parse(r===s.single?statusReads.single:statusReads.list);
    const value=node(r);
    if(r!==s.single) {
      const page=value.statusUpdates;
      value.statusUpdates=args=>{
        assert.equal(args.orderBy.field,'CREATED_AT');
        assert.equal(args.orderBy.direction,'DESC');
        assert.equal(args.after,r.variables.cursor);
        assert.equal(args.first,2);
        return page;
      };
    }
    r.response=await execute({schema:github,document,variableValues:r.variables,rootValue:{
      node:({id})=>{assert.equal(id,r.variables.project??r.variables.id);return value;}
    }});
    assert.equal(r.response.errors,undefined);
  }
  assert.deepEqual(compareStatusEvidence(...f),{kind:'MATCH',before:'ABSENT_IN_SUPPLIED_READS',after:'OBSERVED'});
});
test('edit changes the fixed body only, explicit null is never a deletion receipt',()=>{
  assert.deepEqual(compareStatusEvidence(...fixture('body-edit')),{kind:'MATCH',before:'OBSERVED',after:'OBSERVED'});
  const f=fixture('body-edit');
  f[2].single.response.data.node=null;
  unknown(f);
});
for(const [name,change] of Object.entries({
  omitted:(_t,a)=>delete a.single.response.data.node,
  error:(_t,a)=>a.single.response.errors=[{message:'unavailable'}],
  partial:(_t,a)=>a.first[0].response.errors=[],
  foreignNode:(_t,a,b)=>node(b.single).id='PSU_FIXTURE_OTHER',
  foreignLookup:(_t,a)=>a.single.variables.id='PSU_FIXTURE_OTHER',
  replay:(_t,a,b)=>b.single.observationId=a.single.observationId,
  chronology:(_t,a,b)=>b.first[0].observedAt=a.single.observedAt,
  reused:(_t,a,b)=>b.single.response.data.node=conn(b).nodes[0],
  missingPage:(_t,a)=>a.second.pop(),
  countDrift:(_t,a)=>conn(a,1).totalCount++,
  cursorCycle:(_t,a)=>conn(a,1).pageInfo.endCursor='c0',
  wrongCursor:(_t,a)=>a.first[1].variables.cursor='other',
  nonterminal:(_t,a)=>conn(a,1).pageInfo.hasNextPage=true,
  projectStamp:(_t,a)=>node(a.first[1]).updatedAt=at(7),
  projectOwner:(_t,a)=>node(a.first[0]).owner.id='O_FIXTURE_B',
  truncated:(_t,a)=>conn(a).nodes.pop(),
  duplicate:(_t,a)=>conn(a,1).nodes[0].id=conn(a).nodes[0].id,
  missingNullable:(_t,a)=>delete conn(a).nodes[0].startDate,
  peerDrift:(_t,a,b)=>{for(const list of [b.first,b.second])node(list[1]).statusUpdates.nodes[0].body='changed';},
  peerOrder:(_t,a,b)=>{for(const list of [b.first,b.second])node(list[1]).statusUpdates.nodes.reverse();},
  actor:t=>t.actorId='U_FIXTURE_OTHER',
  wrongScope:t=>t.projectId='PVT_FIXTURE_OTHER',
  impossible:t=>t.createdAt='2026-02-30T00:00:00Z',
  wrongDirection:t=>t.action='delete'
})) test('unknown on '+name,()=>{
  for(const action of ['create','body-edit']) {
    const f=fixture(action);change(...f);unknown(f);
  }
});
for(const [name,change] of Object.entries({
  login:r=>r.creator.login='other',
  creator:r=>r.creator.id='U_FIXTURE_FOREIGN',
  type:r=>r.creator.__typename='Bot',
  project:r=>r.project.id='PVT_FIXTURE_OTHER',
  projectTime:r=>r.project.updatedAt=at(30),
  createdAt:r=>r.createdAt=at(2),
  body:r=>r.body='unexpected',
  status:r=>r.status='OFF_TRACK',
  omittedDate:r=>delete r.targetDate,
  alteredDate:r=>r.startDate='2026-01-01',
  unknown:r=>r.extra=true,
  old:r=>r.updatedAt=at(1)
})) test('even agreeing lists and node cannot substitute '+name,()=>{
  for(const action of ['create','body-edit']) {
    const f=fixture(action), b=f[2];
    for(const r of [conn(b).nodes[0],node(b.second[0]).statusUpdates.nodes[0],node(b.single)])change(r);
    unknown(f);
  }
});
