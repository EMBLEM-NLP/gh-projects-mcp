import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createPrivateExportHost} from '../pilots/mobile-approval/private-export-host.mjs';
import {PRIVATE_EXPORT_IDENTITY} from '../pilots/mobile-approval/fixed-private-export.mjs';
import {projectQuery,pageQuery} from '../lib/tools-project-export.mjs';
import {setBackendForTests} from '../lib/gql.mjs';
import {prepareProjectOperation} from '../lib/project-operation-policy.mjs';

const secret='A'.repeat(43),host='127.0.0.1:8765';
const target={principal:'fixture-owner',audience:'private-export-fixture',projectId:'PVT_FIXTURE',owner:'FIXTURE',number:22,visibility:'PRIVATE',repositories:['FIXTURE/disposable'],archives:['active','archived','all'],statusField:'Status'};
const board={id:target.projectId,number:22,title:'Fixture project',url:'https://github.com/orgs/FIXTURE/projects/22',closed:false,updatedAt:'2026-12-25T00:00:00Z'};
const input={owner:target.owner,number:22,pageSize:1,archive:'all'};
const fields=[{__typename:'ProjectV2SingleSelectField',id:'FIELD_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,options:[{id:'todo',name:'Todo'}]}];
const views=[{id:'VIEW1',number:1,name:'Fixture view',layout:'TABLE_LAYOUT',filter:''},{id:'VIEW2',number:2,name:'Fixture board',layout:'BOARD_LAYOUT',filter:'status:Todo'}];
const statusUpdates=[{id:'STATUS1',status:'ON_TRACK',body:'Fixture only',startDate:null,targetDate:null,createdAt:'2026-12-25T00:00:00Z',updatedAt:'2026-12-25T00:00:00Z'}];
const items=[{id:'ITEM1',type:'DRAFT_ISSUE',isArchived:false,content:{__typename:'DraftIssue',id:'D1',title:'Fixture draft'},status:{optionId:'todo',name:'Todo'}},{id:'ITEM2',type:'ISSUE',isArchived:true,content:{__typename:'Issue',id:'I1',number:2,title:'Fixture issue',state:'OPEN',url:'https://github.com/FIXTURE/disposable/issues/2',parent:null,subIssuesSummary:null},status:null}];
const data={fields,views,statusUpdates,items};
let fallback=0,network=0;setBackendForTests({gql(){fallback++;throw Error('forbidden default backend');}});globalThis.fetch=async()=>{network++;throw Error('forbidden network')};

function fixture(mode='',extra={}){
 let calls=0,auths=0,identities=0;
 const backend={gql:async(q,...flags)=>{
  calls++;assert.match(q,/^query /);assert.doesNotMatch(q,/mutation/i);
  if(mode==='backend-timeout')return new Promise(()=>{});
  if(mode==='backend-error')throw Error('PRIVATE_SECRET_TOKEN');
  if(q===PRIVATE_EXPORT_IDENTITY||q===projectQuery){
   if(q===PRIVATE_EXPORT_IDENTITY)identities++;
   return {data:{repositoryOwner:{login:target.owner,projectV2:{...board,
    ...(q===PRIVATE_EXPORT_IDENTITY?{public:mode==='public'}:{}),
    ...(mode==='drift'&&identities===2?{updatedAt:'2026-12-26T00:00:00Z'}:{})}}}};
  }
  const archive=['active','archived','all'].find(a=>q===pageQuery('items',a))??'all';
  const key=Object.keys(data).find(k=>q===pageQuery(k,archive));assert.ok(key);
  const size=Number(flags.find(x=>x.startsWith('size=')).slice(5));
  const offset=Number(flags.find(x=>x.startsWith('cursor='))?.slice(7)??0);
  let rows=structuredClone(data[key]).filter(x=>key!=='items'||archive==='all'||x.isArchived===(archive==='archived'));
  if(mode==='cross-repo'&&key==='items'&&rows.some(x=>x.type==='ISSUE'))rows.find(x=>x.type==='ISSUE').content.url='https://github.com/OTHER/repo/issues/2';
  if(mode==='partial'&&key==='items')delete rows[0].content.title;
  if(mode==='archive-mismatch'&&key==='items')rows[0].isArchived=true;
  if(mode==='response-secret'&&key==='fields')rows[0].secret='PRIVATE_SECRET_TOKEN';
  if(mode==='page-error'&&key==='items')return {data:{node:null},errors:[{message:'PRIVATE_SECRET_TOKEN'}]};
  const page={nodes:rows.slice(offset,offset+size),totalCount:rows.length,pageInfo:{hasNextPage:offset+size<rows.length,endCursor:String(offset+size)}};
  if(mode==='pagination-gap'&&key==='items')page.pageInfo.hasNextPage=false;
  if(mode==='count-drift'&&key==='views'&&offset)page.totalCount++;
  if(mode==='duplicate'&&key==='views'&&offset)page.nodes[0].id=rows[0].id;
  return {data:{node:{id:board.id,updatedAt:board.updatedAt,[key]:page}}};
 }};
 const authorizeScope=async proof=>{
  auths++;assert.deepEqual(proof.actor,{principal:target.principal,audience:target.audience});assert.equal(proof.projectId,target.projectId);assert.equal(proof.owner,target.owner);assert.equal(proof.number,target.number);assert.deepEqual(proof.repositories,target.repositories);
  return {allowed:mode!=='unauthorized'&&!(mode==='revoked'&&auths>1),projectId:target.projectId,audience:mode==='wrong-audience'?'other':target.audience,privateOwnerOnly:mode!=='unapproved-audience'};
 };
 const handler=createPrivateExportHost({enabled:true,host,dedicatedSecret:secret,target,backend,authorizeScope,...extra});
 return {handler,get calls(){return calls},get auths(){return auths}};
}
async function request(handler,payload=input,{headers={},remoteAddress='127.0.0.1',method='POST',url='/private/export',duplicate,rawBody}={}){
 const body=rawBody??JSON.stringify(payload);const h={host,authorization:'Bearer '+secret,'content-type':'application/json',...headers};
 const req=Readable.from([Buffer.from(body)]);req.headers=h;req.rawHeaders=Object.entries(h).flatMap(([k,v])=>[k,v]);if(duplicate)req.rawHeaders.push(duplicate,h[duplicate]);req.socket={remoteAddress};req.method=method;req.url=url;
 let response;const allHeaders={};const res={statusCode:0,setHeader(k,v){allHeaders[k.toLowerCase()]=v;},end(value){response={code:this.statusCode,headers:allHeaders,body:JSON.parse(value)}}};
 await handler(req,res);return response;
}

test('default is disabled and default project-operation policy still locks export',async()=>{
 const r=await request(createPrivateExportHost(),input);assert.equal(r.code,404);assert.equal(r.body.reason,'ROUTE_DISABLED');
 assert.throws(()=>prepareProjectOperation('gh_project_export',input),/operation remains locked/);
 assert.throws(()=>createPrivateExportHost({enabled:true,host,dedicatedSecret:'short',target}),/explicit dedicated/i);
 assert.throws(()=>fixture('',{host:'0.0.0.0:8765'}),/explicit dedicated/i);
 assert.throws(()=>fixture('',{limits:{backend:'unexpected'}}),/bounded export limits/i);
});
test('real guarded read entrypoint returns exact JSON/CSV scope with no-store and no arbitrary files',async()=>{
 for(const archive of ['active','archived','all']){
  const f=fixture(),r=await request(f.handler,{...input,archive});
  assert.equal(r.code,200);assert.equal(r.body.status,'COMPLETE');assert.equal(r.headers['cache-control'],'no-store');assert.equal(r.headers['x-content-type-options'],'nosniff');
  const report=JSON.parse(r.body.content);assert.equal(report.project.id,target.projectId);assert.equal(report.scope.archive,archive);
  assert.equal(report.items.nodes.length,archive==='all'?2:1);assert.deepEqual(report.views.nodes,views);assert.equal(f.auths,2);
 }
 const f=fixture();const r=await request(f.handler,{...input,format:'csv'});assert.equal(r.code,200);assert.match(r.body.content,/^section,index,json\r\n/);
 assert.equal(fallback,0);assert.equal(network,0);
});
test('wrong host, actor credential, origin, forwarded header, duplicate credential, off-loopback never query',async()=>{
 const options=[{headers:{authorization:'Bearer '+ 'B'.repeat(43)}},{headers:{host:'wrong:8765'}},{remoteAddress:'192.0.2.1'},{headers:{origin:'https://example.invalid'}},{headers:{'x-forwarded-for':'127.0.0.1'}},{headers:{'tailscale-user-login':'fixture-owner'}},{duplicate:'authorization'},{duplicate:'host'}];
 for(const opt of options){const f=fixture();const r=await request(f.handler,input,opt);assert.equal(r.code,403);assert.equal(r.body.reason,'SCOPE_DENIED');assert.equal(f.calls,0);}
});
test('only POST to exact owner-local endpoint, strict media type, bounded valid JSON',async()=>{
 for(const [opts,code] of [[{url:'/proposal'},404],[{url:'/private/export?x=1'},404],[{method:'GET'},404],[{headers:{'content-type':'text/plain'}},415],[{rawBody:'[]'},400],[{rawBody:'{bad'},400],[{rawBody:'x'.repeat(5000)},413],[{headers:{'content-length':'999999'}},413],[{headers:{'content-length':'1'}},400]]) {
  const f=fixture();const r=await request(f.handler,input,opts);assert.equal(r.code,code);assert.equal(f.calls,0);
 }
});
test('wrong exact project/owner or path, audience, authorization denied before any backend reads',async()=>{
 for(const [mode,args] of [['',{...input,owner:'OTHER'}],['',{...input,number:23}],['',{...input,path:'/tmp/private.json'}],['',{...input,principal:'fixture-owner'}],['wrong-audience',input],['unapproved-audience',input],['unauthorized',input]]){
  const f=fixture(mode),r=await request(f.handler,args);assert.equal(r.code,403);assert.equal(r.body.reason,'SCOPE_DENIED');assert.equal(f.calls,0);
 }
});
test('partial/missing/cross-repo/pagination/archive/count drift errors never send content or credentials',async()=>{
 for(const [mode,reason] of [['cross-repo','CONTENT_UNAVAILABLE'],['partial','CONTENT_UNAVAILABLE'],['response-secret','CONTENT_UNAVAILABLE'],['pagination-gap','PAGINATION_INCOMPLETE'],['count-drift','PAGINATION_INCOMPLETE'],['duplicate','PAGINATION_INCOMPLETE'],['archive-mismatch','PAGINATION_INCOMPLETE'],['page-error','BACKEND_UNAVAILABLE'],['backend-error','BACKEND_UNAVAILABLE'],['drift','INVENTORY_CHANGED'],['public','SCOPE_DENIED'],['revoked','SCOPE_DENIED']]){
  const f=fixture(mode);const r=await request(f.handler,{...input,archive:mode==='archive-mismatch'?'active':'all'});assert.equal(r.code,reason==='SCOPE_DENIED'?403:409,mode);assert.equal(r.body.reason,reason,mode);assert.equal('content'in r.body,false);assert.doesNotMatch(JSON.stringify(r),/PRIVATE_SECRET_TOKEN/);
 }
});
test('limits apply to output, rows, native pages and response bytes',async()=>{
 for(const limits of [{maxOutputBytes:64},{maxRows:2},{maxPages:2},{maxResponseBytes:50}]){
  const f=fixture('',{limits});const r=await request(f.handler);assert.equal(r.code,409);assert.equal(r.body.reason,'OUTPUT_LIMIT');assert.equal('content'in r.body,false);
 }
});
test('single active export: busy rejection and no backend fallback, no mutation',async()=>{
 let release;const wait=new Promise(r=>{release=r});let gateStarted;const reached=new Promise(r=>{gateStarted=r});
 const f=fixture('',{authorizeScope:async proof=>{gateStarted();await wait;return {allowed:true,projectId:proof.projectId,audience:proof.actor.audience,privateOwnerOnly:true}}});
 const first=request(f.handler);await reached;const other=await request(f.handler);assert.equal(other.code,429);assert.equal(other.body.reason,'BUSY');release();assert.equal((await first).code,200);assert.equal(fallback,0);assert.equal(network,0);
});

test('host time limit latches failed asynchronous backend or scope callback without another read',async()=>{
 const f=fixture('backend-timeout',{limits:{maxDurationMs:30}});
 const r=await request(f.handler);assert.equal(r.code,409);assert.deepEqual(r.body,{ok:false,status:'DENIED',reason:'TIME_LIMIT'});assert.equal(f.calls,1);
 assert.deepEqual((await request(f.handler)).body,r.body);assert.equal(f.calls,1);
 const g=fixture('',{limits:{maxDurationMs:30},authorizeScope:async()=>new Promise(()=>{})});
 const q=await request(g.handler);assert.deepEqual(q.body,r.body);assert.equal(g.calls,0);
 assert.deepEqual((await request(g.handler)).body,r.body);assert.equal(g.calls,0);
});
