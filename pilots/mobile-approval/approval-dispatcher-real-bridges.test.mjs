import assert from 'node:assert/strict';
import {test} from 'node:test';
import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {createApprovalDispatcher} from './approval-dispatcher.mjs';
import {createStatusApprovalBridge} from './bridge-canary.mjs';
import {createPlannedApprovalBridge} from './draft-title-canary.mjs';
import {createDraftCreationPlan} from './draft-creation-plan.mjs';
test('real bridge composition: same store, signed distinct actions, denied/altered approvals, replay and restart',async()=>{
 const origin='https://fixture.invalid',rpID='fixture.invalid',principal='fixture-owner',audience='fixture-audience';
 const ctx={principal,audience};const key=generateKeyPairSync('ed25519');let counter=0;
 const journalRows=new Map();const writes=[];
 const journal={
  async state(k){return journalRows.get(k)??null;},
  async claim(k){if(journalRows.has(k))return false;journalRows.set(k,'claimed');return true;},
  async finish(k,v){if(journalRows.get(k)!=='claimed')return false;journalRows.set(k,v);return true;}
 };
 // Fixture-only signature verification callback, not a WebAuthn authenticator protocol.
 const config={origin,rpID,principal,audience,journal,now:()=>1000,ttlMs:180000,
  authenticateCaller:async x=>x==='caller'?ctx:null,authenticateOperator:async x=>x==='operator'?ctx:null,
  getCredential:async()=>({id:'fixture-credential',publicKey:key.publicKey,counter}),
  commitCounter:async(c,id,old,next)=>{if(id!=='fixture-credential'||old!==counter||next!==counter+1)return false;counter=next;return true;},
  generateAuthenticationOptions:async({challenge})=>({challenge:challenge.toString('base64url')}),
  verifyAuthenticationResponse:async({response,expectedChallenge,expectedOrigin,expectedRPID,credential})=>{
   const verified=response.challenge===expectedChallenge&&response.origin===expectedOrigin&&response.rpID===expectedRPID&&verify(null,Buffer.from(JSON.stringify([response.challenge,response.origin,response.rpID,response.counter])),credential.publicKey,Buffer.from(response.signature,'base64url'));
   return {verified,authenticationInfo:{userVerified:verified,newCounter:response.counter}};
  }};
 async function assertion(dispatcher,id){const {options}=await dispatcher.review('operator',id);const c=counter+1;
  return {id:'fixture-credential',type:'public-key',challenge:options.challenge,origin,rpID,counter:c,signature:sign(null,Buffer.from(JSON.stringify([options.challenge,origin,rpID,c])),key.privateKey).toString('base64url')};
 }
 const target={owner:'FIXTURE',projectId:'PVT_STATUS',itemId:'PVTI_STATUS',fieldId:'PVTF_STATUS',from:'TODO',to:'IN_PROGRESS'};
 const statusArgs={projectId:target.projectId,itemId:target.itemId,fieldId:target.fieldId,valueType:'single_select',value:target.to};
 let current=target.from;
 const statusBridge=createStatusApprovalBridge({...config,target,readCurrent:async()=>({owner:target.owner,projectId:target.projectId,itemId:target.itemId,fieldId:target.fieldId,valueType:'single_select',optionIds:[target.from,target.to],value:current}),writeOnce:async(name,args)=>{assert.deepEqual(args,statusArgs);writes.push(name);current=args.value;return {ok:true,itemId:target.itemId};}});
 const draftTarget={owner:'FIXTURE',number:42,projectId:'PVT_DRAFT',title:'Disposable draft',body:'fixture only',status:'Todo'};
 const draftArgs={owner:draftTarget.owner,number:draftTarget.number,title:draftTarget.title,body:draftTarget.body};
 const items=[],rows=[];const encode=v=>({content:[{type:'text',text:JSON.stringify(v)}]});
 const callRead=async name=>name==='gh_project_item_list'?encode(rows):encode({project:{id:draftTarget.projectId,owner:draftTarget.owner,number:draftTarget.number,visibility:'PRIVATE',closed:false},items:{hasNextPage:false,nextCursor:null,returnedCount:items.length,githubConnectionTotalCount:items.length,nodes:items},fields:{nodes:[],truncated:false,totalCount:0},views:{nodes:[],truncated:false,totalCount:0}});
 const plan=await createDraftCreationPlan({target:draftTarget,callRead});
 const draftBridge=createPlannedApprovalBridge({...config,plan,writeOnce:async(name,args)=>{assert.deepEqual(args,draftArgs);writes.push(name);items.push({id:'PVTI_NEW',archived:false,type:'DRAFT_ISSUE',content:{id:'DI_NEW',title:args.title},status:{name:'Todo'}});rows.push({id:'PVTI_NEW',title:args.title,status:'Todo',content:{id:'DI_NEW',type:'DraftIssue',title:args.title,body:args.body}});return {ok:true,createdItemId:'PVTI_NEW'};}});
 const entries=[{operation:'gh_project_item_edit',validate:(n,a)=>{if(n!=='gh_project_item_edit'||Object.keys(a).length!==5||!Object.keys(statusArgs).every(k=>a[k]===statusArgs[k]))throw Error('wrong action');return statusArgs;},bridge:statusBridge},{operation:plan.operation,validate:plan.validate,bridge:draftBridge}];
 const create=()=>createApprovalDispatcher({entries,origin,now:config.now});
 const d=create();
 const first=await d.request('caller','gh_project_item_edit',statusArgs),draft=await d.request('caller',plan.operation,draftArgs);
 const sig=await assertion(d,first.id);
 await assert.rejects(d.decide('operator',draft.id,{decision:'approve',assertion:sig}));
 assert.equal(writes.length,0);assert.equal(journalRows.size,0);
 assert.equal((await d.decide('operator',first.id,{decision:'deny'})).status,'denied');assert.equal(journalRows.size,0);
 const statusReview=await d.request('caller','gh_project_item_edit',statusArgs),draftReview=await d.request('caller',plan.operation,draftArgs);
 assert.equal((await d.decide('operator',statusReview.id,{decision:'approve',assertion:await assertion(d,statusReview.id)})).status,'executed');
 assert.equal((await d.decide('operator',draftReview.id,{decision:'approve',assertion:await assertion(d,draftReview.id)})).status,'executed');
 assert.deepEqual(writes,['gh_project_item_edit','gh_project_item_create']);assert.equal(counter,2);assert.equal(items.length,1);
 assert.deepEqual([...journalRows.values()],['verified','verified']);
 await assert.rejects(d.request('caller','gh_project_item_edit',statusArgs));await assert.rejects(d.request('caller',plan.operation,draftArgs));
 const restarted=create();await assert.rejects(restarted.request('caller','gh_project_item_edit',statusArgs));await assert.rejects(restarted.request('caller',plan.operation,draftArgs));await assert.rejects(restarted.decide('operator',statusReview.id,{decision:'approve'}));assert.equal(writes.length,2);
});
