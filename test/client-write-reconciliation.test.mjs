import { test } from 'node:test';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { connectProjects, reconcileProjectItemSingleSelect } from '../lib/client.mjs';

const protocol = '2025-11-25';
const inventory = JSON.parse(readFileSync(new URL('../contracts/tools.json', import.meta.url), 'utf8')).tools;
const target = Object.freeze({
  owner:'fixture-owner',number:22,projectId:'fixture-project',
  itemId:'fixture-item',fieldId:'fixture-field',optionId:'fixture-done',
});
const scope = ({owner,number,projectId,itemId,fieldId}) => ({owner,number,projectId,itemId,fieldId});
const mcp = data => ({content:[{type:'text',text:JSON.stringify(data)}]});
const select = (field, option) => ({__typename:'ProjectV2ItemFieldSingleSelectValue',field:{id:field},optionId:option});
const page = (rows,{total=rows.length,seen=rows.length,next=null,updatedAt='2026-12-23T00:00:00Z'}={})=>({
  projectId:target.projectId,itemId:target.itemId,itemUpdatedAt:updatedAt,isArchived:false,fieldValues:rows,
  fieldValuesPage:{totalCount:total,returnedCount:rows.length,seenCount:seen,hasNextPage:next!==null,
    nextCursor:next,continuation:next,complete:next===null&&total===rows.length},
});
function fake({scopeResult=mcp(scope(target)),pages=[page([select(target.fieldId,target.optionId)])]}={}) {
  const calls=[];
  return {
    calls, client:{async call(name,args){
      calls.push({name,args});
      assert.ok(['gh_project_item_scope','gh_project_item_list'].includes(name));
      if(name==='gh_project_item_scope')return scopeResult;
      return mcp(pages.shift());
    }},
  };
}

async function layeredFixture(run, {blockedRead=false,lostWrite=false,blockedWrite=false}={}) {
  let itemOption='fixture-todo', rateSent=false;
  const gateway=[], bridge=[], clients=[];
  const server=createServer(async(req,res)=>{
    if(req.method!=='POST')return res.writeHead(405).end();
    let raw='';
    for await(const chunk of req)raw+=chunk;
    const q=JSON.parse(raw), name=q.params?.name, args=q.params?.arguments;
    gateway.push({name,method:q.method,args,scope:req.headers.authorization});
    // A distinct synthetic gateway rejects before the bridge receives a call.
    // The real managed gateway's origin cannot be proved by an HTTP status alone.
    if(blockedRead&&name==='gh_project_item_scope'&&!rateSent){
      rateSent=true;
      return res.writeHead(429,{'Retry-After':'0','mcp-session-id':'untrusted'}).end('untrusted gateway payload');
    }
    if(blockedWrite&&name==='gh_project_item_edit')return res.writeHead(429,{'Retry-After':'0'}).end('gateway rejected');
    if(name)bridge.push({name,args,session:req.headers['mcp-session-id']});
    if(q.method==='notifications/initialized')return res.writeHead(202).end();
    let result;
    if(q.method==='initialize')result={protocolVersion:protocol,capabilities:{tools:{}},serverInfo:{name:'fixture',version:'1'}};
    else if(q.method==='tools/list')result={tools:inventory};
    else if(name==='gh_project_item_scope')result=mcp(scope(target));
    else if(name==='gh_project_item_list')result=mcp(page([select(target.fieldId,itemOption)]));
    else if(name==='gh_project_item_edit'){
      itemOption=args.value;
      if(lostWrite){req.socket.destroy();return;}
      result=mcp('updated');
    }else{assert.fail('unexpected fixture request');}
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:q.id,result}));
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const connect=async()=>{
    const c=await connectProjects({url:`http://127.0.0.1:${server.address().port}/mcp`,token:'fixture-only'});
    clients.push(c);
    return c;
  };
  try{await run({connect,gateway,bridge});}
  finally{
    await Promise.all(clients.map(c=>c.close()));
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
}
const hits=(rows,name)=>rows.filter(x=>x.name===name);
const writeArgs={...scope(target),valueType:'single_select',value:target.optionId};

test('synthetic gateway-before-bridge 429 retries only a read; strips untrusted session header',async()=>{
  await layeredFixture(async({connect,gateway,bridge})=>{
    const c=await connect();
    const receipt=await reconcileProjectItemSingleSelect(c,target);
    assert.equal(receipt.outcome,'different');
    assert.equal(receipt.replayPermitted,false);
    assert.equal(hits(gateway,'gh_project_item_scope').length,2);
    assert.equal(hits(bridge,'gh_project_item_scope').length,1);
    assert.equal(hits(bridge,'gh_project_item_scope')[0].session,undefined);
    assert.equal(hits(bridge,'gh_project_item_edit').length,0);
    assert.equal(hits(bridge,'gh_project_item_list').length,1);
  },{blockedRead:true});
});

