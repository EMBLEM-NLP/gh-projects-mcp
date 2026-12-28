import test from 'node:test';
import assert from 'node:assert/strict';
import {createFixedPrivateExport,PRIVATE_EXPORT_IDENTITY} from '../pilots/mobile-approval/fixed-private-export.mjs';
import {projectQuery,pageQuery,exportProject} from '../lib/tools-project-export.mjs';
import {setBackendForTests} from '../lib/gql.mjs';
let fallback=0,network=0;
setBackendForTests({gql(){fallback++;throw Error('default backend forbidden');}});
globalThis.fetch=async()=>{network++;throw Error('network forbidden');};
const target={principal:'fixture-owner',audience:'private-fixture',projectId:'PVT_FIXTURE',owner:'FIXTURE',number:22,visibility:'PRIVATE',repositories:['FIXTURE/disposable'],archives:['active','archived','all'],statusField:'Status'};
const board={id:target.projectId,number:22,title:'Fixture board',url:'https://github.com/orgs/FIXTURE/projects/22',closed:false,updatedAt:'2026-12-25T00:00:00Z'};
const fields=[{__typename:'ProjectV2SingleSelectField',id:'FIELD_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,options:[{id:'todo',name:'Todo'}]},{__typename:'ProjectV2Field',id:'FIELD_NOTE',name:'Notes',dataType:'TEXT',isIssueField:false}];
const views=[{id:'VIEW1',number:1,name:'Fixture, "quoted"',layout:'TABLE_LAYOUT',filter:''},{id:'VIEW2',number:2,name:'Fixture board',layout:'BOARD_LAYOUT',filter:'status:Todo'}];
const statusUpdates=[{id:'STATUS1',status:'ON_TRACK',body:'=HYPERLINK("https://example.invalid")\nfixture',startDate:null,targetDate:null,createdAt:'2026-12-25T00:00:00Z',updatedAt:'2026-12-25T00:00:00Z'},{id:'STATUS2',status:'COMPLETE',body:'control',startDate:null,targetDate:null,createdAt:'2026-12-25T00:00:00Z',updatedAt:'2026-12-25T00:00:00Z'}];
const items=[{id:'ITEM1',type:'DRAFT_ISSUE',isArchived:false,content:{__typename:'DraftIssue',id:'D1',title:'=1+1'},status:{optionId:'todo',name:'Todo'}},{id:'ITEM2',type:'ISSUE',isArchived:true,content:{__typename:'Issue',id:'I1',number:2,title:'Issue fixture',state:'OPEN',url:'https://github.com/FIXTURE/disposable/issues/2',parent:{id:'I0',number:1,url:'https://github.com/FIXTURE/disposable/issues/1'},subIssuesSummary:{completed:1,total:2,percentCompleted:50}},status:null},{id:'ITEM3',type:'PULL_REQUEST',isArchived:false,content:{__typename:'PullRequest',id:'PR1',number:3,title:'PR fixture',prState:'MERGED',url:'https://github.com/FIXTURE/disposable/pull/3'},status:{optionId:'todo',name:'Todo'}}];
const keys=['fields','views','statusUpdates','items'],data={fields,views,statusUpdates,items},args={owner:target.owner,number:22,pageSize:1,archive:'all'};
function make(mode='',limits={},source=data){
 let calls=[],auths=0,identities=0; const gql=async(q,...flags)=>{
  calls.push(q);assert.match(q,/^query /);assert.doesNotMatch(q,/mutation/);
  if(mode==='backend timeout')return new Promise(()=>{});
  if(mode==='backend error')throw Error('SECRET_backend_TOKEN');
  if(q===PRIVATE_EXPORT_IDENTITY||q===projectQuery){
   assert.deepEqual(flags,['-f','owner=FIXTURE','-F','number=22']);
   if(q===PRIVATE_EXPORT_IDENTITY)identities++;
   const p={...board,...q===PRIVATE_EXPORT_IDENTITY?{public:mode==='public'||mode==='late public'&&identities===2}:{}};
   if(mode==='end drift'&&identities===2)p.updatedAt='2026-12-26T00:00:00Z';
   if(mode==='wrong project')p.id='PVT_OTHER';
   return {data:{repositoryOwner:{login:mode==='wrong owner'?'OTHER':'FIXTURE',projectV2:p}}};
  }
  const archive=['active','archived','all'].find(a=>keys.some(k=>q===pageQuery(k,a)));
  const key=keys.find(k=>q===pageQuery(k,archive));assert.ok(key);
  const limit=Number(flags.find(x=>x.startsWith('size=')).slice(5)),start=Number(flags.find(x=>x.startsWith('cursor='))?.slice(7)??0);
  assert.ok(flags.includes('id='+target.projectId));
  let rows=structuredClone(source[key]).filter(x=>key!=='items'||archive==='all'||x.isArchived===(archive==='archived'));
  if(mode==='cycle'&&key==='views')rows=Array.from({length:4},(_,i)=>({...rows[0],id:'C'+i,number:i+1}));
  if(mode==='empty archived'&&key==='items')rows=[];
  if(mode==='duplicate status'&&key==='fields')rows.push({...rows[0],id:'DUPLICATE_STATUS'});
  if(mode==='parent repo'&&key==='items')rows[1].content.parent.url='https://github.com/OTHER/other/issues/1';
  if(mode==='parent malformed'&&key==='items')rows[1].content.parent.url='https://github.com/FIXTURE/disposable/issues/1?secret=x';
  if(mode==='unavailable'&&key==='items')rows[0].content=null;
  if(mode==='partial'&&key==='items')delete rows[0].content.title;
  if(mode==='leak'&&key==='fields')rows[0].internalToken='SECRET_TOKEN';
  if(mode==='cross repo'&&key==='items')rows[1].content.url='https://github.com/OTHER/other/issues/2';
  if(mode==='status option'&&key==='items')rows[0].status.optionId='wrong';
  if(mode==='oversized'&&key==='views')rows[0].name='x'.repeat(10000);
  if(mode==='wrong archive'&&key==='items')rows[0].isArchived=true;
  if(mode==='duplicate'&&key==='views'&&start)rows[1].id=rows[0].id;
  const page={nodes:rows.slice(start,start+limit),totalCount:rows.length,pageInfo:{hasNextPage:start+limit<rows.length,endCursor:String(start+limit)}};
  if(mode==='cycle'&&key==='views'&&start===2)page.pageInfo.endCursor='1';
  if(mode==='truncation'&&key==='items')page.pageInfo.hasNextPage=false;
  if(mode==='cursor'&&key==='items'&&start)page.pageInfo.endCursor=String(start);
  if(mode==='changed count'&&key==='items'&&start)page.totalCount++;
  if(mode==='page error'&&key==='items')return {data:{node:null},errors:[{message:'SECRET_TOKEN'}]};
  return {data:{node:{id:board.id,updatedAt:board.updatedAt,[key]:page}}};
 };
 const run=createFixedPrivateExport({target,backend:{gql},authenticate:async session=>session==='owner'?{principal:target.principal,audience:target.audience}:null,authorizeScope:async proof=>{
  auths++;assert.equal(proof.projectId,target.projectId);assert.deepEqual(proof.repositories,target.repositories);
  return {allowed:!(mode==='no scope'||mode==='revoked'&&auths>1),projectId:target.projectId,audience:mode==='late audience'&&auths>1?'other':target.audience,privateOwnerOnly:mode!=='public audience'};
 },...limits});
 return {run,calls,gql,get auths(){return auths}};
}
test('actual raw exporter projection is invoked, paginates and preserves archive split, JSON and CSV',async()=>{
 for(const archive of ['active','archived','all']){
  const f=make(),res=await f.run('owner',{...args,archive});assert.equal(res.status,'COMPLETE');
  const report=JSON.parse(res.content);assert.equal(report.scope.archive,archive);assert.equal(report.scope.unavailableContent,0);
  assert.equal(report.items.nodes.length,archive==='all'?3:archive==='active'?2:1);
  assert.deepEqual(report.fields.nodes,fields);assert.deepEqual(report.views.nodes,views);assert.deepEqual(report.statusUpdates.nodes,statusUpdates);
  assert.equal(res.projectionOnly,true);assert.equal(f.auths,2);
  assert.ok(f.calls.length>=10);
 }
 const csv=await make().run('owner',{...args,format:'csv'});assert.equal(csv.status,'COMPLETE');assert.match(csv.content,/^section,index,json\r\n/);
 for(const line of csv.content.split('\r\n').filter(x=>x&&x!=='section,index,json')){assert.match(line,/^[a-zA-Z]+,[0-9]+,"\{/);const payload=line.slice(line.indexOf(',"')+2,-1).replaceAll('""','"');assert.doesNotThrow(()=>JSON.parse(payload));}
 assert.equal(fallback,0);assert.equal(network,0);
});
test('wrong owner, wrong exact board, unauthorized actor, scope or audience denied before payload',async()=>{
 for(const [mode,session,input] of [['','intruder',args],['no scope','owner',args],['public audience','owner',args],['','owner',{...args,number:23}],['','owner',{...args,owner:'OTHER'}],['','owner',{...args,outputPath:'/tmp/export.json'}]]){
  const f=make(mode),r=await f.run(session,input);assert.deepEqual(r,{ok:false,status:'DENIED',reason:'SCOPE_DENIED'});assert.equal(f.calls.length,0);
 }
 for(const mode of ['public','wrong owner','wrong project']){const f=make(mode),r=await f.run('owner',args);assert.deepEqual(r,{ok:false,status:'DENIED',reason:'SCOPE_DENIED'});assert.equal(f.calls.length,1);}
});
test('partial unavailable row, unknown keys, or cross-repo data never returns payload',async()=>{
 for(const mode of ['unavailable','partial','leak','cross repo']){
   const f=make(mode),r=await f.run('owner',args);assert.deepEqual(r,{ok:false,status:'DENIED',reason:'CONTENT_UNAVAILABLE'});assert.ok(!('content'in r));assert.doesNotMatch(JSON.stringify(r),/SECRET/);
 }
 // Original exporter intentionally reports redacted row rather than denying.
 const raw=JSON.parse(await exportProject(args,make('unavailable').gql));assert.equal(raw.scope.unavailableContent,1);
});
test('abort pagination gaps, duplicate IDs, repeated cursors, changed count, archive mismatch',async()=>{
 for(const mode of ['truncation','duplicate','cursor','changed count','wrong archive']){
  const f=make(mode),r=await f.run('owner',{...args,archive:mode==='wrong archive'?'active':'all'});assert.equal(r.status,'DENIED',mode);assert.ok(!('content'in r));assert.equal(r.reason,'PAGINATION_INCOMPLETE',mode);
 }
});
test('byte, row, request caps; backend error text and revoked permission never leak',async()=>{
 for(const [mode,limits] of [['oversized',{maxResponseBytes:2000}],['',{maxRows:5}],['',{maxPages:3}],['',{maxOutputBytes:2000}]]){
  const f=make(mode,limits),r=await f.run('owner',args);assert.deepEqual(r,{ok:false,status:'DENIED',reason:'OUTPUT_LIMIT'});if(limits.maxPages)assert.ok(f.calls.length<=limits.maxPages);
 }
 for(const mode of ['backend error','page error']){const r=await make(mode).run('owner',args);assert.deepEqual(r,{ok:false,status:'DENIED',reason:'BACKEND_UNAVAILABLE'});assert.doesNotMatch(JSON.stringify(r),/SECRET/);}
 for(const [mode,reason] of [['revoked','SCOPE_DENIED'],['end drift','INVENTORY_CHANGED'],['status option','UNSUPPORTED']]){const r=await make(mode).run('owner',args);assert.deepEqual(r,{ok:false,status:'DENIED',reason});}
 assert.equal(fallback,0);assert.equal(network,0);
});
test('unsupported format, archive, status and page size fail before native queries',async()=>{
 for(const extra of [{archive:'all/private'},{format:'file'},{pageSize:101},{statusField:'Other'}]){
   const f=make(),r=await f.run('owner',{...args,...extra});assert.deepEqual(r,{ok:false,status:'DENIED',reason:'UNSUPPORTED'});assert.equal(f.calls.length,0);
 }
});


test('nonadjacent cursor cycle, late privacy/audience drift and parent scope fail closed',async()=>{
 for(const [mode,reason] of [['cycle','PAGINATION_INCOMPLETE'],['late public','SCOPE_DENIED'],['late audience','SCOPE_DENIED'],['parent repo','CONTENT_UNAVAILABLE'],['parent malformed','CONTENT_UNAVAILABLE'],['duplicate status','UNSUPPORTED']]){
  const f=make(mode),r=await f.run('owner',args);assert.deepEqual(r,{ok:false,status:'DENIED',reason},mode);
 }
});
test('empty archive projection completes all collections with zero unavailable content',async()=>{
 const r=await make('empty archived').run('owner',{...args,archive:'archived'});assert.equal(r.ok,true);
 const report=JSON.parse(r.content);assert.deepEqual(report.items,{totalCount:0,complete:true,nodes:[]});
 assert.equal(report.scope.unavailableContent,0);assert.equal(report.fields.complete,true);assert.equal(report.views.complete,true);assert.equal(report.statusUpdates.complete,true);
});
test('bounded asynchronous backend timeout returns typed denial and latches service against retry',async()=>{
 const f=make('backend timeout',{maxDurationMs:30});
 const r=await f.run('owner',args);assert.deepEqual(r,{ok:false,status:'DENIED',reason:'TIME_LIMIT'});assert.equal(f.calls.length,1);
 assert.deepEqual(await f.run('owner',args),r);assert.equal(f.calls.length,1);
});

// Exercise the signed host's budget in the mock guard only. Its signed payload stays fixed.
const budget={maxRows:99,maxPages:20,maxResponseBytes:262144,maxOutputBytes:524288,maxDurationMs:30000};
const limited={ok:false,status:'DENIED',reason:'OUTPUT_LIMIT'};
async function compare(source){
 const f=make('',budget,source);
 const result=await f.run('owner',{...args,format:'json',statusField:'Status'});
 assert.equal(fallback,0);
 assert.equal(network,0);
 return {result,calls:f.calls};
}
function inventory(count,updates=statusUpdates){
 return {...data,statusUpdates:updates,views:Array.from({length:count},(_,i)=>({...views[0],id:'VIEW'+(i+1),number:i+1}))};
}
for(const [count,updates] of [[10,statusUpdates],[11,[]]]){
 test('20 reads include both identity checks with '+updates.length+' status updates',async()=>{
  const {result,calls}=await compare(inventory(count,updates));
  assert.equal(result.status,'COMPLETE');
  assert.equal(result.projectionOnly,true);
  assert.equal(calls.length,20);
  assert.deepEqual(calls.slice(0,2),[PRIVATE_EXPORT_IDENTITY,projectQuery]);
  assert.equal(calls.at(-1),PRIVATE_EXPORT_IDENTITY);
  const over=await compare(inventory(count+1,updates));
  assert.deepEqual(over.result,limited);
  assert.equal(over.calls.length,20);
  assert.equal(over.calls.filter(q=>q===PRIVATE_EXPORT_IDENTITY).length,1);
 });
}
test('two fields plus 98 views exceed the aggregate cap on the first views page',async()=>{
 const at=await compare(inventory(97));
 assert.deepEqual(at.result,limited);
 assert.equal(at.calls.length,20); // 99 announced so far, then exhausted the request budget
 const over=await compare(inventory(98));
 assert.deepEqual(over.result,limited);
 assert.equal(over.calls.length,5);
 assert.equal(over.calls.at(-1),pageQuery('views','all'));
});
test('serialized page accepts 262144 UTF-8 bytes and refuses one more',async()=>{
 const source=structuredClone(data);
 source.views[0].name='é';
 const page=await make('',budget,source).gql(pageQuery('views','all'),'-f','id='+target.projectId,'-F','size=1');
 source.views[0].name+='x'.repeat(budget.maxResponseBytes-Buffer.byteLength(JSON.stringify(page)));
 assert.equal((await compare(source)).result.status,'COMPLETE');
 source.views[0].name+='x';
 const over=await compare(source);
 assert.deepEqual(over.result,limited);
 assert.equal(over.calls.length,5);
});
test('comparison JSON accepts 524288 UTF-8 bytes and refuses one more without returning partial data',async()=>{
 const source=structuredClone(data);
 for(const update of source.statusUpdates)update.body='é'.repeat(80000);
 source.views[0].name='v';
 const initial=await compare(source);
 assert.equal(initial.result.status,'COMPLETE');
 source.views[0].name+='x'.repeat(budget.maxOutputBytes-Buffer.byteLength(initial.result.content));
 const at=await compare(source);
 assert.equal(at.result.status,'COMPLETE');
 assert.equal(Buffer.byteLength(at.result.content),524288);
 assert.ok(at.result.content.length<524288);
 source.views[0].name+='x';
 const over=await compare(source);
 assert.deepEqual(over.result,limited);
 assert.equal(over.calls.length,at.calls.length-1);
});
