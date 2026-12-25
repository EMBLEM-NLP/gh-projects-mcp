import{test}from'node:test';import assert from'node:assert/strict';
import{REPOSITORY_READ_QUERY,DRAFT_READ_QUERY}from'./membership-conversion-reader.mjs';
import{createFixedViewRenameReader,createFixedViewRenamePlan,VIEW_RENAME_MUTATION}from'./view-rename-plan.mjs';
import{normalizeView}from'../../lib/view-api.mjs';
import{readProjectItems}from'../../lib/project-reads.mjs';
const target={owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repoOwner:'FIXTURE',repo:'private-canary',repositoryId:'R_PRIVATE',viewId:'PVTV_TARGET',controlViewId:'PVTV_CONTROL',viewNumber:2,oldName:'Disposable View',newName:'Renamed Disposable View'};
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}});
const record={id:'I_SOURCE',number:1,title:'Membership canary',body:'source',url:'https://github.com/FIXTURE/private-canary/issues/1',state:'OPEN',repository:{id:'R_PRIVATE'},assignees:page([]),labels:page([]),milestone:null};
const _converted={...record,id:'I_CREATED',number:2,title:'Conversion canary',body:'draft exact',url:'https://github.com/FIXTURE/private-canary/issues/2'};
const draft={id:'DI_SOURCE',title:'Conversion canary',body:'draft exact',__typename:'DraftIssue'};
const field={id:'PVTSSF_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,type:'ProjectV2SingleSelectField',options:[{id:'todo',name:'Todo',color:'GRAY',description:''}]};
const value={__typename:'ProjectV2ItemFieldSingleSelectValue',optionId:'todo',name:'Todo',color:'GRAY',field:{id:field.id,name:'Status'}};
const _newFields={[field.id]:{type:value.__typename,optionId:'todo',name:'Todo',color:'GRAY'}};
const draftRow={id:'PVTI_DRAFT',type:'DRAFT_ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:draft,fieldValues:page([value])};
const _nativeRow=r=>({id:'PVTI_'+r.id,type:'ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:{id:r.id,number:r.number,title:r.title,body:r.body,url:r.url,state:r.state,repository:{nameWithOwner:'FIXTURE/private-canary'},__typename:'Issue'},fieldValues:page([value,{__typename:'ProjectV2ItemFieldRepositoryValue'}])});
const clone=structuredClone;
function fixture(){
 const backing={items:[clone(draftRow)],records:[clone(record)],fields:[clone(field)],views:[],nativeViews:[],statusUpdates:[{id:'PSU_FIXTURE',body:'control status',status:'ON_TRACK'}],workflows:[],repoId:target.repositoryId,visibility:'PRIVATE',audit:true,external:true,calls:[],draftAssignees:[],changeOnRead:false};
 const raw=(id,name,number)=>({id,name,number,layout:'TABLE_LAYOUT',filter:'status:Todo',createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',configuration:{visibleFields:{nodes:[{id:field.id,name:field.name,dataType:field.dataType,__typename:field.type}],pageInfo:{hasNextPage:false,endCursor:null}}},sortByFields:page([]),groupByFields:page([]),verticalGroupByFields:page([])});
 backing.nativeViews=[raw(target.controlViewId,'Control View',1),raw(target.viewId,target.oldName,target.viewNumber)];
 const syncViews=()=>{backing.views=backing.nativeViews.map(normalizeView)};
 syncViews();
 const response=v=>({content:[{type:'text',text:JSON.stringify(v)}]});
 const query=async(q,args)=>{
   backing.calls.push(q===REPOSITORY_READ_QUERY?'repository':q===DRAFT_READ_QUERY?'draft':'unexpected');
   assert.match(q,/^query /); // never invoke a mutation in read adapter
   if(q===REPOSITORY_READ_QUERY){assert.deepEqual(args,{owner:target.repoOwner,repo:target.repo});return{data:{repository:{id:backing.repoId,name:target.repo,owner:{login:target.repoOwner},visibility:backing.visibility,isArchived:false,hasIssuesEnabled:true,issues:{...page(backing.records),...(backing.truncated?{pageInfo:{hasNextPage:true}}:{})},pullRequests:page([])}}};}
   assert.equal(q,DRAFT_READ_QUERY);const row=backing.items.find(x=>x.id===args.itemId);return{data:{node:{id:args.itemId,project:{id:target.projectId},isArchived:false,type:row.type,content:{...row.content,assignees:page(backing.draftAssignees)}}}};
 };
 const callRead=async(n,args)=>{
   backing.calls.push(n);
   if(n==='gh_project_snapshot'){
    return response({project:{id:target.projectId,owner:target.owner,number:target.number,visibility:'PRIVATE',closed:false,title:'Disposable',updatedAt:'2026-01-01T00:00:00Z'},items:{nodes:backing.items.map(i=>({id:i.id,type:i.type,archived:i.isArchived,content:{id:i.content.id,title:i.content.title,...(i.type!=='DRAFT_ISSUE'?{number:i.content.number,url:i.content.url,state:i.content.state}:{})},status:{optionId:'todo',name:'Todo'}})),returnedCount:backing.items.length,githubConnectionTotalCount:backing.items.length,query:null,nextCursor:null,hasNextPage:false},fields:{nodes:backing.fields,totalCount:backing.fields.length,truncated:false},views:{nodes:backing.views,totalCount:backing.views.length,truncated:false}});
   }
   if(n==='gh_project_item_list'){
    assert.equal(args.archive,'all');
    // Run actual pinned repo readProjectItems normalizer, same one registered by server-factory.
    const value=readProjectItems('organization',()=>({data:{organization:{projectV2:{id:target.projectId,updatedAt:'2026-01-01T00:00:00Z',items:page(backing.items)}}}}),{owner:target.owner,number:target.number,limit:args.pageSize,archive:args.archive});
    if(backing.badPage)value.complete=false;
    return response(value);
   }
   if(n==='gh_project_field_list')return response(backing.fields);
   if(n==='gh_project_views_list')return response(backing.views);
   if(n==='gh_status_update_list'){
    if(backing.statusPages){const index=args.cursor?1:0;return response({nodes:[backing.statusUpdates[index]],totalCount:2,hasNextPage:index===0,nextCursor:index===0?'S_NEXT':null});}
    return response({nodes:backing.statusUpdates,totalCount:backing.statusUpdates.length,hasNextPage:false,nextCursor:null});
   }
   if(n==='gh_project_workflow_list')return response({nodes:backing.workflows,totalCount:backing.workflows.length,hasNextPage:false,nextCursor:null});
   throw Error('unexpected read');
 };
 const verifyIsolation=async audit=>({verified:backing.audit,projectId:target.projectId,repositoryId:target.repositoryId,scopeFingerprint:audit.scopeFingerprint,auditId:'fixture-only',externalSideEffectsExcluded:backing.external,workflowTriggersVerified:backing.audit});
 const backend={gql(document,...flags){
 if(document===VIEW_RENAME_MUTATION){
   assert.deepEqual(flags,['-f','view='+target.viewId,'-f','title='+target.newName]);backing.mutations=(backing.mutations??0)+1;
   backing.nativeViews[1].name=target.newName;backing.nativeViews[1].updatedAt='2026-01-02T00:00:00Z';
   if(backing.collateral)backing.nativeViews[0].filter='changed';
   if(backing.incompleteAfterWrite)backing.nativeViews[1].configuration.visibleFields.pageInfo.hasNextPage=true;
   syncViews();
   if(backing.throwAck)throw Error('lost ACK');
   return {data:{updateProjectV2View:{projectV2View:{id:backing.badAck?'PVTV_WRONG':target.viewId,name:target.newName}}}};
 }
 assert.match(document,/^query ProjectViews/);assert.ok(!document.includes('visibleFields(first: 100) { totalCount'));
 const after=flags.find(x=>x.startsWith('after='));const idx=after?1:0;let node=clone(backing.nativeViews[idx]);if(idx===1&&backing.badCursor)node.id=backing.nativeViews[0].id;
 return {data:{organization:{projectV2:{id:target.projectId,url:'https://github.com/orgs/FIXTURE/projects/22',updatedAt:'2026-01-01T00:00:00Z',views:{totalCount:2,nodes:[node],pageInfo:{hasNextPage:idx===0,endCursor:idx===0?'NEXT':null}}}}}};
 }};
 const readState=createFixedViewRenameReader({target,callRead,query,verifyIsolation,backend,ownerRoot:()=> 'organization'});
 return {backing,readState,backend,syncViews};
}


import {Readable} from 'node:stream';
import {generateKeyPairSync,createHash,sign,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {createOwnerCanaryHost} from './owner-canary-host.mjs';
import {openCanaryJournal} from './canary-journal.mjs';
import {createApprovalProposalSurface} from '../../lib/approval-proposal-surface.mjs';
const origin='https://fixture.example.ts.net:8444',host='fixture.example.ts.net:8444',connectorHost='127.0.0.1:8771',ownerLogin='owner@example.test',secret='X'.repeat(43),grant='Y'.repeat(32),operation='gh_project_view_edit';
const tools=JSON.parse(readFileSync(new URL('../../contracts/tools.json',import.meta.url),'utf8')).tools;
const sha=b=>createHash('sha256').update(b).digest();
function fixtureKey(){
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url'),publicKey=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));let counter=0;
 return {store:{getCredential:async()=>({id,publicKey,counter}),storeCredential:async()=>false,commitCounter:async(_c,k,old,next)=>{if(k!==id||counter!==old)return false;counter=next;return true;}},signed(v){const clientData=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:v.options.challenge,origin,crossOrigin:false}));const c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([sha('fixture.example.ts.net'),Buffer.from([5]),c]);return{id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:clientData.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,sha(clientData)]),key.privateKey).toString('base64url')}};}};
}

