import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,renameSync,rmSync,symlinkSync,writeFileSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSyntheticPrivateExportDelivery,verifySyntheticPrivateExportReceipt,SYNTHETIC_PRIVATE_EXPORT_TARGET as target,SYNTHETIC_PRIVATE_EXPORT_INPUT as input} from '../pilots/mobile-approval/synthetic-private-export-delivery.mjs';
import {PRIVATE_EXPORT_IDENTITY} from '../pilots/mobile-approval/fixed-private-export.mjs';
import {projectQuery,pageQuery} from '../lib/tools-project-export.mjs';
import {setBackendForTests} from '../lib/gql.mjs';
import {prepareProjectOperation} from '../lib/project-operation-policy.mjs';

let forbidden=0;setBackendForTests({gql(){forbidden++;throw Error('forbidden');}});globalThis.fetch=async()=>{forbidden++;throw Error('forbidden')};
const actor=Object.freeze({principal:target.principal,audience:target.audience});
const board={id:target.projectId,number:target.number,title:'Synthetic only',url:`https://github.com/orgs/${target.owner}/projects/${target.number}`,closed:false,updatedAt:'2030-01-01T00:00:00Z'};
const rows={
 fields:[{id:'FIELD_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,__typename:'ProjectV2SingleSelectField',options:[{id:'TODO',name:'Todo'}]}],
 views:[{id:'VIEW1',number:1,name:'Synthetic table',layout:'TABLE_LAYOUT',filter:''},{id:'VIEW2',number:2,name:'Synthetic board',layout:'BOARD_LAYOUT',filter:'status:Todo'}],
 statusUpdates:[{id:'UPDATE1',status:'ON_TRACK',body:'Synthetic only',startDate:null,targetDate:null,createdAt:'2030-01-01T00:00:00Z',updatedAt:'2030-01-01T00:00:00Z'}],
 items:[{id:'ITEM1',type:'DRAFT_ISSUE',isArchived:false,content:{__typename:'DraftIssue',id:'D1',title:'Synthetic draft'},status:{optionId:'TODO',name:'Todo'}},{id:'ITEM2',type:'ISSUE',isArchived:true,content:{__typename:'Issue',id:'I1',number:2,title:'Synthetic archived issue',state:'OPEN',url:`https://github.com/${target.repositories[0]}/issues/2`,parent:null,subIssuesSummary:null},status:null}]
};
const slot='synthetic-private-export-acceptance';
const createRoot=tt=>{const root=realpathSync(mkdtempSync(join(tmpdir(),'synthetic-export-')));chmodSync(root,0o700);tt.after(()=>rmSync(root,{recursive:true,force:true}));return root;};
function fixture(root,options={}){
 let requests=0,scopeCalls=0,destinationCalls=0;
 const backend={gql:async(q,...flags)=>{
  requests++;assert.match(q,/^query /);assert.doesNotMatch(q,/mutation/i);
  if(options.timeout)return new Promise(()=>{});
  if(q===PRIVATE_EXPORT_IDENTITY||q===projectQuery)return {data:{repositoryOwner:{login:target.owner,projectV2:{...board,...(q===PRIVATE_EXPORT_IDENTITY?{public:false}:{})}}}};
  const key=Object.keys(rows).find(k=>q===pageQuery(k,input.archive));assert.ok(key);
  const start=Number(flags.find(x=>x.startsWith('cursor='))?.slice(7)??0),size=Number(flags.find(x=>x.startsWith('size=')).slice(5));
  const data=structuredClone(rows[key]);if(options.partial&&key==='items')data[0].content=null;
  return {data:{node:{id:board.id,updatedAt:board.updatedAt,[key]:{totalCount:data.length,nodes:data.slice(start,start+size),pageInfo:{endCursor:String(start+size),hasNextPage:start+size<data.length}}}}};
 }};
 const authorizeScope=async proof=>{scopeCalls++;assert.deepEqual(proof.actor,actor);assert.equal(proof.projectId,target.projectId);return {allowed:!(options.revokeScope&&scopeCalls>1),projectId:target.projectId,audience:target.audience,privateOwnerOnly:true};};
 const authorizeDestination=(session,proof)=>{destinationCalls++;options.onDestination?.(destinationCalls,proof);if(session!=='fixture-owner'||options.revokeAt===destinationCalls)return {allowed:false};return {...actor,allowed:true,ownerOnly:true,syntheticOnly:true,destination:proof.destination,scopeFingerprint:proof.scopeFingerprint,destinationFingerprint:proof.destinationFingerprint};};
 const config={syntheticOnly:true,privateDirectory:root,authorizeDestination,authorizeScope,backend,...(options.limits?{limits:options.limits}:{})};
 const deliver=createSyntheticPrivateExportDelivery(config);
 const verify=receipt=>verifySyntheticPrivateExportReceipt({...config,session:'fixture-owner',expectedReceipt:receipt});
 return {deliver,verify,config,get requests(){return requests},get scopeCalls(){return scopeCalls},get destinationCalls(){return destinationCalls}};
}

test('actual guarded host exports complete bounded synthetic projection and verifies owner-only artifact/receipt readback',async tt=>{
 const root=createRoot(tt),f=fixture(root),out=await f.deliver('fixture-owner');assert.equal(out.ok,true,JSON.stringify(out));
 assert.equal(f.scopeCalls,2);assert.equal(f.destinationCalls,3);assert.ok(f.requests>=9);
 const dir=join(root,slot),p=join(dir,'projection.json'),bytes=readFileSync(p);
 assert.equal(lstatSync(dir).mode&0o777,0o700);
 for(const name of ['claim.json','projection.json','complete.json'])assert.equal(lstatSync(join(dir,name)).mode&0o777,0o600);
 assert.equal(out.receipt.bytes,bytes.length);assert.equal(out.receipt.sha256,createHash('sha256').update(bytes).digest('hex'));
 const actual=JSON.parse(bytes);
 for(const [kind,expected] of Object.entries(rows)){assert.deepEqual(actual[kind],{totalCount:expected.length,complete:true,nodes:expected});assert.equal(out.receipt.counts[kind],expected.length);}
 assert.equal(actual.scope.unavailableContent,0);assert.equal(actual.scope.archive,'all');assert.equal(actual.project.id,target.projectId);
 assert.deepEqual(f.verify(out.receipt),out);
 assert.equal(forbidden,0);
 assert.throws(()=>prepareProjectOperation('gh_project_export',input),/operation remains locked/);
});

test('non-owner, unapproved destination, symlink and nonprivate root fail before any reads or files',async tt=>{
 const root=createRoot(tt),f=fixture(root);assert.deepEqual(await f.deliver('other'),{ok:false,status:'DENIED',reason:'DESTINATION_DENIED'});
 assert.equal(f.requests,0);assert.equal(existsSync(join(root,slot)),false);
 const alias=join(root,'alias');symlinkSync(root,alias);
 assert.throws(()=>createSyntheticPrivateExportDelivery({...f.config,privateDirectory:alias}),/DESTINATION_DENIED/);
 chmodSync(root,0o755);assert.throws(()=>createSyntheticPrivateExportDelivery(f.config),/DESTINATION_DENIED/);chmodSync(root,0o700);
 assert.throws(()=>createSyntheticPrivateExportDelivery({...f.config,syntheticOnly:false}),/Explicit synthetic/);
});

test('same exact slot refuses duplicate or independent-instance restart without another native read',async tt=>{
 const root=createRoot(tt),f=fixture(root),result=await f.deliver('fixture-owner');assert.equal(result.ok,true);
 const count=f.requests;
 assert.equal((await f.deliver('fixture-owner')).reason,'DUPLICATE_OR_UNCERTAIN');assert.equal(f.requests,count);
 const next=fixture(root);assert.equal((await next.deliver('fixture-owner')).reason,'DUPLICATE_OR_UNCERTAIN');assert.equal(next.requests,0);
 assert.equal(next.verify(result.receipt).ok,true);
});

test('independent readback refuses artifact tamper, missing bytes, permission downgrade and mismatched receipt',async tt=>{
 for(const kind of ['tamper','missing','public','receipt']){
  const root=createRoot(tt),f=fixture(root),result=await f.deliver('fixture-owner');assert.equal(result.ok,true);
  const dir=join(root,slot),artifact=join(dir,'projection.json');
  if(kind==='tamper')writeFileSync(artifact,'{}');
  if(kind==='missing')rmSync(artifact);
  if(kind==='public')chmodSync(artifact,0o644);
  if(kind==='receipt')writeFileSync(join(dir,'complete.json'),'{}');
  assert.notEqual(f.verify(result.receipt).ok,true,kind);
  assert.equal((await fixture(root).deliver('fixture-owner')).reason,'DUPLICATE_OR_UNCERTAIN');
 }
});

test('scope revocation, partial projection and owner destination revocation preserve claim without deliverable',async tt=>{
 for(const [options,reason] of [[{revokeScope:true},'SCOPE_DENIED'],[{partial:true},'CONTENT_UNAVAILABLE'],[{revokeAt:2},'DESTINATION_DENIED'],[{revokeAt:3},'DESTINATION_DENIED']]){
  const root=createRoot(tt),f=fixture(root,options),r=await f.deliver('fixture-owner');assert.equal(r.reason,reason,JSON.stringify(options));
  const dir=join(root,slot);assert.equal(existsSync(join(dir,'claim.json')),true);assert.equal(existsSync(join(dir,'projection.json')),false);assert.equal(existsSync(join(dir,'complete.json')),false);
  assert.equal((await fixture(root).deliver('fixture-owner')).reason,'DUPLICATE_OR_UNCERTAIN');
 }
});

test('timeout consumes claim and native query cannot overlap a new attempt',async tt=>{
 const root=createRoot(tt),f=fixture(root,{timeout:true,limits:{maxDurationMs:30}});
 const first=f.deliver('fixture-owner');assert.equal((await f.deliver('fixture-owner')).reason,'DUPLICATE_OR_UNCERTAIN');
 assert.equal((await first).reason,'TIME_LIMIT');assert.equal(f.requests,1);
 assert.equal((await fixture(root).deliver('fixture-owner')).reason,'DUPLICATE_OR_UNCERTAIN');assert.equal(existsSync(join(root,slot,'complete.json')),false);
});

test('two independent instances cannot claim the same fixed owner destination concurrently',async tt=>{
 const root=createRoot(tt),a=fixture(root),b=fixture(root);
 const results=await Promise.all([a.deliver('fixture-owner'),b.deliver('fixture-owner')]);assert.equal(results.filter(r=>r.ok).length,1);assert.equal(results.filter(r=>r.reason==='DUPLICATE_OR_UNCERTAIN').length,1);
 assert.equal([a.requests,b.requests].filter(n=>n===0).length,1);assert.equal(forbidden,0);
});


test('destination authorizer-induced root replacement fails closed before allocation, artifact or receipt write',async tt=>{
 for(const phase of [1,2,3]){
  const root=createRoot(tt),backup=root+'-retained';
  tt.after(()=>rmSync(backup,{recursive:true,force:true}));
  const f=fixture(root,{onDestination:n=>{
   if(n!==phase)return;
   renameSync(root,backup);mkdirSync(root,{mode:0o700});
   if(phase>1)mkdirSync(join(root,slot),{mode:0o700});
  }});
  const result=await f.deliver('fixture-owner');
  assert.equal(result.reason,'DESTINATION_DENIED',String(phase));
  const replacement=join(root,slot),old=join(backup,slot);
  assert.equal(existsSync(join(replacement,'claim.json')),false);
  assert.equal(existsSync(join(replacement,'projection.json')),false);
  assert.equal(existsSync(join(replacement,'complete.json')),false);
  if(phase===1){assert.equal(f.requests,0);assert.equal(existsSync(replacement),false);}
  else{assert.equal(existsSync(join(old,'claim.json')),true);assert.equal(existsSync(join(old,'complete.json')),false);}
 }
});

test('authorizer-induced slot replacement with unchanged root never writes to replacement or loses original claim',async tt=>{
 const root=createRoot(tt),slotPath=join(root,slot),backup=join(root,'old-slot');
 const f=fixture(root,{onDestination:n=>{if(n===2){renameSync(slotPath,backup);mkdirSync(slotPath,{mode:0o700});}}});
 const result=await f.deliver('fixture-owner');assert.equal(result.reason,'DESTINATION_DENIED');
 assert.equal(existsSync(join(backup,'claim.json')),true);assert.equal(existsSync(join(slotPath,'projection.json')),false);assert.equal(existsSync(join(slotPath,'complete.json')),false);
});

test('final authorizer may not substitute or mutate artifact before receipt completion',async tt=>{
 for(const replace of [false,true]){
  const root=createRoot(tt),p=join(root,slot,'projection.json'),old=join(root,slot,'old-projection.json');
  const f=fixture(root,{onDestination:n=>{if(n===3){if(replace)renameSync(p,old);writeFileSync(p,'altered',{mode:0o600});}}});
  const result=await f.deliver('fixture-owner');assert.equal(result.reason,'ARTIFACT_UNCONFIRMED');
  assert.equal(existsSync(join(root,slot,'claim.json')),true);assert.equal(existsSync(join(root,slot,'complete.json')),false);
  if(replace){assert.equal(readFileSync(p,'utf8'),'altered');assert.equal(existsSync(old),true);}else assert.equal(existsSync(p),false);
 }
});

test('independent verifier refuses callback-time path and byte drift instead of returning stale success',async tt=>{
 for(const mutation of ['root-first','root-final','artifact-final']){
  const root=createRoot(tt),backup=root+'-retained';tt.after(()=>rmSync(backup,{recursive:true,force:true}));
  const f=fixture(root),result=await f.deliver('fixture-owner');assert.equal(result.ok,true);
  let calls=0;
  const auth=(session,proof)=>{
   calls++;
   if((mutation==='root-first'&&calls===1)||(mutation==='root-final'&&calls===2)){renameSync(root,backup);mkdirSync(root,{mode:0o700});mkdirSync(join(root,slot),{mode:0o700});}
   if(mutation==='artifact-final'&&calls===2)writeFileSync(join(root,slot,'projection.json'),'altered');
   return f.config.authorizeDestination(session,proof);
  };
  const observed=verifySyntheticPrivateExportReceipt({...f.config,session:'fixture-owner',authorizeDestination:auth,expectedReceipt:result.receipt});
  assert.equal(observed.ok,false,mutation);
  if(mutation.startsWith('root')){assert.equal(existsSync(join(root,slot,'projection.json')),false);assert.equal(existsSync(join(backup,slot,'claim.json')),true);}
 }
});
