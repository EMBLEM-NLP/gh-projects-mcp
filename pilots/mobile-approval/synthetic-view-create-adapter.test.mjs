import{test}from'node:test';import{DatabaseSync}from'node:sqlite';import assert from'node:assert/strict';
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
 const backing={items:[clone(draftRow),{...clone(draftRow),id:'PVTI_DRAFT2',content:{...clone(draft),id:'DI_CONTROL',title:'Control draft'}}],records:[clone(record)],fields:[clone(field),clone(textField),{id:'PVTF_IMPLEMENTED',name:'Implemented',dataType:'DATE',isIssueField:false,type:'ProjectV2Field'},{id:'PVTF_COMPLETED',name:'Completed',dataType:'DATE',isIssueField:false,type:'ProjectV2Field'}],views:[],nativeViews:[],statusUpdates:[{id:'PSU_FIXTURE',body:'control status',status:'ON_TRACK'}],workflows:[{id:'PVW_CONTROL',number:1,name:'Control workflow',enabled:false,updatedAt:'2026-01-01T00:00:00Z',project:{id:target.projectId}}],repoId:target.repositoryId,visibility:'PRIVATE',audit:true,external:true,calls:[],draftAssignees:[],changeOnRead:false};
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



import {VIEW_CREATE_SCOPE_QUERY} from './audited-view-create-host.mjs';
import {fixtureViewDocuments,prepareSyntheticViewCreateAdapter,liveViewCreateAdapter,validateSyntheticViewReadRequest,validateSyntheticViewRest,createSyntheticViewJournal} from './swarm-fixtures/synthetic-view-create-adapter.mjs';
import {createFixedOwnerPlanRegistry} from './fixed-owner-plan-registry.mjs';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {generateKeyPairSync,createHash,sign,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
const op='gh_project_view_create',origin='https://fixture.invalid',rpID='fixture.invalid',principal='fixture-owner',audience='fixture-audience',ctx={principal,audience},sha=b=>createHash('sha256').update(b).digest(),hash=b=>sha(b).toString('hex');
function auditedFixture(t){
 const f=fixture(),dir=mkdtempSync(join(tmpdir(),'synthetic-view-adapter-'));let now=Date.parse('2026-01-01T00:00:00Z');
 const journal=createSyntheticViewJournal(dir,{afterAsyncState(_key,state){if(state==='claimed'&&f.backing.delayAfterFinalClaim){f.backing.delayAfterFinalClaim=false;now+=180000;}if(state==='claimed'&&f.backing.revokeAfterFinalState){f.backing.revokeAfterFinalState=false;f.backing.revokeAtNextClock=true;}}}),file=join(dir,'audit.json');t.after(()=>{journal.close();rmSync(dir,{recursive:true,force:true})});
 const date=()=>new Date(now).toISOString(),proof=url=>({sourceUrl:url,evidenceSha256:'a'.repeat(64),observedAt:date()});
 const project='https://github.com/orgs/FIXTURE/projects/22',repo='https://github.com/FIXTURE/private-canary',org='https://github.com/organizations/FIXTURE/settings';
 const audit={schema:'view-create-owner-audit-v1',qualificationOnly:true,reviewerLogin:'fixture-owner',target,auditedAt:date(),expiresAt:new Date(now+20*60000).toISOString(),
  expectedEffect:{operation:op,projectId:target.projectId,name:target.newName,layout:'TABLE_LAYOUT',visibleFieldIds:target.visibleFieldIds,filter:'',sort:[],group:[],position:'append',unchanged:['existingViewOrder','peerViews','projectItems','fieldValues','repositoryRecords','workflows','statusUpdates'],dateFieldIds:target.dateFieldIds,orderedItemIds:target.orderedItemIds,bothDateFieldsBlank:true},
  viewReview:{...proof(project),method:'independently-reviewed-ui-tab-order-and-default-view',order:['PVTV_CONTROL','PVTV_PEER'],newTitleAbsent:true},workflows:f.backing.workflows.map(w=>({...w,fullDatabaseId:'1234',triggeredByViewCreation:false,dependsOnViewNameOrOrder:false,ruleReviewed:true,...proof(project+'/workflows/1234')})),
  external:{repoActions:{...proof(repo+'/actions'),observed:[]},repoHooks:{...proof(repo+'/settings/hooks'),observed:[]},orgHooks:{...proof(org+'/hooks'),observed:[]},installations:{...proof(org+'/installations'),observed:[]},knownAutomations:{...proof(org+'/installations'),observed:[],method:'independently-reviewed-known-automation-registry'},eventModel:{...proof('https://docs.github.com/en/webhooks/webhook-events-and-payloads'),possibleProjectEvents:['project','project_card','project_column','projects_v2','projects_v2_item','projects_v2_status_update'],assumesNoWebhook:false}}};
 function save(){const b=JSON.stringify(audit);writeFileSync(file,b,{mode:0o600});return hash(b);}
 const native=f.backend;
 let dispatches=0;
 const backend={gql(q,...flags){
   if(q===VIEW_CREATE_SCOPE_QUERY){assert.deepEqual(flags,['-f','owner='+target.owner,'-F','number='+target.number,'-f','repo='+target.repo]);return{data:{viewer:{login:'fixture-owner'},organization:{login:target.owner,projectV2:{id:target.projectId,number:target.number,public:!!f.backing.publicProject,closed:false,url:project},repository:{id:target.repositoryId,nameWithOwner:'FIXTURE/private-canary',visibility:'PRIVATE',isArchived:false,hasIssuesEnabled:true}}}};}
   if(q===REPOSITORY_READ_QUERY||q===DRAFT_READ_QUERY)return f.query(q,Object.fromEntries(flags.filter(x=>x!=='-f').map(x=>x.split('='))));
   if(q.startsWith('query')&&q.includes('fullDatabaseId')&&q.includes('workflows'))return{data:{node:{id:target.projectId,workflows:page(f.backing.workflows.map(w=>({...w,fullDatabaseId:'1234'})))}}};
   assert.match(q,/^query /);return native.gql(q,...flags);
  },
  gh(_cmd,path){return{status:0,stdout:JSON.stringify(path.includes('/actions/')?{total_count:0,workflows:[]}:path.includes('/installations?')?{total_count:f.backing.appAdded?1:0,installations:f.backing.appAdded?[{id:1,app_id:1,app_slug:'fixture',updated_at:'2026-01-01T00:00:00Z',repository_selection:'all',suspended_at:null,permissions:{projects:'write'},events:['projects_v2']}]:[]}:[])};},
  prepareDispatch(q,flags,deadline){if(f.backing.expireAtDispatch)now+=180000;if(f.backing.revokeAtDispatch)f.backing.revokeDuringReceipt=true;if(f.backing.expireAfterFinalClaim)f.backing.delayAfterFinalClaim=true;if(f.backing.revokeAfterAsyncClaim)f.backing.revokeAfterFinalState=true;assertApprovalDeadline(deadline);},
  simulateDispatch(q,flags){dispatches++;return native.gql(q,...flags);}
 };
 const keys=Object.fromEntries(['admission','ui','date'].map(k=>[k,generateKeyPairSync('ed25519')]));
 const bytes=x=>Buffer.from(JSON.stringify(x)),signed=(value,key)=>sign(null,bytes(value),keys[key].privateKey).toString('base64url');
 const dateReceipts=target.dateFieldIds.map((id,i)=>{const facts={schema:'synthetic-date-receipt-v1',operation:'gh_project_field_create',projectId:target.projectId,fieldId:id,name:['Implemented','Completed'][i],dataType:'DATE',blankValues:true,verified:true};return bytes({facts,signature:signed(facts,'date')});});
 const receiptDigests=dateReceipts.map(hash);
 function getReceipt(id){if(f.backing.revokeDuringReceipt){f.backing.revokeDuringReceipt=false;void journal.finish(hash(JSON.stringify([op,target.projectId,target.newName.toLowerCase()])),'uncertain');}const r=dateReceipts[target.dateFieldIds.indexOf(id)];return f.backing.badDateReceipt?Buffer.concat([r,Buffer.from(' ')]):Buffer.from(r);}
 const nativeKey=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=nativeKey.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url'),publicKey=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
 let counter=0;
 function assertion(v){const clientData=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:v.options.challenge,origin,crossOrigin:false}));const c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([sha(rpID),Buffer.from([5]),c]);return{id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:clientData.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,sha(clientData)]),nativeKey.privateKey).toString('base64url')}};}
 const approvalConfig={origin,rpID,principal,audience,now:()=>now,ttlMs:180000,authenticateCaller:async v=>v==='owner'?ctx:null,authenticateOperator:async v=>v==='owner'?ctx:null,getCredential:async()=>({id,publicKey,counter}),commitCounter:async(_ctx,k,old,next)=>{if(k!==id||old!==counter)return false;counter=next;return true;},generateAuthenticationOptions,verifyAuthenticationResponse};
 const observe=async challenge=>{
  const r=challenge.request;let value,key='admission';
  if(challenge.kind==='qualification-scope')value={fixedScope:{owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repositoryId:'R_PRIVATE',repo:'private-canary'},scopeFingerprint:r.scopeFingerprint,verified:!f.backing.badQualification,qualificationOnly:true,productionExcluded:true};
  else if(challenge.kind==='view-admission'){
   value={operation:op,projectId:target.projectId,repositoryId:target.repositoryId,auditSha256:challenge.auditSha256,intentKey:r.intentKey,sessionId:challenge.session,dateReceiptDigests:receiptDigests,productionExcluded:true,priorQuarantinePreserved:!f.backing.badAdmission,approvedScope:true};
  }else{
   key='ui';value={verified:!f.backing.badUiAfter||!f.backing.mutations,projectId:target.projectId,auditSha256:challenge.auditSha256,order:f.backing.nativeViews.map(v=>v.id),defaultViewId:target.controlViewId};
   if(f.backing.badUiOrder)value.order.reverse();
  }
  const sig=signed({challenge,value},f.backing.forgedObservation?'date':key);
  return {challenge,value,signature:sig};
 };
 let adapter;
 return {f,audit,file,save,journal,assertion,backend,keys,dateReceipts,receiptDigests,now:()=>now,advance:ms=>{now+=ms;},get dispatches(){return dispatches;},async prepare(overrides={}){
  adapter=await prepareSyntheticViewCreateAdapter({target,auditFile:file,auditSha256:save(),journal,approvalConfig,wallNow:()=>{if(f.backing.revokeAtNextClock){f.backing.revokeAtNextClock=false;void journal.finish(hash(JSON.stringify([op,target.projectId,target.newName.toLowerCase()])),'uncertain');}return now;},monotonicNow:()=>now,readGql:backend.gql,readRest:backend.gh,readTool:f.callRead,prepareDispatch:backend.prepareDispatch,simulateDispatch:backend.simulateDispatch,getReceipt,receiptDigests,observe,admissionKey:keys.admission.publicKey,uiKey:keys.ui.publicKey,dateKey:keys.date.publicKey,...overrides});return adapter;
 }};
}

