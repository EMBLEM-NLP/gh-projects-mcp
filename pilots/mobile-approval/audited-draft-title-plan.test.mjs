import test from 'node:test';import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign,randomBytes} from 'node:crypto';
import {Readable} from 'node:stream';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
import {GhCliBackend,GitHubApiBackend} from '../../lib/github-backend.mjs';
import {assertApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {openCanaryJournal} from './canary-journal.mjs';import {openCredentialStore} from './credential-store.mjs';
import {createFixedOwnerPlanRegistry} from './fixed-owner-plan-registry.mjs';import {createOperatorReviewHandler} from './operator-routes.mjs';
import {prepareAuditedDraftTitle,createExclusiveDraftTitleOwnerEntry,draftBodySha256,DRAFT_TITLE_MUTATION} from './audited-draft-title-plan.mjs';
const target={owner:'SYNTHETIC',number:22,projectId:'PVT_DRAFT',itemId:'PVTI_TARGET',draftId:'DI_FIXTURE',fromTitle:'Old draft title',toTitle:'New draft title',bodySha256:draftBodySha256('Exact draft body'),statusFieldId:'STATUS',statusName:'Todo',statusOptionId:'TODO',titleFieldId:'TITLE',controlItemId:'PVTI_CONTROL',controlContentId:'I_CONTROL',controlTitle:'Control issue',controlBodySha256:draftBodySha256('Exact control body'),controlStatusName:'Done',controlStatusOptionId:'DONE',controlRepo:'SYNTHETIC/private-fixture',controlNumber:3};
const op='gh_project_draft_edit',args={itemId:target.itemId,title:target.toTitle},origin='https://fixture.invalid.ts.net:8445',rpID='fixture.invalid.ts.net',host=rpID+':8445',ownerControl={},ctx={principal:'owner-fixture',audience:'draft-title-fixture'};
const timestamp='2026-12-25T00:00:00Z',finalStamp='2026-12-25T00:00:01Z';
const catalog=[{id:'TITLE',name:'Title',dataType:'TITLE',isIssueField:false},{id:'STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,options:[{id:'TODO',name:'Todo'},{id:'DONE',name:'Done'}]},{id:'OTHER',name:'Other',dataType:'TEXT',isIssueField:false}];
const views=[{id:'VIEW',number:1,name:'Fixture view',layout:'TABLE_LAYOUT'}];
const page=nodes=>({nodes,totalCount:nodes.length,pageInfo:{hasNextPage:false,endCursor:null}});
const rows=()=>[{id:target.itemId,type:'DRAFT_ISSUE',isArchived:false,createdAt:timestamp,updatedAt:timestamp,content:{__typename:'DraftIssue',id:target.draftId,title:target.fromTitle,body:'Exact draft body'}},{id:target.controlItemId,type:'ISSUE',isArchived:false,createdAt:timestamp,updatedAt:timestamp,content:{__typename:'Issue',id:target.controlContentId,title:target.controlTitle,body:'Exact control body',number:3,url:'https://github.com/SYNTHETIC/private-fixture/issues/3',state:'CLOSED',repository:{nameWithOwner:target.controlRepo}}}];
const value=(id,name,type,v)=>({__typename:type,field:{id,name},...v});
async function setup(tt,{kind='api',mode='none'}={}){
 const dir=mkdtempSync(join(tmpdir(),'draft-title-owner-fixture-')),durable=openCanaryJournal(dir),credentials=openCredentialStore(dir);tt.after(()=>{durable.close();credentials.close();rmSync(dir,{recursive:true,force:true})});
 const data=rows();let projectTime=timestamp,clock=1000,writes=0,claimed=false,claimReadStarted=false,other='unchanged',isolation=true,bodyCorrupt=false;
 const journal={state:k=>mode==='claimDriftAfterRead'&&claimReadStarted?Promise.resolve(null):durable.state(k),claim:async k=>{const ok=await durable.claim(k);if(ok){claimed=true;if(mode==='expireAtClaim')clock+=180001;}return ok},finish:(k,v)=>durable.finish(k,v)};
 const fakeRead=async(n,a)=>{
  assert.equal(a.owner,n==='gh_issue_inspect'?'SYNTHETIC':target.owner);
  if(claimed&&mode==='claimDriftAfterRead'&&n==='gh_project_snapshot')claimReadStarted=true;
  if(claimed&&mode==='expireDuringRead'&&n==='gh_project_snapshot')clock=181001;
  if(claimed&&mode==='driftAfterClaim'&&n==='gh_project_snapshot')data[0].content.body='unexpected body';
  let r;
  if(n==='gh_project_snapshot')r={project:{id:target.projectId,owner:target.owner,number:target.number,visibility:'PRIVATE',closed:false,updatedAt:projectTime},items:{nodes:data.map((x,i)=>({id:x.id,type:x.type,archived:false,content:{id:x.content.id,title:x.content.title},status:{optionId:i?'DONE':'TODO',name:i?'Done':'Todo'}})),returnedCount:2,githubConnectionTotalCount:2,hasNextPage:false,nextCursor:null,query:null},fields:{nodes:catalog,totalCount:catalog.length,truncated:false},views:{nodes:views,totalCount:views.length,truncated:false}};
  else if(n==='gh_project_field_list')r=catalog;
  else if(n==='gh_project_views_list')r=views;
  else if(n==='gh_project_item_scope')r={...a,isIssueField:false};
  else if(n==='gh_issue_inspect')r={id:target.controlContentId,number:3,title:target.controlTitle,url:data[1].content.url,state:'closed',stateReason:'completed',labels:[],assignees:[],type:null,milestone:null,parent:null,subIssues:page([]),blockedBy:page([]),blocking:page([]),dependencyStatus:{blockedBy:{availability:'complete'},blocking:{availability:'complete'}},unavailable:[]};
  else if(n==='gh_project_item_list'&&a.itemId){
   const row=data.find(x=>x.id===a.itemId),control=row===data[1],fields=[value('TITLE','Title','ProjectV2ItemFieldTextValue',{text:row.content.title}),value('STATUS','Status','ProjectV2ItemFieldSingleSelectValue',{optionId:control?'DONE':'TODO',name:control?'Done':'Todo'}),value('OTHER','Other','ProjectV2ItemFieldTextValue',{text:control?other:'fixed'})];
   r={projectId:target.projectId,projectUpdatedAt:projectTime,itemId:row.id,itemUpdatedAt:row.updatedAt,isArchived:false,fieldValues:fields,fieldValuesPage:{totalCount:fields.length,returnedCount:fields.length,seenCount:fields.length,hasNextPage:false,nextCursor:null,continuation:null,complete:true}};
  }else if(n==='gh_project_item_list')r={projectId:target.projectId,projectUpdatedAt:projectTime,archive:'all',complete:true,totalCount:2,returnedCount:2,hasNextPage:false,nextCursor:null,items:data};
  else throw Error('unexpected fixture read');
  return{content:[{type:'text',text:JSON.stringify(r)}]};
 };
 const verify=(doc,vars)=>{assert.equal(doc,DRAFT_TITLE_MUTATION);assert.deepEqual(vars,{draft:target.draftId,title:target.toTitle});writes++;data[0].content.title=target.toTitle;data[0].updatedAt=projectTime=finalStamp;if(mode==='lost')throw Error('fixture lost acknowledgement');if(mode==='controlDrift')other='changed';if(mode==='bodyDrift')data[0].content.body='changed';return{data:{updateProjectV2DraftIssue:{draftIssue:{id:mode==='wrongAck'?'wrong':target.draftId,title:data[0].content.title,body:data[0].content.body}}},...(mode==='malformedErrors'?{errors:{}}:{})}};
 let dispatchDeadline;const assertDispatch=()=>{if(mode==='expireAtDispatch')clock+=180001;assertApprovalDeadline(dispatchDeadline);};
 const rawBackend=kind==='api'?new GitHubApiBackend({token:'SYNTHETIC_FIXTURE',request({body}){assertDispatch();return verify(body.query,body.variables)}}):new GhCliBackend({spawn(cmd,argv){assertDispatch();assert.equal(cmd,'gh');const vars={};for(let i=4;i<argv.length;i+=2){assert.equal(argv[i],'-f');const eq=argv[i+1].indexOf('=');vars[argv[i+1].slice(0,eq)]=argv[i+1].slice(eq+1);}return{status:0,stdout:JSON.stringify(verify(argv[3].slice(6),vars)),stderr:''}}});
 const backend=Object.freeze({gql:()=>{throw Error('generic dispatch prohibited');},gqlWithApprovalDeadline(document,flags,deadline){assertApprovalDeadline(deadline);dispatchDeadline=deadline;try{return rawBackend.gql(document,...flags)}finally{dispatchDeadline=undefined}}});
 const audit=async({scopeFingerprint})=>({verified:isolation,scopeFingerprint,operation:op,projectId:target.projectId,itemId:target.itemId,draftId:target.draftId,fromTitle:target.fromTitle,toTitle:target.toTitle,bodySha256:target.bodySha256,workflowTriggersVerified:isolation,externalSideEffectsExcluded:isolation,privateRepositoryVerified:isolation,auditId:'a'.repeat(64),expiresAt:601000});
 const prepared=await prepareAuditedDraftTitle({target,callRead:fakeRead,verifyIsolation:audit,backend:mode==='generic'?rawBackend:backend,journal,now:()=>clock});
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url'),publicKey=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
 await credentials.storeCredential(ctx,{id,publicKey,counter:0,transports:[]});
 const config={...prepared,journal,origin,rpID,...ctx,authenticateCaller:async s=>s===ownerControl?ctx:null,authenticateOperator:async s=>s===ctx?ctx:null,getCredential:credentials.getCredential,commitCounter:credentials.commitCounter,generateAuthenticationOptions,verifyAuthenticationResponse,now:()=>clock,ttlMs:180000};
 const entry=createExclusiveDraftTitleOwnerEntry(config),qkey='f'.repeat(64),proposalQuarantine={state:async()=>await durable.state(qkey)!==null,mark:async()=>{if(await durable.state(qkey)===null)await durable.claim(qkey)}};
 const registry=createFixedOwnerPlanRegistry({plans:[{entry,expectedArguments:args}],origin,now:()=>clock,proposalQuarantine});
 const handler=createOperatorReviewHandler({origin,workflow:registry,authenticateOperator:async req=>req.headers.cookie==='owner=fixture'?ctx:null});
 const call=async(path,payload,cookie='owner=fixture')=>{const req=Readable.from(payload===undefined?[]:[JSON.stringify(payload)]);Object.assign(req,{url:path,method:payload===undefined?'GET':'POST',headers:{host,origin,cookie,'content-type':'application/json'}});const res={setHeader(){},end(v){this.body=v}};await handler(req,res);return{code:res.statusCode,data:JSON.parse(res.body)}};
 async function signed(v){const data=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:v.options.challenge,origin,crossOrigin:false})),counter=(await credentials.getCredential(ctx)).counter,c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const sha=b=>createHash('sha256').update(b).digest(),auth=Buffer.concat([sha(rpID),Buffer.from([5]),c]);return{id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:data.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,sha(data)]),key.privateKey).toString('base64url')}};}
 return{prepared,registry,entry,config,call,signed,durable,writes:()=>writes,data,advance(ms){clock+=ms},disableAudit(){isolation=false},changeBody(){bodyCorrupt=true;data[0].content.body=bodyCorrupt?'changed':'Exact draft body'},request:()=>registry.request(ownerControl,op,args)};
}
for(const kind of ['api','cli'])test('exact title-only native '+kind+' fixture through signed owner-only review; deny/readback/replay controls',async tt=>{
 const f=await setup(tt,{kind}),p=f.prepared.draftTitlePlan;
 assert.throws(()=>createExclusiveDraftTitleOwnerEntry({...f.config,draftTitlePlan:{...p}}),/branded/);
 await assert.rejects(f.registry.request({},op,args)); // underlying failed proposal quarantines this registry; test separate below
 assert.equal(f.writes(),0);
 // Use separate trusted session fixture for the actual approved path.
 const g=await setup(tt,{kind});const first=await g.request(),path='/api/operator/review/';
 assert.equal((await g.call(path+first.id,{decision:'deny'},'')).code,401);
 assert.equal((await g.call(path+first.id+'/decision',{decision:'deny'})).data.status,'denied');assert.equal(g.writes(),0);assert.equal(await g.durable.state(g.prepared.draftTitlePlan.intentKey),null);
 await assert.rejects(g.registry.request(ownerControl,op,{...args,body:'changed'}));await assert.rejects(g.registry.request(ownerControl,op,{...args,itemId:target.controlItemId}));
 const r=await g.request(),v=(await g.call(path+r.id)).data;assert.deepEqual(v.arguments,args);assert.equal(v.display.draftId,target.draftId);assert.equal(v.display.body,'unchanged');
 const sig=await g.signed(v),result=await g.call(path+r.id+'/decision',{decision:'approve',assertion:sig});assert.equal(result.data.status,'executed');
 assert.equal(g.writes(),1);assert.equal(g.data[0].content.title,target.toTitle);assert.equal(g.data[0].content.body,'Exact draft body');
 assert.equal(await g.durable.state(g.prepared.draftTitlePlan.intentKey),'verified');assert.equal((await g.call(path+r.id+'/decision',{decision:'approve',assertion:sig})).code,409);assert.equal(g.writes(),1);
});
for(const mode of ['expireAtClaim','expireDuringRead','expireAtDispatch','claimDriftAfterRead','driftAfterClaim','lost','wrongAck','malformedErrors','controlDrift','bodyDrift'])test(mode+' refuses or returns terminal uncertainty; never retries',async tt=>{
 const f=await setup(tt,{mode}),r=await f.request(),path='/api/operator/review/'+r.id,v=(await f.call(path)).data,result=await f.call(path+'/decision',{decision:'approve',assertion:await f.signed(v)});
 assert.equal(result.data.status,'uncertain');assert.equal(f.writes(),['expireAtClaim','expireDuringRead','expireAtDispatch','claimDriftAfterRead','driftAfterClaim'].includes(mode)?0:1);
 assert.equal(await f.durable.state(f.prepared.draftTitlePlan.intentKey),'uncertain');assert.equal(await f.registry.isQuarantined(),true);await assert.rejects(f.request());
});
test('insufficient audit freshness, changed body, or stale isolation refuse proposal',async tt=>{
 for(const mode of ['time','body','audit']){const f=await setup(tt);if(mode==='time')f.advance(300001);if(mode==='body')f.changeBody();if(mode==='audit')f.disableAudit();await assert.rejects(f.request());assert.equal(f.writes(),0);}
});

test('generic draft-title native backend does not provide a qualifying deadline adapter',async tt=>{await assert.rejects(setup(tt,{mode:'generic'}),/trusted scoped read/);});
