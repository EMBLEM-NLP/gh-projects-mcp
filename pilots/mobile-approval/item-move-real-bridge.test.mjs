import {test} from 'node:test';import assert from 'node:assert/strict';
import {createMembershipConversionReader,REPOSITORY_READ_QUERY,DRAFT_READ_QUERY} from './membership-conversion-reader.mjs';
import {readProjectItems} from '../../lib/project-reads.mjs';
import {createItemMovePlan,decodeItemMoveAcknowledgement} from './item-move-plan.mjs';
import {createFixedItemMoveWriter,MOVE_MUTATION} from './item-move-writer.mjs';
import {assertApprovalDeadline,mintApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
import {createApprovalDispatcher} from './approval-dispatcher.mjs';
import {openCanaryJournal} from './canary-journal.mjs';
import {generateKeyPairSync,createHash,sign,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
const target={owner:'FIXTURE',number:22,projectId:'PVT_DISPOSABLE',repoOwner:'FIXTURE',repo:'private-canary',repositoryId:'R_PRIVATE'};
const page=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}});
const record={id:'I_SOURCE',number:1,title:'Membership canary',body:'source',url:'https://github.com/FIXTURE/private-canary/issues/1',state:'OPEN',repository:{id:'R_PRIVATE'},assignees:page([]),labels:page([]),milestone:null};
const second={...record,id:'I_SECOND',number:2,title:'Anchor second issue',body:'anchor exact',url:'https://github.com/FIXTURE/private-canary/issues/2'};
const draft={id:'DI_SOURCE',title:'Conversion canary',body:'draft exact',__typename:'DraftIssue'};
const field={id:'PVTSSF_STATUS',name:'Status',dataType:'SINGLE_SELECT',isIssueField:false,type:'ProjectV2SingleSelectField',options:[{id:'todo',name:'Todo',color:'GRAY',description:''}]};
const value={__typename:'ProjectV2ItemFieldSingleSelectValue',optionId:'todo',name:'Todo',color:'GRAY',field:{id:field.id,name:'Status'}};
const draftRow={id:'PVTI_DRAFT',type:'DRAFT_ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:draft,fieldValues:page([value])};
const nativeRow=r=>({id:'PVTI_'+r.id,type:'ISSUE',isArchived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z',content:{id:r.id,number:r.number,title:r.title,body:r.body,url:r.url,state:r.state,repository:{nameWithOwner:'FIXTURE/private-canary'},__typename:'Issue'},fieldValues:page([value,{__typename:'ProjectV2ItemFieldRepositoryValue'}])});
const clone=structuredClone;
function fixture(){
 const backing={items:[clone(draftRow),nativeRow(record),nativeRow(second)],records:[clone(record),clone(second)],fields:[clone(field)],views:[],workflows:[],repoId:target.repositoryId,visibility:'PRIVATE',audit:true,external:true,calls:[],draftAssignees:[],changeOnRead:false};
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
    return response({project:{id:target.projectId,owner:target.owner,number:target.number,visibility:'PRIVATE',closed:false,title:'Disposable',updatedAt:'2026-01-01T00:00:00Z'},items:{nodes:(backing.badOrder?[...backing.items].reverse():backing.items).map(i=>({id:i.id,type:i.type,archived:i.isArchived,content:{id:i.content.id,title:i.content.title,...(i.type!=='DRAFT_ISSUE'?{number:i.content.number,url:i.content.url,state:i.content.state}:{})},status:{optionId:'todo',name:'Todo'}})),returnedCount:backing.items.length,githubConnectionTotalCount:backing.items.length,query:null,nextCursor:null,hasNextPage:false},fields:{nodes:backing.fields,totalCount:backing.fields.length,truncated:false},views:{nodes:backing.views,totalCount:backing.views.length,truncated:false}});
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
   if(n==='gh_project_workflow_list')return response({nodes:backing.workflows,totalCount:backing.workflows.length,hasNextPage:false,nextCursor:null});
   throw Error('unexpected read');
 };
 const verifyIsolation=async audit=>({verified:backing.audit,projectId:target.projectId,repositoryId:target.repositoryId,scopeFingerprint:audit.scopeFingerprint,auditId:'fixture-only',externalSideEffectsExcluded:backing.external,workflowTriggersVerified:backing.audit});
 const readState=createMembershipConversionReader({target,callRead,query,verifyIsolation});
 return {backing,readState};
}

const op='gh_project_item_move',fixedTarget={...target,itemId:draftRow.id,afterItemId:'PVTI_I_SECOND'},args={projectId:target.projectId,itemId:fixedTarget.itemId,afterItemId:fixedTarget.afterItemId};
const expected=['PVTI_I_SOURCE','PVTI_I_SECOND','PVTI_DRAFT'],prior=['PVTI_DRAFT','PVTI_I_SOURCE','PVTI_I_SECOND'];
const make=f=>createItemMovePlan({target:fixedTarget,readState:f.readState});
const raw=v=>({content:[{type:'text',text:JSON.stringify(v)}]});
const ackPage=ids=>page(ids.map(id=>({id})));
function apply(f){f.backing.items.push(f.backing.items.shift());}
test('actual pinned page reader proves exact order, refuses reordered snapshot or incomplete inventory',async()=>{
 const f=fixture(),p=await make(f);assert.deepEqual(p.display.beforeOrder,prior);assert.deepEqual(p.display.afterOrder,expected);assert.equal((await p.read()).before,true);
 assert.throws(()=>p.validate(op,{...args,afterItemId:'PVTI_I_SOURCE'}));
 assert.throws(()=>p.validate(op,{projectId:args.projectId,itemId:args.itemId}));
 assert.throws(()=>p.validate(op,{...args,extra:true}));assert.deepEqual(p.validate(op,args),args);
 f.backing.badOrder=true;await assert.rejects(p.read(),/project page/);f.backing.badOrder=false;
 f.backing.badPage=true;await assert.rejects(p.read(),/project page/);f.backing.badPage=false;
 f.backing.audit=false;await assert.rejects(p.read(),/isolation audit/);f.backing.audit=true;
 await assert.rejects(createItemMovePlan({target:{...fixedTarget,afterItemId:fixedTarget.itemId},readState:f.readState}),/distinct anchor/);
 await assert.rejects(createItemMovePlan({target:{...fixedTarget,afterItemId:'PVTI_OTHER'},readState:f.readState}),/not in/);
 await assert.rejects(createItemMovePlan({target:{...fixedTarget,itemId:'PVTI_I_SOURCE',afterItemId:'PVTI_DRAFT'},readState:f.readState}),/already matches/);
});
test('exact order is insufficient when any field, membership, content, or repository record changed',async()=>{
 const f=fixture(),p=await make(f);apply(f);assert.equal((await p.read()).after,true);
 const ack=p.decodeAcknowledgement(raw(ackPage(expected)));assert.equal((await p.confirmAcknowledgement({ack,delay:async()=>{}})).verified,true);
 f.backing.items[2].fieldValues.nodes[0].name='Wrong';assert.equal((await p.read()).after,false);f.backing.items[2].fieldValues.nodes[0].name='Todo';
 f.backing.items[2].content.body='changed';assert.equal((await p.read()).after,false);f.backing.items[2].content.body='draft exact';
 f.backing.items.splice(0,1);assert.equal((await p.read()).after,false);f.backing.items.unshift(nativeRow(record));
 f.backing.records[0].body='changed';f.backing.items[0].content.body='changed';assert.equal((await p.read()).after,false);
 const bad=await p.confirmAcknowledgement({ack,delay:async()=>{}});assert.equal(bad.verified,false);
});
test('native acknowledgement must be complete, unique, matching exact expected order and independent readback',async()=>{
 const f=fixture(),p=await make(f);apply(f);
 for(const response of [raw({...ackPage(expected),pageInfo:{hasNextPage:true}}),raw({...ackPage(expected),totalCount:4}),raw(ackPage([expected[0],expected[0],expected[2]])),raw({...ackPage(expected),nodes:[{id:expected[0],unexpected:'unsafe'},...ackPage(expected.slice(1)).nodes]}),{ok:true}])assert.equal(decodeItemMoveAcknowledgement(response).ok,false);
 assert.equal((await p.confirmAcknowledgement({ack:p.decodeAcknowledgement(raw(ackPage(prior))),delay:async()=>{}})).verified,false);
 f.backing.items.reverse();assert.equal((await p.confirmAcknowledgement({ack:p.decodeAcknowledgement(raw(ackPage(expected))),delay:async()=>{}})).verified,false);
});
const origin='https://fixture.invalid',rpID='fixture.invalid',principal='fixture-owner',audience='fixture-audience',ctx={principal,audience},sha=b=>createHash('sha256').update(b).digest();
for(const kind of ['verified','lost','mismatch','malformed-errors','expired-during-read','expired-at-dispatch'])test('real signed WebAuthn, actual reader/writer, one durable native mutation: '+kind,async t=>{
 const f=fixture(),plan=await make(f),directory=mkdtempSync(join(tmpdir(),'move-signed-fixture-'));
 let journal=openCanaryJournal(directory),counter=0,calls=0,now=1000;
 t.after(()=>{journal.close();rmSync(directory,{recursive:true,force:true});});
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url'),publicKey=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
 function signed(v){const clientData=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:v.options.challenge,origin,crossOrigin:false}));const c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([sha(rpID),Buffer.from([5]),c]);return{id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:clientData.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,sha(clientData)]),key.privateKey).toString('base64url')}};}
 const backend={gql:async()=>{throw Error('generic dispatch prohibited');},gqlWithApprovalDeadline:async(q,flags,deadline)=>{
  assert.equal(await journal.state(plan.intentKey),'claimed');
  if(kind==='expired-at-dispatch')now+=3000;
  assertApprovalDeadline(deadline);assert.equal(q,MOVE_MUTATION);assert.deepEqual(flags,['-f','project='+target.projectId,'-f','item='+fixedTarget.itemId,'-f','anchor='+fixedTarget.afterItemId]);
  calls++;apply(f);if(kind==='lost')throw Error('lost native acknowledgement');
  return{data:{updateProjectV2ItemPosition:{items:ackPage(kind==='mismatch'?prior:expected)}},...(kind==='malformed-errors'?{errors:{}}:{})};
 }};
 function create(){const writerPlan={...plan,read:async()=>{const proof=await plan.read();if(kind==='expired-during-read')now+=3000;return proof;}};const bridge=createPlannedApprovalBridge({origin,rpID,principal,audience,plan,journal,now:()=>now,ttlMs:3000,
  authenticateCaller:async v=>v==='caller'?ctx:null,authenticateOperator:async v=>v==='owner'?ctx:null,
  getCredential:async()=>({id,publicKey,counter}),commitCounter:async(_ctx,k,old,next)=>{if(k!==id||old!==counter)return false;counter=next;return true;},
  generateAuthenticationOptions,verifyAuthenticationResponse,writeOnce:createFixedItemMoveWriter({plan:writerPlan,target:fixedTarget,backend,journal})});
  return createApprovalDispatcher({entries:[{operation:op,validate:plan.validate,bridge}],origin,now:()=>now,maxPending:1});
 }
 const disp=create();
 let r=await disp.request('caller',op,args);assert.equal(r.mutated,false);assert.equal(calls,0);
 assert.equal((await disp.decide('owner',r.id,{decision:'deny'})).status,'denied');assert.equal(await journal.state(plan.intentKey),null);
 await assert.rejects(disp.request('caller',op,{...args,afterItemId:'PVTI_I_SOURCE'}));
 await assert.rejects(disp.request('stranger',op,args));
 r=await disp.request('caller',op,args);let review=await disp.review('owner',r.id),expired=signed(review);now+=3000;
 await assert.rejects(disp.decide('owner',r.id,{decision:'approve',assertion:expired}));
 r=await disp.request('caller',op,args);await assert.rejects(disp.decide('stranger',r.id,{decision:'approve',assertion:expired}));
 await assert.rejects(disp.decide('owner',r.id,{decision:'approve',assertion:expired}));assert.equal(calls,0);assert.equal(await journal.state(plan.intentKey),null);
 // Failed assertion consumes the exact review; expiry releases dispatch capacity.
 now+=3000;r=await disp.request('caller',op,args);review=await disp.review('owner',r.id);const valid=signed(review);
 assert.equal((await disp.decide('owner',r.id,{decision:'approve',assertion:valid})).status,kind==='verified'?'executed':'uncertain');
 const expiredDuringRead=['expired-during-read','expired-at-dispatch'].includes(kind);assert.equal(calls,expiredDuringRead?0:1);assert.equal((await plan.read()).after,!expiredDuringRead);assert.deepEqual((await plan.read()).order,expiredDuringRead?prior:expected);
 assert.equal(await journal.state(plan.intentKey),kind==='verified'?'verified':'uncertain');
 await assert.rejects(disp.decide('owner',r.id,{decision:'approve',assertion:valid}));await assert.rejects(disp.request('caller',op,args));
 journal.close();journal=openCanaryJournal(directory);const restarted=create();
 await assert.rejects(restarted.request('caller',op,args));assert.equal(calls,expiredDuringRead?0:1);
});