test('synthetic-only owner adapter: genuine signed denial then exact one approval and preserved controls',async t=>{
 const a=auditedFixture(t),prepared=await a.prepare(),action=prepared.action;
 assert.equal(action.description.viewName,target.newName);assert.equal(action.description.bothDateFieldsBlank,true);
 assert.equal(prepared.writer,undefined);assert.equal(prepared.plan,undefined);assert.throws(liveViewCreateAdapter,/locked/);
 const registry=createFixedOwnerPlanRegistry({plans:[action],origin,now:a.now,proposalQuarantine:{state:async()=>false,mark:async()=>{}}});
 await assert.rejects(registry.request('owner',op,{...action.expectedArguments,pruneGhostViews:true}));
 const denied=await registry.request('owner',op,action.expectedArguments);
 assert.equal((await registry.decide('owner',denied.id,{decision:'deny'})).status,'denied');assert.equal(a.dispatches,0);
 const req=await registry.request('owner',op,action.expectedArguments),review=await registry.review('owner',req.id);
 assert.equal((await registry.decide('owner',req.id,{decision:'approve',assertion:a.assertion(review)})).status,'executed');
 assert.equal(a.dispatches,1);assert.equal(await a.journal.state(action.intentKey),'verified');
 assert.deepEqual(a.f.backing.nativeViews.map(v=>v.id),['PVTV_CONTROL','PVTV_PEER','PVTV_NEW']);
 assert.equal(a.f.backing.nativeViews[2].filter,'');
 assert.deepEqual(a.f.backing.nativeViews[2].configuration.visibleFields.nodes.map(v=>v.id),target.visibleFieldIds);
 assert.equal(a.f.backing.workflows[0].enabled,false);assert.equal(a.f.backing.items[0].fieldValues.nodes.length,1);
 await assert.rejects(registry.request('owner',op,action.expectedArguments));assert.equal(a.dispatches,1);
});
for(const kind of ['badDateReceipt','badQualification','badAdmission','badUiOrder','forgedObservation'])test('refuse initial evidence '+kind,async t=>{
 const a=auditedFixture(t);a.f.backing[kind]=true;await assert.rejects(a.prepare());assert.equal(a.dispatches,0);
});
for(const kind of ['badDateReceipt','badAdmission','badUiAfter','dateCollateral','itemOrderCollateral','incompleteAfterWrite','throwAck','expireAtDispatch','revokeAtDispatch','expireAfterFinalClaim','revokeAfterAsyncClaim'])test('refuse approval or quarantine after uncertain '+kind,async t=>{
 const a=auditedFixture(t),prepared=await a.prepare(),action=prepared.action;
 let quarantine=false;const registry=createFixedOwnerPlanRegistry({plans:[action],origin,now:a.now,proposalQuarantine:{state:async()=>quarantine,mark:async()=>{quarantine=true;}}});
 const req=await registry.request('owner',op,action.expectedArguments),review=await registry.review('owner',req.id);
 a.f.backing[kind]=true;let result;try{result=await registry.decide('owner',req.id,{decision:'approve',assertion:a.assertion(review)});}catch{}
 const expected=['badUiAfter','dateCollateral','itemOrderCollateral','incompleteAfterWrite','throwAck'].includes(kind)?1:0;
 assert.equal(a.dispatches,expected);assert.ok(!result||result.status==='uncertain');assert.equal(quarantine,true);
 await assert.rejects(registry.request('owner',op,action.expectedArguments));assert.equal(a.dispatches,expected);
});
test('adapter scope and distinct receipt authorities locked; native document strings and cursors remain exact',async t=>{
 const a=auditedFixture(t);await assert.rejects(a.prepare({target:{...target,owner:'OTHER'}}),/fixture adapter input/);
 await assert.rejects(a.prepare({uiKey:a.keys.admission.publicKey}),/independent fixture signing/);
 await assert.rejects(a.prepare({receiptDigests:[a.receiptDigests[0],a.receiptDigests[0]]}),/pinned fixture DATE/);
 // View query must match exact actual reader template, not just a query name.
 assert.match(fixtureViewDocuments.views,/query ProjectViews/);
 assert.doesNotMatch(fixtureViewDocuments.views,/visibleFields\(first: 100\) \{ totalCount/);
 assert.equal(a.dispatches,0);
});

test('read allowlist refuses foreign selectors, mutation documents, caller-crafted cursors and extra REST flags',()=>{
 const d=fixtureViewDocuments,base=['-f','login=FIXTURE','-F','number=22','-F','first=100'];
 assert(validateSyntheticViewReadRequest(d.views,base));
 assert(validateSyntheticViewReadRequest(d.views,[...base,'-f','after=cursor_1'],'cursor_1'));
 for(const [doc,flags,cursor] of [
  [d.views,[...base,'-f','after=unseen'],null],
  [d.views,[...base,'-f','after=other'],'cursor_1'],
  [d.views,[...base,'-f','filter=status'],null],
  [d.views.replace('organization','user'),base,null],
  [d.views.replace('views(first:', 'views(first: 100,'),base,null],
  [viewCreateMutation(target),base,null],
  [d.draft,['-f','itemId=PVTI_FOREIGN'],null],
  [d.repository,['-f','owner=OTHER','-f','repo=private-canary'],null],
  [d.workflow,['-f','id=PVT_OTHER'],null]
 ])assert.throws(()=>validateSyntheticViewReadRequest(doc,flags,cursor));
 assert(validateSyntheticViewRest('api','orgs/FIXTURE/hooks?per_page=100&page=1'));
 for(const [cmd,path,extra] of [['api','orgs/OTHER/hooks?per_page=100&page=1',[]],['api','orgs/FIXTURE/hooks?per_page=100&page=1',['-X','POST']],['api','orgs/FIXTURE/hooks?per_page=100&page=2',[]],['delete','orgs/FIXTURE/hooks?per_page=100&page=1',[]]])assert.throws(()=>validateSyntheticViewRest(cmd,path,extra));
});

test('generic journal object cannot replace branded synchronous fixture claim authority',async t=>{
 const a=auditedFixture(t);
 await assert.rejects(a.prepare({journal:{state:a.journal.state,claim:a.journal.claim,finish:a.journal.finish}}),/fixture adapter input/);
 assert.equal(a.dispatches,0);
});

test('preexisting weak journal schema cannot be enrolled as a new synthetic authority',t=>{
 const dir=mkdtempSync(join(tmpdir(),'synthetic-view-adapter-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const db=new DatabaseSync(join(dir,'canary-intents.sqlite'));db.exec('CREATE TABLE intents (key TEXT, state TEXT)');db.close();
 assert.throws(()=>createSyntheticViewJournal(dir),/new empty synthetic journal/);
});