test('ambiguous HTTP write lost acknowledgement: reconnect, read exact desired state, never replay',async()=>{
  await layeredFixture(async({connect,gateway,bridge})=>{
    const c=await connect();
    await assert.rejects(c.call('gh_project_item_edit',writeArgs,{approve:()=>true}));
    await c.close();
    // Fresh SDK instance sees persisted fixture state, not prior client's cache.
    const fresh=await connect();
    const receipt=await reconcileProjectItemSingleSelect(fresh,target);
    assert.equal(receipt.outcome,'desired-state-present');
    assert.equal(receipt.observedOptionId,target.optionId);
    assert.equal(receipt.replayPermitted,false);
    assert.equal(receipt.writeAttributionVerified,false);
    assert.equal(hits(gateway,'gh_project_item_edit').length,1);
    assert.equal(hits(bridge,'gh_project_item_edit').length,1);
  },{lostWrite:true});
});

test('synthetic gateway-before-bridge write 429 stops; explicit readback sees different state',async()=>{
  await layeredFixture(async({connect,gateway,bridge})=>{
    const c=await connect();
    await assert.rejects(c.call('gh_project_item_edit',writeArgs,{approve:()=>true}),{code:429});
    const receipt=await reconcileProjectItemSingleSelect(c,target);
    assert.equal(receipt.outcome,'different');
    assert.equal(receipt.observedOptionId,'fixture-todo');
    assert.equal(receipt.replayPermitted,false);
    assert.equal(hits(gateway,'gh_project_item_edit').length,1);
    assert.equal(hits(bridge,'gh_project_item_edit').length,0);
  },{blockedWrite:true});
});

test('readback permits exact same-scope complete pages; never attributes a mutation',async()=>{
  const f=fake({pages:[
    page([select('unrelated','other')],{total:2,next:'fixture-next'}),
    page([select(target.fieldId,target.optionId)],{total:2,seen:2}),
  ]});
  const receipt=await reconcileProjectItemSingleSelect(f.client,target);
  assert.equal(receipt.outcome,'desired-state-present');
  assert.equal(receipt.fieldsVerified,2);
  assert.equal(receipt.writeAttributionVerified,false);
  assert.equal(receipt.replayPermitted,false);
  assert.equal(f.calls[2].args.fieldValuesContinuation,'fixture-next');
  assert.deepEqual(f.calls.map(x=>x.name),['gh_project_item_scope','gh_project_item_list','gh_project_item_list']);
});

test('denied, wrong identity or incomplete target cannot masquerade as successful readback',async()=>{
  const cases=[
    {scopeResult:{isError:true,content:[{type:'text',text:'denied'}]}},
    {scopeResult:mcp({...scope(target),fieldId:'wrong'})},
    {pages:[{...page([select(target.fieldId,target.optionId)]),itemId:'wrong'}]},
    {pages:[{...page([select(target.fieldId,target.optionId)]),isArchived:true}]},
    {pages:[page([select('different','fixture-done')])]},
    {pages:[page([{__typename:'ProjectV2ItemFieldTextValue',field:{id:target.fieldId},text:target.optionId}])]},
    {pages:[page([select(target.fieldId,target.optionId)],{total:2})]},
    {pages:[page([select(target.fieldId,target.optionId),select(target.fieldId,target.optionId)])]},
    {pages:[page([select(target.fieldId,target.optionId)],{total:2,next:'fixture-next'}),
      page([select('other','value')],{total:2,seen:2,updatedAt:'changed'})]},
    {pages:[page([select(target.fieldId,target.optionId)],{total:3,next:'fixture-next'}),
      page([select('other','value')],{total:3,seen:2,next:'fixture-next'})]},
  ];
  for(const fixture of cases){
    const f=fake(fixture);
    const r=await reconcileProjectItemSingleSelect(f.client,target);
    assert.equal(r.outcome,'unknown',JSON.stringify(fixture));
    assert.equal(r.replayPermitted,false);
    assert.equal(r.writeAttributionVerified,false);
  }
});

test('invalid or incomplete target fails before any read',async()=>{
  const f=fake();
  await assert.rejects(reconcileProjectItemSingleSelect(f.client,{...target,optionId:''}),TypeError);
  assert.equal(f.calls.length,0);
});