test('writer requires genuine host deadline before reading and rejects forged caller timestamp',async()=>{
 const f=fixture(),plan=await make(f);let reads=0,calls=0;
 const writer=createFixedItemMoveWriter({plan:{...plan,read:async()=>{reads++;return plan.read();}},target:fixedTarget,journal:{state:async()=>{throw Error('must not read claim');}},backend:{gqlWithApprovalDeadline:async()=>{calls++;throw Error('must not invoke');}}});
 for(const token of [undefined,{expiresAt:Date.now()+100000}])await assert.rejects(writer(op,args,token),/deadline expired or unavailable/);
 assert.equal(reads,0);assert.equal(calls,0);assert.deepEqual((await plan.read()).order,prior);
});

test('generic item-move dispatch cannot qualify and durable claim must persist through pre-dispatch read',async()=>{
 const f=fixture(),plan=await make(f),deadline=mintApprovalDeadline(6000,()=>1000);let calls=0,reads=0,claim='claimed';
 const readPlan={...plan,read:async()=>{reads++;return plan.read();}};
 const j={state:async()=>claim},generic={gql:async()=>{calls++;throw Error('must not invoke');}};
 assert.throws(()=>createFixedItemMoveWriter({plan:readPlan,target:fixedTarget,backend:generic,journal:j}),/fixed host scope/);
 const native={gqlWithApprovalDeadline:async()=>{calls++;throw Error('must not invoke');}};
 const absent=createFixedItemMoveWriter({plan:readPlan,target:fixedTarget,backend:native,journal:j});
 claim=null;await assert.rejects(absent(op,args,deadline),/durable item move claim/);assert.equal(reads,0);
 claim='claimed';const changed=createFixedItemMoveWriter({plan:{...plan,read:async()=>{reads++;const proof=await plan.read();claim='uncertain';return proof;}},target:fixedTarget,backend:native,journal:j});
 await assert.rejects(changed(op,args,deadline),/durable item move claim changed/);
 assert.equal(calls,0);assert.equal(reads,1);assert.deepEqual((await plan.read()).order,prior);
});