async function routeFixture(t){
 const f=fixture(),plan=await createFixedViewRenamePlan({target,readState:f.readState}),args={owner:target.owner,number:target.number,viewName:target.oldName,name:target.newName};
 const credentials=fixtureKey(),directory=mkdtempSync(join(tmpdir(),'view-rename-owner-'));let journal=openCanaryJournal(directory);
 t.after(()=>{journal.close();rmSync(directory,{recursive:true,force:true});});
 const config={origin,ownerLogin,principal:'fixture-private-connector',audience:'fixture-rename-only',connectorHost,connectorSecret:secret,grant,viewRenamePlan:plan,viewRenameTarget:target,viewRenameBackend:f.backend,credentialStore:credentials.store};
 let svc=createOwnerCanaryHost({...config,journal});const transport={};
 async function call(side,url,body,headers={},remote='127.0.0.1'){
 const req=Readable.from(body===undefined?[]:[JSON.stringify(body)]);req.url=url;req.method=body===undefined?'GET':'POST';req.socket={remoteAddress:remote};req.headers={host:side==='connector'?connectorHost:host,...(side==='connector'?{authorization:'Bearer '+secret}:{'tailscale-user-login':ownerLogin,origin}),'content-type':'application/json',...headers};const res={setHeader(){},end(b){this.body=b}};
 await svc[side](req,res);let data;try{data=JSON.parse(res.body);}catch{data=res.body;}return {code:res.statusCode,data};
 }
 const surfaceConfig={protectedTools:tools,protectedRead:async()=>({content:[{type:'text',text:'fixture read'}]}),authenticatedSession:async c=>c===transport?transport:null,bridge:{request:async(_s,n,a)=>{const r=await call('connector','/proposal',{name:n,arguments:a});if(r.code!==200)throw Error('proposal denied');return r.data;}}};
 const surface=createApprovalProposalSurface({...surfaceConfig,proposalOperation:operation,enableViewRename:true});
 async function submit(){const p=JSON.parse((await surface.call({name:operation,arguments:args},transport)).content[0].text);assert.equal(p.mutated,false);assert.equal(p.requiresIndependentOwnerApproval,true);return new URL(p.approvalUrl).pathname.split('/').at(-1);}
 function restart(){journal.close();journal=openCanaryJournal(directory);svc=createOwnerCanaryHost({...config,journal});}
 return {...f,plan,args,config,credentials,transport,call,surface,surfaceConfig,submit,restart,journal:()=>journal,calls:()=>f.backing.mutations??0};
}
test('title-only proposal registration is explicitly exclusive, rejects broad or alternate routes',async t=>{
 const f=await routeFixture(t);
 assert.throws(()=>createApprovalProposalSurface({...f.surfaceConfig,proposalOperation:operation}),/exclusive/);
 assert.throws(()=>createApprovalProposalSurface({...f.surfaceConfig,enableViewRename:true}),/exclusive/);
 assert.throws(()=>createApprovalProposalSurface({...f.surfaceConfig,proposalOperations:[operation,'gh_project_item_edit'],enableViewRename:true}),/exclusive/);
 assert.throws(()=>createApprovalProposalSurface({...f.surfaceConfig,proposalOperations:[operation,'gh_project_item_add'],enableViewRename:true,enableMembershipAdd:true}),/exclusive/);
 for(const extra of [{target:{}},{draftCreationPlan:{}},{membershipAddPlan:{}},{writeOnce:()=>({ok:true})},{viewRenameTarget:{...target,viewNumber:1}},{viewRenameTarget:{...target,controlViewId:'PVTV_OTHER'}}])assert.throws(()=>createOwnerCanaryHost({...f.config,journal:f.journal(),...extra}),/exclusive/);
 assert.throws(()=>createOwnerCanaryHost({...f.config,journal:f.journal(),viewRenamePlan:{...f.plan,display:{...f.plan.display,viewNumber:1}}}),/exclusive/);
 assert.equal(f.surface.listTools().tools.length,61);
 assert.match(f.surface.listTools().tools.find(x=>x.name===operation).description,/title-only/);
 assert.equal((await f.call('connector','/proposal',{name:operation,arguments:f.args},{authorization:'Bearer wrong'})).code,403);
 assert.equal((await f.call('connector','/proposal',{name:operation,arguments:f.args},{},'192.0.2.1')).code,403);
 await assert.rejects(f.surface.call({name:operation,arguments:f.args},{}));
 for(const extra of [{name:'wrong'},{viewName:'wrong'},{layout:'board'},{filter:'is:issue'},{groupBy:'Status'},{visibleFieldIds:['wrong']},{showHierarchy:true},{confirm:true}])
  {await assert.rejects(f.surface.call({name:operation,arguments:{...f.args,...extra}},f.transport));assert.equal((await f.call('connector','/proposal',{name:operation,arguments:{...f.args,...extra}})).code,409);}
 for(const name of ['gh_project_item_add','gh_project_draft_edit','gh_project_item_create','gh_project_item_edit','gh_project_view_create','gh_project_view_create_ordered','gh_project_view_delete','gh_project_export']){
  await assert.rejects(f.surface.call({name,arguments:{}},f.transport));assert.equal((await f.call('connector','/proposal',{name,arguments:{}})).code,409);}
 assert.equal((await f.call('operator','/proposal',{name:operation,arguments:f.args})).code,404);
 assert.equal((await f.call('connector','/api/operator/review/anything/decision',{decision:'approve'})).code,404);
 assert.equal(f.calls(),0);assert.equal(await f.journal().state(f.plan.intentKey),null);
});
test('changed precondition after owner signs consumes the review and blocks writes without retry',async t=>{
 const f=await routeFixture(t),id=await f.submit(),path='/api/operator/review/'+id,review=(await f.call('operator',path)).data;
 const assertion=f.credentials.signed(review);
 f.backing.nativeViews[1].filter='is:pr';f.syncViews();
 assert.equal((await f.call('operator',path+'/decision',{decision:'approve',assertion})).code,409);assert.equal(f.calls(),0);assert.equal(await f.journal().state(f.plan.intentKey),null);
 assert.equal((await f.call('operator',path+'/decision',{decision:'approve',assertion})).code,409);await assert.rejects(f.submit());assert.equal(f.calls(),0);
});
test('real proposal and owner routes: denial, exact signed passkey, identity ack, replay and restart',async t=>{
 const f=await routeFixture(t);let id=await f.submit(),path='/api/operator/review/'+id;
 assert.equal((await f.call('operator',path+'/decision',{decision:'deny'})).data.status,'denied');assert.equal(f.calls(),0);assert.equal(await f.journal().state(f.plan.intentKey),null);
 id=await f.submit();path='/api/operator/review/'+id;const review=(await f.call('operator',path)).data;
 assert.equal(review.name,operation);assert.deepEqual(review.arguments,f.args);
 assert.equal(review.display.viewId,target.viewId);assert.equal(review.display.controlViewId,target.controlViewId);
 assert.equal(review.display.oldName,target.oldName);assert.equal(review.display.newName,target.newName);
 assert.match((await f.call('operator','/api/canary/status')).data.scope,/title rename/);
 assert.match((await f.call('operator','/approval/'+id)).data,/Rename saved view/);
 const assertion=f.credentials.signed(review);
 assert.equal((await f.call('operator',path+'/decision',{decision:'approve',assertion},{'tailscale-user-login':'other'})).code,403);
 assert.equal((await f.call('connector',path+'/decision',{decision:'approve',assertion})).code,404);
 assert.equal((await f.call('operator',path+'/decision',{decision:'approve',assertion})).data.status,'executed');
 assert.equal(f.calls(),1);assert.equal(await f.journal().state(f.plan.intentKey),'verified');assert.equal((await f.plan.read()).viewId,target.viewId);
 assert.equal((await f.call('operator',path+'/decision',{decision:'approve',assertion})).code,409);
 await assert.rejects(f.submit());f.restart();assert.equal(await f.journal().state(f.plan.intentKey),'verified');await assert.rejects(f.submit());assert.equal(f.calls(),1);
});
test('incomplete native nested view after exact signed write remains permanently uncertain, no retry',async t=>{
 const f=await routeFixture(t),id=await f.submit(),path='/api/operator/review/'+id,review=(await f.call('operator',path)).data;
 f.backing.incompleteAfterWrite=true;
 const result=await f.call('operator',path+'/decision',{decision:'approve',assertion:f.credentials.signed(review)});
 assert.equal(result.data.status,'uncertain');assert.equal(f.calls(),1);assert.equal(await f.journal().state(f.plan.intentKey),'uncertain');
 await assert.rejects(f.submit());f.restart();assert.equal(await f.journal().state(f.plan.intentKey),'uncertain');await assert.rejects(f.submit());assert.equal(f.calls(),1);
});
test('native wrong acknowledgement is uncertain even when intended rename reads back exactly',async t=>{
 const f=await routeFixture(t),id=await f.submit(),path='/api/operator/review/'+id,review=(await f.call('operator',path)).data;
 f.backing.badAck=true;const result=await f.call('operator',path+'/decision',{decision:'approve',assertion:f.credentials.signed(review)});
 assert.equal(result.data.status,'uncertain');assert.equal(f.calls(),1);assert.equal((await f.plan.read()).after,true);assert.equal(await f.journal().state(f.plan.intentKey),'uncertain');
 await assert.rejects(f.submit());f.restart();await assert.rejects(f.submit());assert.equal(f.calls(),1);
});

