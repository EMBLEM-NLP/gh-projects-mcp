import{test}from'node:test';import assert from'node:assert/strict';
import{REPOSITORY_READ_QUERY,DRAFT_READ_QUERY}from'./membership-conversion-reader.mjs';
import{createFixedViewRenameReader,VIEW_RENAME_MUTATION}from'./view-rename-plan.mjs';
import{normalizeView}from'../../lib/view-api.mjs';
import{readProjectItems}from'../../lib/project-reads.mjs';
const target={owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repoOwner:'FIXTURE',repo:'private-canary',repositoryId:'R_PRIVATE',viewId:'PVTV_TARGET',controlViewId:'PVTV_CONTROL',viewNumber:2,oldName:'Disposable View',newName:'Renamed Disposable View',githubLogin:'fixture-owner',statusFieldId:'PVTSSF_STATUS',todoOptionId:'todo'};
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
 return {backing,readState,backend,syncViews,query,callRead};
}



import {Readable} from 'node:stream';
import {generateKeyPairSync,createHash,sign,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {createOwnerCanaryHost} from './owner-canary-host.mjs';
import {openCanaryJournal} from './canary-journal.mjs';
import {createApprovalProposalSurface} from '../../lib/approval-proposal-surface.mjs';
import {prepareAuditedViewRenameHost,isAuditedViewRenameCapability,VIEW_RENAME_SCOPE_QUERY,VIEW_RENAME_WORKFLOW_QUERY} from './audited-view-rename-host.mjs';
const origin='https://fixture.example.ts.net:8444',host='fixture.example.ts.net:8444',connectorHost='127.0.0.1:8771',ownerLogin='owner@example.test',secret='X'.repeat(43),grant='Y'.repeat(32),operation='gh_project_view_edit';
const tools=JSON.parse(readFileSync(new URL('../../contracts/tools.json',import.meta.url),'utf8')).tools;
const sha=b=>createHash('sha256').update(b).digest();
function fixtureKey(){
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url'),publicKey=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));let counter=0;
 return {store:{getCredential:async()=>({id,publicKey,counter}),storeCredential:async()=>false,commitCounter:async(_c,k,old,next)=>{if(k!==id||counter!==old)return false;counter=next;return true;}},signed(v){const clientData=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:v.options.challenge,origin,crossOrigin:false}));const c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([sha('fixture.example.ts.net'),Buffer.from([5]),c]);return{id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:clientData.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,sha(clientData)]),key.privateKey).toString('base64url')}};}};
}


