import{test}from'node:test';import assert from'node:assert/strict';
import{REPOSITORY_READ_QUERY,DRAFT_READ_QUERY}from'./membership-conversion-reader.mjs';
import{createFixedViewCreateReader,viewCreateMutation}from'./view-create-plan.mjs';
import{normalizeView}from'../../lib/view-api.mjs';
import{readProjectItems}from'../../lib/project-reads.mjs';
const target={owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repoOwner:'FIXTURE',githubLogin:'fixture-owner',repo:'private-canary',repositoryId:'R_PRIVATE',controlViewId:'PVTV_CONTROL',newName:'Disposable New View',visibleFieldIds:['PVTF_TEXT','PVTSSF_STATUS'],dateFieldIds:['PVTF_IMPLEMENTED','PVTF_COMPLETED'],orderedItemIds:['PVTI_DRAFT','PVTI_DRAFT2']};
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}});
const record={id:'I_SOURCE',number:1,title:'Membership canary',body:'source',url:'https://github.com/FIXTURE/private-canary/issues/1',state:'OPEN',repository:{id:'R_PRIVATE'},assignees:page([]),labels:page([]),milestone:null};
const _converted={...record,id:'I_CREATED',number:2,title:'Conversion canary',body:'draft exact',url:'https://github.com/FIXTURE/private-canary/issues/2'};
const draft={id:'DI_SOURCE',title:'Conversion canary',body:'draft exact',__typename:'DraftIssue'};
const field={id:'PVTSSF_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,type:'ProjectV2SingleSelectField',options:[{id:'todo',name:'Todo',color:'GRAY',description:''}]};
const textField={id:'PVTF_TEXT',name:'Notes',dataType:'TEXT',isIssueField:false,type:'ProjectV2Field'};
const value={__typename:'ProjectV2ItemFieldSingleSelectValue',optionId:'todo',name:'Todo',color:'GRAY',field:{id:field.id,name:'Status'}};
const _newFields={[field.id]:{type:value.__typename,optionId:'todo',name:'Todo',color:'GRAY'}};
const draftRow={id:'PVTI_DRAFT',type:'DRAFT_ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:draft,fieldValues:page([value])};
const _nativeRow=r=>({id:'PVTI_'+r.id,type:'ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:{id:r.id,number:r.number,title:r.title,body:r.body,url:r.url,state:r.state,repository:{nameWithOwner:'FIXTURE/private-canary'},__typename:'Issue'},fieldValues:page([value,{__typename:'ProjectV2ItemFieldRepositoryValue'}])});
const clone=structuredClone;
function fixture(){
 const backing={items:[clone(draftRow),{...clone(draftRow),id:'PVTI_DRAFT2',content:{...clone(draft),id:'DI_CONTROL',title:'Control draft'}}],records:[clone(record)],fields:[clone(field),clone(textField),{id:'PVTF_IMPLEMENTED',name:'Implemented',dataType:'DATE',isIssueField:false,type:'ProjectV2Field'},{id:'PVTF_COMPLETED',name:'Completed',dataType:'DATE',isIssueField:false,type:'ProjectV2Field'}],views:[],nativeViews:[],statusUpdates:[{id:'PSU_FIXTURE',body:'control status',status:'ON_TRACK'}],workflows:[],repoId:target.repositoryId,visibility:'PRIVATE',audit:true,external:true,calls:[],draftAssignees:[],changeOnRead:false};
 const raw=(id,name,number)=>({id,name,number,layout:'TABLE_LAYOUT',filter:'status:Todo',createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',configuration:{visibleFields:{nodes:[{id:field.id,name:field.name,dataType:field.dataType,__typename:field.type}],pageInfo:{hasNextPage:false,endCursor:null}}},sortByFields:page([]),groupByFields:page([]),verticalGroupByFields:page([])});
 backing.nativeViews=[raw(target.controlViewId,'Control View',1),raw('PVTV_PEER','Existing peer',2)];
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
 if(document===viewCreateMutation(target)){
   assert.deepEqual(flags,['-f','project='+target.projectId,'-f','title='+target.newName]);backing.mutations=(backing.mutations??0)+1;
   const newView=raw('PVTV_NEW',target.newName,3);newView.filter='';newView.configuration.visibleFields.nodes.unshift({id:textField.id,name:textField.name,dataType:textField.dataType,__typename:textField.type});
   if(backing.reversedFields)newView.configuration.visibleFields.nodes.reverse();
   if(backing.badSort)newView.sortByFields=page([{direction:'ASC',field:newView.configuration.visibleFields.nodes[0]}]);
   if(backing.badFields)newView.configuration.visibleFields.nodes=[];
   if(backing.badGroup)newView.groupByFields=page(newView.configuration.visibleFields.nodes);
   if(backing.badFilter)newView.filter='status:Todo';
   if(backing.badLayout)newView.layout='BOARD_LAYOUT';
   if(backing.badOrder)backing.nativeViews.unshift(newView);else backing.nativeViews.push(newView);
   if(backing.collateral)backing.nativeViews[0].filter='changed';
   if(backing.statusCollateral)backing.statusUpdates[0].body='changed';
   if(backing.dateCollateral){const a=backing.items[0].fieldValues;const date={__typename:'ProjectV2ItemFieldDateValue',date:'2026-01-01',field:{id:'PVTF_COMPLETED',name:'Completed'}};backing.items[0].fieldValues=page([...a.nodes,date]);}
   if(backing.itemOrderCollateral)backing.items.reverse();
   if(backing.incompleteAfterWrite)newView.configuration.visibleFields.pageInfo.hasNextPage=true;
   syncViews();
   if(backing.throwAck)throw Error('lost ACK');
   return {data:{createProjectV2View:{projectV2View:{id:backing.badAck?'PVTV_WRONG':'PVTV_NEW',name:target.newName,number:backing.badNumber?4:3,layout:'TABLE_LAYOUT',filter:null}}}};
 }
 assert.match(document,/^query ProjectViews/);assert.ok(!document.includes('visibleFields(first: 100) { totalCount'));
 const after=flags.find(x=>x.startsWith('after='));const idx=after?Number(after.split('=')[1]):0;
 const list=backing.nativeViews;let node=clone(list[idx]);if(idx===1&&backing.badCursor)node.id=list[0].id;
 return {data:{organization:{projectV2:{id:target.projectId,url:'https://github.com/orgs/FIXTURE/projects/22',updatedAt:'2026-01-01T00:00:00Z',views:{totalCount:list.length,nodes:[node],pageInfo:{hasNextPage:idx+1<list.length,endCursor:idx+1<list.length?String(idx+1):null}}}}}};
 }};
 const readState=createFixedViewCreateReader({target,callRead,query,verifyIsolation,backend,ownerRoot:()=> 'organization'});
 return {backing,readState,backend,syncViews,callRead,query};
}



import {prepareAuditedViewCreateHost,VIEW_CREATE_SCOPE_QUERY,isAuditedViewCreateBinding} from './audited-view-create-host.mjs';
import {createExclusiveViewCreateOwnerAction} from './view-create-owner-mode.mjs';
import {createFixedOwnerPlanRegistry} from './fixed-owner-plan-registry.mjs';
import {assertApprovalDeadline,mintApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {generateKeyPairSync,createHash,sign,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync,writeFileSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {openCanaryJournal} from './canary-journal.mjs';
const op='gh_project_view_create',origin='https://fixture.invalid',rpID='fixture.invalid',principal='fixture-owner',audience='fixture-audience',ctx={principal,audience},sha=b=>createHash('sha256').update(b).digest(),hash=b=>sha(b).toString('hex');
function auditedFixture(t){
 const f=fixture(),dir=mkdtempSync(join(tmpdir(),'audited-view-create-'));let now=Date.parse('2026-01-01T00:00:00Z');
 const journal=openCanaryJournal(dir),file=join(dir,'audit.json');t.after(()=>{journal.close();rmSync(dir,{recursive:true,force:true})});
 const date=()=>new Date(now).toISOString(),proof=url=>({sourceUrl:url,evidenceSha256:'a'.repeat(64),observedAt:date()});
 const project='https://github.com/orgs/FIXTURE/projects/22',repo='https://github.com/FIXTURE/private-canary',org='https://github.com/organizations/FIXTURE/settings';
 const audit={schema:'view-create-owner-audit-v1',qualificationOnly:true,reviewerLogin:'fixture-owner',target,auditedAt:date(),expiresAt:new Date(now+20*60000).toISOString(),
  expectedEffect:{operation:op,projectId:target.projectId,name:target.newName,layout:'TABLE_LAYOUT',visibleFieldIds:target.visibleFieldIds,filter:'',sort:[],group:[],position:'append',unchanged:['existingViewOrder','peerViews','projectItems','fieldValues','repositoryRecords','workflows','statusUpdates'],dateFieldIds:target.dateFieldIds,orderedItemIds:target.orderedItemIds,bothDateFieldsBlank:true},
  viewReview:{...proof(project),method:'independently-reviewed-ui-tab-order-and-default-view',order:['PVTV_CONTROL','PVTV_PEER'],newTitleAbsent:true},workflows:[],
  external:{repoActions:{...proof(repo+'/actions'),observed:[]},repoHooks:{...proof(repo+'/settings/hooks'),observed:[]},orgHooks:{...proof(org+'/hooks'),observed:[]},installations:{...proof(org+'/installations'),observed:[]},knownAutomations:{...proof(org+'/installations'),observed:[],method:'independently-reviewed-known-automation-registry'},eventModel:{...proof('https://docs.github.com/en/webhooks/webhook-events-and-payloads'),possibleProjectEvents:['project','project_card','project_column','projects_v2','projects_v2_item','projects_v2_status_update'],assumesNoWebhook:false}}};
 function save(){const b=JSON.stringify(audit);writeFileSync(file,b,{mode:0o600});return hash(b);}
 function scope(coords,scopeFingerprint){return{verified:!f.backing.badQualification,qualificationOnly:true,fixedScope:coords,scopeFingerprint,productionExcluded:true};}
 const native=f.backend;
 let dispatches=0;
 const backend={gql(q,...flags){
   if(q===VIEW_CREATE_SCOPE_QUERY){assert.deepEqual(flags,['-f','owner='+target.owner,'-F','number='+target.number,'-f','repo='+target.repo]);return{data:{viewer:{login:'fixture-owner'},organization:{login:target.owner,projectV2:{id:target.projectId,number:target.number,public:!!f.backing.publicProject,closed:false,url:project},repository:{id:target.repositoryId,nameWithOwner:'FIXTURE/private-canary',visibility:'PRIVATE',isArchived:false,hasIssuesEnabled:true}}}};}
   if(q===REPOSITORY_READ_QUERY||q===DRAFT_READ_QUERY)return f.query(q,Object.fromEntries(flags.filter(x=>x!=='-f').map(x=>x.split('='))));
   if(q.startsWith('query')&&q.includes('fullDatabaseId')&&q.includes('workflows'))return{data:{node:{id:target.projectId,workflows:page([])}}};
   assert.match(q,/^query /);return native.gql(q,...flags);
  },
  gh(_cmd,path){return{status:0,stdout:JSON.stringify(path.includes('/actions/')?{total_count:0,workflows:[]}:path.includes('/installations?')?{total_count:f.backing.appAdded?1:0,installations:f.backing.appAdded?[{id:1,app_id:1,app_slug:'fixture',updated_at:'2026-01-01T00:00:00Z',repository_selection:'all',suspended_at:null,permissions:{projects:'write'},events:['projects_v2']}]:[]}:[])};},
  async gqlWithApprovalDeadline(q,flags,deadline){if(f.backing.expireAtDispatch)now+=3000;assertApprovalDeadline(deadline);assert.equal(await journal.state(activePlan.intentKey),'claimed');assertApprovalDeadline(deadline);dispatches++;return native.gql(q,...flags);}
 };
 let activePlan;
 return {f,audit,file,save,journal,backend,now:()=>now,advance:ms=>{now+=ms;},get dispatches(){return dispatches;},async prepare(digest=save()){
  const x=await prepareAuditedViewCreateHost({target,backend,callRead:f.callRead,auditFile:file,auditSha256:digest,journal,verifyQualificationScope:scope,verifyViewCreateAdmission:async request=>({request,verified:!f.backing.badAdmission,productionExcluded:true,priorQuarantinePreserved:!f.backing.badQuarantine,sessionId:f.backing.swapAdmission?'session-2':'session-1',continuationReceiptSha256:'a'.repeat(64)}),verifyIndependentViewOrder:async request=>({verified:!(f.backing.badUiOrder||f.backing.badUiAfter&&f.backing.mutations),projectId:request.projectId,auditSha256:request.auditSha256,order:f.backing.badUiOrder?[...request.order].reverse():f.backing.nativeViews.map(v=>v.id),defaultViewId:'PVTV_CONTROL'}),now:()=>now,monotonicNow:()=>now,delay:async()=>{}});activePlan=x.plan;return x;
 }};
}
test('exact private owner audit, UI order and no external apps required before any write',async t=>{
 const a=auditedFixture(t),r=await a.prepare();assert.equal(isAuditedViewCreateBinding(r.plan,r.writer,a.journal),true);assert.equal(r.summary.orderedFields[0].name,'Notes');assert.equal(a.dispatches,0);
 await assert.rejects(a.prepare('0'.repeat(64)),/audit hash/);
 a.audit.viewReview.order.reverse();await assert.rejects(a.prepare(),/tab order/);a.audit.viewReview.order.reverse();
 a.f.backing.appAdded=true;await assert.rejects(a.prepare(),/app detected/);a.f.backing.appAdded=false;
 a.f.backing.publicProject=true;await assert.rejects(a.prepare(),/private scope/);a.f.backing.publicProject=false;
 a.f.backing.badQualification=true;await assert.rejects(a.prepare(),/qualification scope/);a.f.backing.badQualification=false;
 chmodSync(a.file,0o644);await assert.rejects(a.prepare(hash(JSON.stringify(a.audit))),/private pinned audit/);chmodSync(a.file,0o600);
 await assert.rejects(r.writer(op,r.plan.validate(op,{owner:target.owner,number:target.number,views:[{name:target.newName,layout:'table',visibleFieldIds:target.visibleFieldIds}]}),mintApprovalDeadline(a.now()+3000,a.now)),/durable approval/);assert.equal(a.dispatches,0);
 assert.throws(()=>createExclusiveViewCreateOwnerAction({...r,plan:{...r.plan}}),/exclusive audited/i);
 assert.throws(()=>createExclusiveViewCreateOwnerAction({...r,writer:async()=>({ok:true})}),/exclusive audited/i);
});
for(const kind of ['verified','expired-dispatch','audit-drift','admission-revoked','admission-swapped','quarantine-not-preserved','ui-after-unavailable'])test('actual signed owner-local registry and dispatch proof: '+kind,async t=>{
 const a=auditedFixture(t),r=await a.prepare();let counter=0;
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url'),publicKey=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
 function signed(v){const clientData=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:v.options.challenge,origin,crossOrigin:false}));const c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([sha(rpID),Buffer.from([5]),c]);return{id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:clientData.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,sha(clientData)]),key.privateKey).toString('base64url')}};}
 const action=createExclusiveViewCreateOwnerAction({...r,summary:{viewName:'WRONG'},origin,rpID,principal,audience,now:a.now,ttlMs:3000,
   authenticateCaller:async v=>v==='owner'?ctx:null,authenticateOperator:async v=>v==='owner'?ctx:null,getCredential:async()=>({id,publicKey,counter}),
   commitCounter:async(_ctx,k,old,next)=>{if(k!==id||old!==counter)return false;counter=next;return true;},generateAuthenticationOptions,verifyAuthenticationResponse});
 assert.equal(action.description.viewName,target.newName);assert.deepEqual(action.description.orderedFields.map(x=>x.name),['Notes','Status']);
 let quarantined=false;const registry=createFixedOwnerPlanRegistry({plans:[action],origin,now:a.now,proposalQuarantine:{state:async()=>quarantined,mark:async()=>{quarantined=true;}}});
 const args=action.expectedArguments;
 await assert.rejects(registry.request('owner',op,{...args,pruneGhostViews:true}));
 let req=await registry.request('owner',op,args);assert.equal(req.mutated,false);
 assert.equal((await registry.decide('owner',req.id,{decision:'deny'})).status,'denied');assert.equal(a.dispatches,0);
 req=await registry.request('owner',op,args);const review=await registry.review('owner',req.id);
 assert.equal(review.display.newView,target.newName);assert.deepEqual(review.display.visibleFieldIds,target.visibleFieldIds);assert.deepEqual(review.display.orderedFields.map(x=>x.name),['Notes','Status']);
 if(kind==='expired-dispatch')a.f.backing.expireAtDispatch=true;
 if(kind==='audit-drift'){a.audit.expectedEffect.name='WRONG';a.save();}
 if(kind==='admission-revoked')a.f.backing.badAdmission=true;
 if(kind==='admission-swapped')a.f.backing.swapAdmission=true;
 if(kind==='quarantine-not-preserved')a.f.backing.badQuarantine=true;
 if(kind==='ui-after-unavailable')a.f.backing.badUiAfter=true;
 let outcome;try{outcome=await registry.decide('owner',req.id,{decision:'approve',assertion:signed(review)});}catch{}
 if(kind==='verified'){assert.equal(outcome.status,'executed');assert.equal(a.dispatches,1);assert.equal(await a.journal.state(r.plan.intentKey),'verified');}
 else{assert.equal(a.dispatches,kind==='ui-after-unavailable'?1:0);assert.equal(quarantined,true);assert.ok(outcome===undefined||outcome.status==='uncertain');}
 await assert.rejects(registry.request('owner',op,args));assert.equal(a.dispatches,['verified','ui-after-unavailable'].includes(kind)?1:0);
});

