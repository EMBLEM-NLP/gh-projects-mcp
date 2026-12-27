import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSchema, parse, validate} from 'graphql';
import {schema} from '@octokit/graphql-schema';
import {compareSubissueEvidence, parentQuery, siblingQuery} from '../pilots/mobile-approval/swarm-fixtures/subissue-evidence.mjs';

const local = {id:'R_A',nameWithOwner:'FIXTURE/a'};
const other = {id:'R_B',nameWithOwner:'FIXTURE/b'};
function issue(id,number,repository=local) {
  return {__typename:'Issue',id,number,repository,
    url:'https://github.com/'+repository.nameWithOwner+'/issues/'+number};
}
function fixture(action='link',empty=false) {
  const parent=issue('I_P',1), child=issue('I_C',2);
  const siblings=empty ? [] : [issue('I_A',3),issue('I_B',3,other)];
  const peers=siblings.map(x=>x.id);
  const beforeIds=action==='link' ? peers : [child.id,...peers];
  const afterIds=action==='unlink' ? peers : [...peers,child.id];
  const target={action,parent,child,siblings,beforeIds,afterIds};
  const registry=[child,...siblings];
  let seq=0;
  function observe(variables,node) {
    seq++;
    return structuredClone({observationId:'sample'+seq,observedAt:new Date(1700000000000+seq).toISOString(),
      variables,response:{data:{node}}});
  }
  function side(ids) {
    const pages=Array.from({length:Math.max(1,ids.length)},(_,i)=>observe(
      {id:parent.id,after:i?'cursor'+i:null},{...parent,subIssues:{
        totalCount:ids.length,nodes:ids.length?[registry.find(x=>x.id===ids[i])]:[],
        pageInfo:{hasNextPage:i+1<ids.length,endCursor:ids.length?'cursor'+(i+1):null}
      }}));
    const reverse=registry.map(x=>observe({id:x.id},{...x,parent:ids.includes(x.id)?parent:null}));
    return {pages,reverse};
  }
  return structuredClone([target,side(beforeIds),side(afterIds)]);
}
const node=s=>s.response.data.node;
const page=(s,i=0)=>node(s.pages[i]).subIssues;
const unknown=f=>assert.equal(compareSubissueEvidence(...f),'UNKNOWN');

test('only schema-valid read descriptions',()=>{
  const github=buildSchema(schema.idl);
  for (const query of [siblingQuery,parentQuery]) {
    const doc=parse(query);
    assert.deepEqual(validate(github,doc),[]);
    assert.equal(doc.definitions.length,1);
    assert.equal(doc.definitions[0].operation,'query');
  }
});

for (const action of ['link','reorder','unlink']) {
  test(action+' exact order, registered cross-repository peer and reverse observations',()=>{
    const f=fixture(action),copy=structuredClone(f);
    assert.equal(compareSubissueEvidence(...f),'MATCH');
    assert.deepEqual(f,copy);
    if(action!=='reorder') assert.equal(compareSubissueEvidence(...fixture(action,true)),'MATCH');
  });
}

for (const [name,change] of Object.entries({
  'missing page':s=>s.pages.pop(),
  'unstable count':s=>page(s,1).totalCount++,
  'missing terminal':s=>page(s,s.pages.length-1).pageInfo.hasNextPage=true,
  'false terminal':s=>page(s).pageInfo.hasNextPage=false,
  'wrong cursor':s=>s.pages[1].variables.after='other',
  'repeat cursor':s=>page(s,1).pageInfo.endCursor='cursor1',
  'empty page':s=>page(s).nodes=[],
  'duplicate row':s=>page(s,1).nodes=page(s).nodes,
  'wrong parent':s=>node(s.pages[1]).id='I_OTHER',
  'extra errors':s=>s.pages[0].response.errors=[],
  'missing peer observation':s=>s.reverse.pop(),
  'missing child observation':s=>s.reverse.shift(),
  'missing parent selection':s=>delete node(s.reverse[0]).parent,
  'duplicate peer':s=>s.reverse[2]=s.reverse[1],
  'mismatched variables':s=>s.reverse[0].variables.id='I_OTHER',
  'wrong reverse child':s=>node(s.reverse[0]).number=7,
  'missing reverse peer parent':s=>node(s.reverse[1]).parent=null,
  'conflicting parent':s=>node(s.reverse[0]).parent=issue('I_Z',4),
  'wrong reverse owner':s=>node(s.reverse[1]).parent.repository.nameWithOwner='OTHER/a',
  'unregistered peer':s=>page(s).nodes[0]=issue('I_X',9,other),
  'foreign repository':s=>page(s).nodes[0].repository.id='R_OTHER',
  'wrong URL':s=>page(s).nodes[0].url+='?other',
  'non-issue':s=>page(s).nodes[0].__typename='PullRequest',
  'reused read':s=>s.reverse[0].observationId=s.pages[0].observationId,
  'out of order':s=>s.reverse.reverse(),
})) test('UNKNOWN for '+name+' on either side',()=>{
  for (const action of ['link','reorder','unlink']) for(const i of [1,2]) {
    const f=fixture(action);
    change(f[i]);
    unknown(f);
  }
});

test('absent child requires an explicit null and linked child requires exact parent',()=>{
  for (const action of ['link','unlink']) {
    const f=fixture(action);
    node(f[action==='link'?1:2].reverse[0]).parent=f[0].parent;
    unknown(f);
    const g=fixture(action);
    node(g[action==='link'?2:1].reverse[0]).parent=null;
    unknown(g);
  }
});

test('reject an invalid plan even when all observations agree',()=>{
  for (const change of [
    t=>t.siblings.push(t.child), t=>t.afterIds.reverse(), t=>t.afterIds.push('I_X'),
    t=>t.beforeIds.push(t.child.id), t=>t.child=t.parent, t=>t.action='replace',
    t=>t.child=issue('I_C',2,other), t=>t.parent=issue('I_P',3),
    t=>t.siblings[1]=issue('I_B',3,{id:'R_OTHER',nameWithOwner:'fixture/A'}),
    t=>t.siblings[1]=issue('I_B',4,{id:'R_A',nameWithOwner:'FIXTURE/b'}),
    t=>t.child.number=0, t=>t.parent.url+='#fragment',
  ]) {
    const f=fixture();
    change(f[0]);
    unknown(f);
  }
  unknown(fixture('reorder',true));
});

test('reject collateral sibling reorder even when included in the requested vector',()=>{
  const f=fixture('link');
  const [, ,after]=f;
  const [a,b]=[page(after),page(after,1)];
  [a.nodes,b.nodes]=[b.nodes,a.nodes];
  f[0].afterIds=['I_B','I_A','I_C'];
  unknown(f);
});

test('distinct reads across observations with strict temporal order',()=>{
  for (const key of ['observedAt','observationId']) {
    const f=fixture();
    f[2].pages[0][key]=f[1].reverse.at(-1)[key];
    unknown(f);
  }
});

test('changing observation metadata cannot make the same reverse envelope independent',()=>{
  const f=fixture();
  f[2].reverse[1].response=f[1].reverse[1].response;
  unknown(f);
});