const timestamp='2026-12-25T15:00:00.000Z',projectUrl='https://github.com/orgs/FIXTURE/projects/22',repoUrl='https://github.com/FIXTURE/private-canary',orgUrl='https://github.com/organizations/FIXTURE/settings';
const workflow={id:'PVTW_TEST',name:'Item added to project',number:6,enabled:true,updatedAt:timestamp,project:{id:target.projectId}};
const appRaw={id:111,app_id:222,app_slug:'fixture-readonly',updated_at:timestamp,repository_selection:'selected',suspended_at:null,permissions:{issues:'read'},events:['projects_v2']};
const appNormalized={id:111,appId:222,slug:'fixture-readonly',updatedAt:timestamp,repositorySelection:'selected',suspendedAt:null,permissions:{issues:'read'},events:['projects_v2']};
const evidence=(sourceUrl,observed=undefined)=>({sourceUrl,observedAt:timestamp,evidenceSha256:'a'.repeat(64),...(observed!==undefined?{observed}: {})});
function audit(){
 return {schema:'view-rename-owner-audit-v1',reviewerLogin:target.githubLogin,target:structuredClone(target),auditedAt:timestamp,expiresAt:'2026-12-25T15:15:00.000Z',
  expectedEffect:{operation,projectId:target.projectId,viewId:target.viewId,viewNumber:target.viewNumber,oldName:target.oldName,newName:target.newName,unchanged:['layout','filter','visibleFields','sort','grouping','peerViews','projectItems','fieldValues','repositoryRecords','workflows','statusUpdates']},
  viewReview:evidence(projectUrl+'/views/2'),
  workflows:[{...workflow,fullDatabaseId:'12345',rule:{kind:'item-added',trigger:'issue-or-pull-request-added',action:'set-status',fieldId:target.statusFieldId,status:'Todo',optionId:target.todoOptionId},viewNameDependency:false,triggeredByTitleRename:false,...evidence(projectUrl+'/workflows/12345')}],
  external:{repoActions:evidence(repoUrl+'/actions',[]),repoHooks:evidence(repoUrl+'/settings/hooks',[]),orgHooks:evidence(orgUrl+'/hooks',[]),installations:evidence(orgUrl+'/installations',[appNormalized]),
   pollingReview:evidence(orgUrl+'/installations',[{id:111,appSlug:appNormalized.slug,installationUpdatedAt:timestamp,method:'verified-read-only-installation',...evidence(orgUrl+'/installations/111')}]),
   knownAutomations:{...evidence(orgUrl+'/installations',[]),method:'independently-reviewed-known-automation-registry'},
   eventModel:{...evidence('https://docs.github.com/en/webhooks/webhook-events-and-payloads'),possibleProjectEvents:['project','project_card','project_column','projects_v2','projects_v2_item','projects_v2_status_update'],assumesNoWebhook:false}}};
}
function setup(t){
 const f=fixture();f.backing.workflows=[structuredClone(workflow)];const directory=mkdtempSync(join(tmpdir(),'audited-view-rename-')),auditPath=join(directory,'owner-audit.json');let journal=openCanaryJournal(directory),now=Date.parse(timestamp)+60000,currentAudit=audit(),auditSha;
 let reads=0,apps=structuredClone(appRaw),scopeMode='ok',externalMode='ok',preparedPlan,claimedInstallations=0,expireAfterClaimed=0,expiryTime=0;
 t.after(()=>{journal.close();rmSync(directory,{recursive:true,force:true});});
 const native=f.backend;
 const backend={gql(document,...flags){
   if(document===VIEW_RENAME_SCOPE_QUERY){
    reads++;assert.deepEqual(flags,['-f','owner='+target.owner,'-F','number='+target.number,'-f','repo='+target.repo]);
    return {data:{viewer:{login:scopeMode==='viewer'?'wrong':target.githubLogin},organization:{login:target.owner,projectV2:{id:target.projectId,number:target.number,public:scopeMode==='public',closed:false,url:projectUrl},repository:{id:scopeMode==='repo'?'R_WRONG':target.repositoryId,nameWithOwner:target.owner+'/'+target.repo,visibility:'PRIVATE',isArchived:false,hasIssuesEnabled:true}}}};
   }
   if(document===VIEW_RENAME_WORKFLOW_QUERY){reads++;assert.deepEqual(flags,['-f','id='+target.projectId]);return {data:{node:{id:target.projectId,workflows:page(f.backing.workflows.map(w=>({...w,fullDatabaseId:'12345'})))}}};}
   if(document===REPOSITORY_READ_QUERY||document===DRAFT_READ_QUERY){reads++;const params={};for(let k=0;k<flags.length;k+=2){assert.equal(flags[k],'-f');const [key,val]=flags[k+1].split('=');params[key]=val;}return f.query(document,params);}
   return native.gql(document,...flags);
  },
  async gh(command,path){
   reads++;assert.equal(command,'api');assert.match(path,/\?per_page=100&page=1$/);
   if(externalMode==='unavailable')return {status:1,stdout:''};
   let data;
   if(path.includes('/actions/workflows'))data={total_count:externalMode==='actions'?1:0,workflows:externalMode==='actions'?[{id:1}]:[]};
   else if(path.includes('/hooks'))data=[];
   else if(path.includes('/installations')){
    data={total_count:1,installations:[apps]};
    if(preparedPlan&&await journal.state(preparedPlan.intentKey)==='claimed'){
     if(++claimedInstallations===expireAfterClaimed)now=expiryTime;
    }
   }
   else throw Error('unexpected external request');
   return {status:0,stdout:JSON.stringify(data)};
  }};
 function writeAudit(){const bytes=Buffer.from(JSON.stringify(currentAudit));writeFileSync(auditPath,bytes,{mode:0o600});auditSha=createHash('sha256').update(bytes).digest('hex');}
 writeAudit();
 const prepare=async(extra={})=>{const p=await prepareAuditedViewRenameHost({target,backend,callRead:f.callRead,auditFile:auditPath,auditSha256:auditSha,journal,now:()=>now,...extra});preparedPlan=p.viewRenamePlan;return p;};
 return {...f,backend,prepare,auditPath,writeAudit,get auditSha(){return auditSha},get audit(){return currentAudit},set audit(v){currentAudit=v},get clock(){return now},set now(v){now=v},expireOnClaimedInstallations(count,time){expireAfterClaimed=count;expiryTime=time},get claimedInstallations(){return claimedInstallations},set apps(v){apps=v},set scopeMode(v){scopeMode=v},set externalMode(v){externalMode=v},journal:()=>journal,calls:()=>f.backing.mutations??0,reads:()=>reads,restart(){journal.close();journal=openCanaryJournal(directory);}};
}
async function route(f){
 const prepared=await f.prepare(),cfg={origin,ownerLogin,principal:'fixture-private-connector',audience:'fixture-audited-rename',connectorHost,connectorSecret:secret,grant,credentialStore:fixtureKey().store,journal:f.journal(),now:()=>f.clock};
 const credentials=fixtureKey();cfg.credentialStore=credentials.store;
 let svc=createOwnerCanaryHost({...cfg,viewRenamePlan:prepared.viewRenamePlan,viewRenameTarget:prepared.viewRenameTarget,viewRenameBackend:prepared.viewRenameBackend});
 const transport={},args={owner:target.owner,number:target.number,viewName:target.oldName,name:target.newName};
 async function call(side,url,body){
  const req=Readable.from(body===undefined?[]:[JSON.stringify(body)]);req.url=url;req.method=body===undefined?'GET':'POST';req.socket={remoteAddress:'127.0.0.1'};req.headers={host:side==='connector'?connectorHost:host,...(side==='connector'?{authorization:'Bearer '+secret}:{'tailscale-user-login':ownerLogin,origin}),'content-type':'application/json'};const res={setHeader(){},end(b){this.body=b}};await svc[side](req,res);return {code:res.statusCode,data:JSON.parse(res.body)};
 }
 const surface=createApprovalProposalSurface({protectedTools:tools,protectedRead:async()=>({content:[{type:'text',text:'read'}]}),authenticatedSession:async c=>c===transport?transport:null,bridge:{request:async(_s,n,a)=>{const r=await call('connector','/proposal',{name:n,arguments:a});if(r.code!==200)throw Error('proposal refused');return r.data;}},proposalOperation:operation,enableViewRename:true});
 const submit=async()=>{const p=JSON.parse((await surface.call({name:operation,arguments:args},transport)).content[0].text);assert.equal(p.mutated,false);return '/api/operator/review/'+new URL(p.approvalUrl).pathname.split('/').at(-1);};
 return {prepared,credentials,call,surface,submit,cfg,transport,args};
}
test('audited host prepares read-only; fixed native writer denies before durable claim or wrong query',async t=>{
 const f=setup(t),prepared=await f.prepare();
 assert.equal(prepared.preflight.verifiedReadOnly,true);assert.equal(prepared.preflight.viewId,target.viewId);assert.equal(prepared.preflight.ownerAuditSha256,f.auditSha);
 assert.equal(f.calls(),0);assert.ok(f.reads()>0);assert.equal(await f.journal().state(prepared.viewRenamePlan.intentKey),null);
 await assert.rejects(prepared.viewRenameBackend.gql(VIEW_RENAME_MUTATION,'-f','view='+target.viewId,'-f','title='+target.newName),/durable claimed/);
 await assert.rejects(prepared.viewRenameBackend.gql(VIEW_RENAME_SCOPE_QUERY),/durable claimed/);assert.equal(f.calls(),0);
});
test('exact audited passkey owner route: deny, fresh approved review, native identity, durable replay refusal',async t=>{
 const f=setup(t),r=await route(f);let path=await r.submit();
 assert.equal((await r.call('operator',path+'/decision',{decision:'deny'})).data.status,'denied');assert.equal(f.calls(),0);
 path=await r.submit();const review=(await r.call('operator',path)).data;
 assert.equal(review.display.viewId,target.viewId);assert.equal(review.display.oldName,target.oldName);assert.equal(review.display.newName,target.newName);
 assert.equal((await r.call('operator',path+'/decision',{decision:'approve',assertion:r.credentials.signed(review)})).data.status,'executed');
 assert.equal(f.calls(),1);assert.equal(await f.journal().state(r.prepared.viewRenamePlan.intentKey),'verified');
 assert.equal((await r.prepared.viewRenamePlan.read()).after,true);await assert.rejects(r.submit());f.restart();
 assert.equal(await f.journal().state(r.prepared.viewRenamePlan.intentKey),'verified');await assert.rejects(f.prepare());assert.equal(f.calls(),1);
});
test('owner-only audit integrity, expiry and exact observed project/viewer/repository refuse read readiness',async t=>{
 const f=setup(t);
 await assert.rejects(f.prepare({auditSha256:'0'.repeat(64)}),/checksum/);
 chmodSync(f.auditPath,0o644);await assert.rejects(f.prepare(),/private exact audit/);chmodSync(f.auditPath,0o600);
 f.now=Date.parse('2026-12-25T15:16:00.000Z');await assert.rejects(f.prepare(),/expired/);f.now=Date.parse(timestamp)+60000;
 for(const mode of ['public','viewer','repo']){f.scopeMode=mode;await assert.rejects(f.prepare(),/private Project/);}f.scopeMode='ok';
 f.audit.expectedEffect.newName='wrong';f.writeAudit();await assert.rejects(f.prepare(),/title-only/);assert.equal(f.calls(),0);
});
test('unknown workflows, incomplete view and external changes cannot establish isolation',async t=>{
 const f=setup(t);f.backing.workflows[0].updatedAt='2026-12-25T15:01:00.000Z';await assert.rejects(f.prepare(),/workflow identity/);
 f.backing.workflows[0].updatedAt=timestamp;f.backing.badCursor=true;await assert.rejects(f.prepare(),/duplicate/);f.backing.badCursor=false;
 for(const mode of ['unavailable','actions']){f.externalMode=mode;await assert.rejects(f.prepare(),/external inventory|non-isolated/);}f.externalMode='ok';
 f.apps={...appRaw,permissions:{projects:'write'}};f.audit.external.installations.observed=[{...appNormalized,permissions:{projects:'write'}}];f.audit.external.pollingReview.observed[0].method='reviewed-client-configuration-excludes-project-and-view';f.writeAudit();
 await assert.rejects(f.prepare(),/Project listener/);assert.equal(f.calls(),0);
});
test('audit expires between review and signed decision; no mutation, no durable claim, no retry',async t=>{
 const f=setup(t),r=await route(f),path=await r.submit(),review=(await r.call('operator',path)).data;
 f.now=Date.parse('2026-12-25T15:16:00.000Z');
 assert.equal((await r.call('operator',path+'/decision',{decision:'approve',assertion:r.credentials.signed(review)})).code,409);
 assert.equal(f.calls(),0);assert.equal(await f.journal().state(r.prepared.viewRenamePlan.intentKey),null);await assert.rejects(r.submit());
});
test('wrong native acknowledgement after audited signed decision remains uncertain with durable consumed intent',async t=>{
 const f=setup(t),r=await route(f),path=await r.submit(),review=(await r.call('operator',path)).data;
 f.backing.badAck=true;assert.equal((await r.call('operator',path+'/decision',{decision:'approve',assertion:r.credentials.signed(review)})).data.status,'uncertain');
 assert.equal(f.calls(),1);assert.equal(await f.journal().state(r.prepared.viewRenamePlan.intentKey),'uncertain');await assert.rejects(r.submit());f.restart();await assert.rejects(f.prepare());assert.equal(f.calls(),1);
});