import {createOwnerCanaryHost} from './owner-canary-host.mjs';
import {Readable} from 'node:stream';
for(const decision of ['deny','approve'])test('actual owner-only HTTP handler view-create exact route: '+decision,async t=>{
 const a=auditedFixture(t),r=await a.prepare();
 const origin='https://fixture.example.ts.net:8445',host='fixture.example.ts.net:8445',connectorHost='127.0.0.1:8787',ownerLogin='fixture-owner@example.invalid',connectorSecret='X'.repeat(43),grant='Y'.repeat(32);
 let counter=0;
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url'),publicKey=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
 function signed(v){const clientData=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:v.options.challenge,origin,crossOrigin:false}));const c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([sha('fixture.example.ts.net'),Buffer.from([5]),c]);return{id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:clientData.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,sha(clientData)]),key.privateKey).toString('base64url')}};}
 const config={origin,ownerLogin,principal,audience,connectorHost,connectorSecret,grant,isolatedViewCreatePlan:r.plan,writeOnce:r.writer,journal:a.journal,now:a.now,enableExactReviewProgress:true,credentialStore:{getCredential:async()=>({id,publicKey,counter}),storeCredential:async()=>false,commitCounter:async(_ctx,k,old,next)=>{if(k!==id||old!==counter)return false;counter=next;return true;}}};
 for(const extra of [{ownerLocalDatePlans:[]},{isolatedDateFieldPlan:{}},{isolatedLabelAssignmentPlan:{}},{target:{}},{isolatedConversionPlan:{}},{isolatedLabelPlan:{}},{membershipAddPlan:{}},{draftCreationPlan:{}},{viewRenamePlan:{}},{callRead:()=>null},{isolatedViewCreatePlan:{...r.plan}},{writeOnce:async()=>({ok:true})}])assert.throws(()=>createOwnerCanaryHost({...config,...extra}),/exclusive/i);
 const svc=createOwnerCanaryHost(config);
 async function call(side,url,body,headers={}){
  const req=Readable.from(body===undefined?[]:[JSON.stringify(body)]);req.url=url;req.method=body===undefined?'GET':'POST';req.socket={remoteAddress:'127.0.0.1'};req.headers={host:side==='connector'?connectorHost:host,...(side==='connector'?{authorization:'Bearer '+connectorSecret}:{'tailscale-user-login':ownerLogin,origin}),'content-type':'application/json',...headers};const res={setHeader(){},end(b){this.body=b}};await svc[side](req,res);return{code:res.statusCode,body:res.body};}
 const home=await call('operator','/');assert.equal(home.code,200);assert.match(home.body,/view-create/);
 const status=JSON.parse((await call('operator','/api/canary/status')).body);assert.equal(status.configuredActions.length,1);assert.equal(status.configuredActions[0].viewName,target.newName);assert.deepEqual(status.configuredActions[0].orderedFields.map(x=>x.name),['Notes','Status']);
 for(const operation of ['gh_project_view_create','gh_subissue_link','gh_project_item_edit','gh_project_field_create','gh_issue_edit'])assert.equal((await call('connector','/proposal',{name:operation,arguments:{}})).code,404);
 assert.equal((await call('operator','/api/canary/prepare',{action:'view-create'},{'tailscale-user-login':'other'})).code,403);
 assert.equal((await call('operator','/api/canary/prepare',{action:'date-1'})).code,409);
 assert.equal((await call('operator','/api/canary/prepare',{action:'subissue-link'})).code,409);
 assert.equal((await call('operator','/api/canary/prepare',{action:'view-create',arguments:{}})).code,409);assert.equal(a.dispatches,0);
 const prep=await call('operator','/api/canary/prepare',{action:'view-create'});assert.equal(prep.code,200);const req=JSON.parse(prep.body);assert.equal(req.mutated,false);assert.equal(a.dispatches,0);
 const pending=JSON.parse((await call('operator','/api/canary/status')).body);assert.equal(pending.pending,req.approvalUrl);assert.equal(req.approvalUrl,origin+'/approval/'+req.id);
 assert.equal((await call('operator','/api/canary/prepare',{action:'view-create'})).code,409);
 const path='/api/operator/review/'+req.id,review=JSON.parse((await call('operator',path)).body);
 assert.equal(review.display.newView,target.newName);assert.deepEqual(review.display.orderedFields.map(x=>x.name),['Notes','Status']);assert.equal(review.progressAvailable,true);
 const response=await call('operator',path+'/decision',decision==='approve'?{decision,assertion:signed(review)}:{decision});
 assert.equal(response.code,200);assert.equal(JSON.parse(response.body).status,decision==='approve'?'executed':'denied');assert.equal(a.dispatches,decision==='approve'?1:0);
 const final=JSON.parse((await call('operator','/api/canary/status')).body);
 assert.equal(final.pending,null);assert.equal(final.configuredActions[0].intentState,decision==='approve'?'verified':'unavailable');
 assert.equal((await call('operator','/api/canary/prepare',{action:'view-create'})).code,409);
 assert.equal((await call('operator',path+'/decision',{decision:'deny'})).code,409);
});

test('review preparation refuses absent independent admission/order and mismatched DATE audit',async t=>{
 const a=auditedFixture(t);
 for(const [key,pattern] of [['badAdmission',/session admission/],['badQuarantine',/session admission/],['badUiOrder',/independent UI order/]]){
  a.f.backing[key]=true;await assert.rejects(a.prepare(),pattern);a.f.backing[key]=false;
 }
 a.audit.expectedEffect.dateFieldIds=[...a.audit.expectedEffect.dateFieldIds].reverse();await assert.rejects(a.prepare(),/exact view creation effect/);
 assert.equal(a.dispatches,0);
});

test('branded view clock permanently rejects rollback and caught-up wall time',async t=>{
 const a=auditedFixture(t),r=await a.prepare();
 a.advance(10);await r.plan.read();
 a.advance(-1);await assert.rejects(r.plan.read(),/clock rollback/);
 a.advance(20);await assert.rejects(r.plan.read(),/clock invalidated/);
 assert.equal(a.dispatches,0);
});