test('audited branded tuple is bound to exact plan, target, backend and journal; structural swap denied',async t=>{
 const f=setup(t),r=await route(f),p=r.prepared,cfg=r.cfg;
 assert.equal(isAuditedViewRenameCapability(p.viewRenamePlan,p.viewRenameTarget,p.viewRenameBackend,f.journal()),true);
 assert.ok(Object.isFrozen(p.viewRenamePlan));assert.ok(Object.isFrozen(p.viewRenameTarget));assert.ok(Object.isFrozen(p.viewRenameBackend));
 for(const extra of [
  {viewRenamePlan:{...p.viewRenamePlan}},
  {viewRenameTarget:{...p.viewRenameTarget}},
  {viewRenameBackend:{...p.viewRenameBackend}},
  {journal:{...f.journal()}},
  {target:{}},{draftCreationPlan:{}},{membershipAddPlan:{}},{writeOnce:async()=>({ok:true})}
 ])assert.throws(()=>createOwnerCanaryHost({...cfg,viewRenamePlan:p.viewRenamePlan,viewRenameTarget:p.viewRenameTarget,viewRenameBackend:p.viewRenameBackend,...extra}),/exclusive fixed/);
 for(const [name,arguments_] of [['gh_project_view_create',{owner:target.owner,number:target.number,views:[{name:'wrong'}]}],['gh_project_item_edit',{}],['gh_project_draft_convert',{}]])await assert.rejects(r.surface.call({name,arguments:arguments_},r.transport));
 for(const extra of [{name:'wrong'},{viewName:'wrong'},{filter:'is:issue'},{groupBy:'Status'},{layout:'board'},{visibleFieldIds:['bad']},{showHierarchy:true},{confirm:true}]){
  await assert.rejects(r.surface.call({name:operation,arguments:{...r.args,...extra}},r.transport));
  assert.equal((await r.call('connector','/proposal',{name:operation,arguments:{...r.args,...extra}})).code,409);
 }
 await assert.rejects(p.viewRenameBackend.writeWithApproval(VIEW_RENAME_MUTATION,['-f','view='+target.viewId,'-f','title='+target.newName],{}),/durable claimed/);
 assert.equal(f.calls(),0);
});
for(const expire of ['approval','audit'])test('post-claim final native read outlives '+expire+' deadline, no write and terminal uncertain',async t=>{
 const f=setup(t),r=await route(f),path=await r.submit(),review=(await r.call('operator',path)).data;
 // The 4th installation inventory occurs at the end of the second full
 // post-claim read, after the first writer pre-check and inside the
 // capability's final check. This is later than gate scope verification.
 f.expireOnClaimedInstallations(4,expire==='approval'?review.expiresAt+1:Date.parse(f.audit.expiresAt)+1);
 const result=await r.call('operator',path+'/decision',{decision:'approve',assertion:r.credentials.signed(review)});
 assert.equal(result.data.status,'uncertain');assert.equal(f.claimedInstallations>=4,true);assert.equal(f.calls(),0);assert.equal(await f.journal().state(r.prepared.viewRenamePlan.intentKey),'uncertain');
 await assert.rejects(r.submit());f.restart();assert.equal(await f.journal().state(r.prepared.viewRenamePlan.intentKey),'uncertain');
});
test('approved review with changed exact baseline refuses before claim, no retry',async t=>{
 const f=setup(t),r=await route(f),path=await r.submit(),review=(await r.call('operator',path)).data;
 f.backing.nativeViews[1].filter='is:pr';f.syncViews();
 assert.equal((await r.call('operator',path+'/decision',{decision:'approve',assertion:r.credentials.signed(review)})).code,409);
 assert.equal(f.calls(),0);assert.equal(await f.journal().state(r.prepared.viewRenamePlan.intentKey),null);
 await assert.rejects(r.submit());
});
test('incomplete nested readback after approved native invocation remains uncertain, no replay',async t=>{
 const f=setup(t),r=await route(f),path=await r.submit(),review=(await r.call('operator',path)).data;
 f.backing.incompleteAfterWrite=true;
 const result=await r.call('operator',path+'/decision',{decision:'approve',assertion:r.credentials.signed(review)});
 assert.equal(result.data.status,'uncertain');assert.equal(f.calls(),1);assert.equal(await f.journal().state(r.prepared.viewRenamePlan.intentKey),'uncertain');await assert.rejects(r.submit());f.restart();assert.equal(f.calls(),1);
});
