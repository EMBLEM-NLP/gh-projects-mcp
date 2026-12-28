
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {generateKeyPairSync,createHash,sign,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {encodeCBOR} from '@levischuck/tiny-cbor';
import {createOwnerCanaryHost} from './owner-canary-host.mjs';
import {createMembershipAddPlan,createDraftConversionPlan} from './membership-conversion-plan.mjs';
import {openCanaryJournal} from './canary-journal.mjs';
import {createApprovalProposalSurface} from '../../lib/approval-proposal-surface.mjs';
const origin='https://fixture.example.ts.net:8444',host='fixture.example.ts.net:8444',connectorHost='127.0.0.1:8771',ownerLogin='owner@example.test',secret='X'.repeat(43),grant='Y'.repeat(32);
const tools=JSON.parse(readFileSync(new URL('../../contracts/tools.json',import.meta.url),'utf8')).tools;
const op='gh_project_item_add';
const sha=b=>createHash('sha256').update(b).digest();
function fixtureKey(){
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url'),publicKey=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));let counter=0;
 return {store:{getCredential:async()=>({id,publicKey,counter}),storeCredential:async()=>false,commitCounter:async(_c,k,old,next)=>{if(k!==id||counter!==old)return false;counter=next;return true;}},signed(v){const clientData=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:v.options.challenge,origin,crossOrigin:false}));const c=Buffer.alloc(4);c.writeUInt32BE(counter+1);const auth=Buffer.concat([sha('fixture.example.ts.net'),Buffer.from([5]),c]);return{id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:clientData.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,sha(clientData)]),key.privateKey).toString('base64url')}};}};
}
async function fixture(t,{wrongReceipt=false}={}){
 const repository={id:'R_repo',owner:'ORG',name:'disposable',visibility:'PRIVATE',archived:false,hasIssuesEnabled:true};
 const rec={id:'I_source',kind:'ISSUE',number:1,repositoryId:repository.id,url:'https://github.com/ORG/disposable/issues/1',title:'Source',body:'source body',state:'OPEN',assignees:[],labels:[],milestone:null};
 const draft={id:'PVTI_draft',archived:false,content:{id:'DI_draft',kind:'DRAFT_ISSUE',title:'Disposable conversion',body:'Canary only',assignees:[]},projectFieldValues:{status:'Todo',priority:'P2'}};
 const state={complete:true,workflowScopeVerified:true,project:{id:'PVT_project',owner:'ORG',number:22,visibility:'PRIVATE',closed:false},repository,items:[draft],repositoryRecords:[rec],fields:[],views:[],workflows:[]};
 const target={projectId:state.project.id,owner:'ORG',number:22,repoOwner:'ORG',repo:'disposable',repositoryId:repository.id};
 const readState=async()=>structuredClone(state),membershipAddPlan=await createMembershipAddPlan({target:{...target,contentId:rec.id,kind:rec.kind,contentNumber:rec.number,expectedProjectFieldValues:{status:'Todo'}},readState});
 const conversionPlan=await createDraftConversionPlan({target:{...target,itemId:draft.id,draftId:draft.content.id,title:draft.content.title,body:draft.content.body},readState});
 const args={owner:'ORG',number:22,url:rec.url},credentials=fixtureKey(),directory=mkdtempSync(join(tmpdir(),'membership-owner-'));let journal=openCanaryJournal(directory),calls=0;
 t.after(()=>{journal.close();rmSync(directory,{recursive:true,force:true});});
 const config={origin,ownerLogin,principal:'fixture-private-connector',audience:'fixture-canary',connectorHost,connectorSecret:secret,grant,membershipAddPlan,credentialStore:credentials.store,writeOnce:async(n,a)=>{assert.equal(n,op);assert.deepEqual(a,args);calls++;state.items.push({id:'PVTI_added',archived:false,content:structuredClone(rec),projectFieldValues:{status:'Todo'}});return{content:[{type:'text',text:JSON.stringify({id:wrongReceipt?'PVTI_wrong':'PVTI_added'})}]};}};
 let svc=createOwnerCanaryHost({...config,journal});
 async function call(side,url,body,headers={},remote='127.0.0.1'){
  const req=Readable.from(body===undefined?[]:[JSON.stringify(body)]);req.url=url;req.method=body===undefined?'GET':'POST';req.socket={remoteAddress:remote};req.headers={host:side==='connector'?connectorHost:host,...(side==='connector'?{authorization:'Bearer '+secret}:{'tailscale-user-login':ownerLogin,origin}),'content-type':'application/json',...headers};const res={setHeader(){},end(b){this.body=b}};await svc[side](req,res);return{code:res.statusCode,data:JSON.parse(res.body)};
 }
 const transport={};
 const surfaceConfig={protectedTools:tools,protectedRead:async()=>({content:[{type:'text',text:'read'}]}),authenticatedSession:async c=>c===transport?transport:null,bridge:{request:async(_s,n,a)=>{const r=await call('connector','/proposal',{name:n,arguments:a});if(r.code!==200)throw Error('proposal denied');return r.data;}}};
 const surface=createApprovalProposalSurface({...surfaceConfig,proposalOperation:op,enableMembershipAdd:true});
 const submit=async()=>{const response=await surface.call({name:op,arguments:args},transport);const r=JSON.parse(response.content[0].text);assert.equal(r.mutated,false);assert.equal(r.requiresIndependentOwnerApproval,true);return new URL(r.approvalUrl).pathname.split('/').at(-1);};
 function restart(){journal.close();journal=openCanaryJournal(directory);svc=createOwnerCanaryHost({...config,journal});}
 return {membershipAddPlan,conversionPlan,args,call,surface,surfaceConfig,transport,submit,credentials,config,state,calls:()=>calls,journal:()=>journal,restart};
}
test('membership is opt-in only, conversion constructor remains locked, and connector cannot decide',async t=>{
 const f=await fixture(t);
 assert.throws(()=>createApprovalProposalSurface({...f.surfaceConfig,proposalOperation:op}),/explicit/);
 assert.throws(()=>createApprovalProposalSurface({...f.surfaceConfig,enableMembershipAdd:true}),/explicit/);
 assert.throws(()=>createApprovalProposalSurface({...f.surfaceConfig,proposalOperations:[op,'gh_project_draft_convert'],enableMembershipAdd:true}));
 assert.throws(()=>createOwnerCanaryHost({...f.config,journal:f.journal(),membershipAddPlan:f.conversionPlan}),/fixed membership/);
 assert.throws(()=>createOwnerCanaryHost({...f.config,journal:f.journal(),membershipAddPlan:{...f.membershipAddPlan,confirmAcknowledgement:null}}),/fixed membership/);
 assert.equal(f.surface.listTools().tools.length,61);
 assert.equal(f.surface.listTools().tools.find(x=>x.name===op).annotations.readOnlyHint,false);
 assert.equal((await f.call('connector','/proposal',{name:op,arguments:f.args},{authorization:'Bearer wrong'})).code,403);
 assert.equal((await f.call('connector','/proposal',{name:op,arguments:f.args},{},'192.0.2.1')).code,403);
 await assert.rejects(f.surface.call({name:op,arguments:f.args},{}));
 await assert.rejects(f.surface.call({name:op,arguments:{...f.args,url:f.args.url+'/wrong'}},f.transport));
 await assert.rejects(f.surface.call({name:op,arguments:{...f.args,approval:true}},f.transport));
 await assert.rejects(f.surface.call({name:'gh_project_draft_convert',arguments:{}},f.transport));
 await assert.rejects(f.surface.call({name:'gh_project_item_edit',arguments:{}},f.transport));
 assert.equal((await f.call('connector','/proposal',{name:'gh_project_draft_convert',arguments:{itemId:'PVTI_draft',repoOwner:'ORG',repo:'disposable'}})).code,409);
 assert.equal((await f.call('operator','/proposal',{name:op,arguments:f.args})).code,404);
 assert.equal((await f.call('connector','/api/operator/review/anything/decision',{decision:'approve'})).code,404);
 assert.equal(f.calls(),0);
});
test('proposal surface to owner route: denial, signed approval, exact raw acknowledgement and journal restart',async t=>{
 const f=await fixture(t);let id=await f.submit(),path='/api/operator/review/'+id;
 assert.equal((await f.call('operator',path+'/decision',{decision:'deny'})).data.status,'denied');
 assert.equal(await f.journal().state(f.membershipAddPlan.intentKey),null);assert.equal(f.calls(),0);
 id=await f.submit();path='/api/operator/review/'+id;
 const review=(await f.call('operator',path)).data;
 assert.equal(review.name,op);assert.deepEqual(review.arguments,f.args);assert.equal(review.display.url,f.args.url);assert.equal(review.display.repositoryId,'R_repo');
 assert.match((await f.call('operator','/api/canary/status')).data.scope,/membership addition/);
 const assertion=f.credentials.signed(review);
 assert.equal((await f.call('operator',path+'/decision',{decision:'approve',assertion},{'tailscale-user-login':'other'})).code,403);
 assert.equal((await f.call('connector',path+'/decision',{decision:'approve',assertion})).code,404);
 assert.equal(f.calls(),0);
 assert.equal((await f.call('operator',path+'/decision',{decision:'approve',assertion})).data.status,'executed');assert.equal(f.calls(),1);
 assert.equal(await f.journal().state(f.membershipAddPlan.intentKey),'verified');assert.equal((await f.membershipAddPlan.read()).itemId,'PVTI_added');
 assert.equal(f.state.items.length,2);assert.equal(f.state.repositoryRecords.length,1);
 assert.equal((await f.call('operator',path+'/decision',{decision:'approve',assertion})).code,409);await assert.rejects(f.submit());
 f.restart();assert.equal(await f.journal().state(f.membershipAddPlan.intentKey),'verified');await assert.rejects(f.submit());assert.equal(f.calls(),1);
});
test('owner-signed exact membership with mismatched receipt is permanently uncertain',async t=>{
 const f=await fixture(t,{wrongReceipt:true}),id=await f.submit(),path='/api/operator/review/'+id,review=(await f.call('operator',path)).data;
 assert.equal((await f.call('operator',path+'/decision',{decision:'approve',assertion:f.credentials.signed(review)})).data.status,'uncertain');
 assert.equal(await f.journal().state(f.membershipAddPlan.intentKey),'uncertain');assert.equal((await f.membershipAddPlan.read()).after,true);
 await assert.rejects(f.submit());f.restart();assert.equal(await f.journal().state(f.membershipAddPlan.intentKey),'uncertain');await assert.rejects(f.submit());assert.equal(f.calls(),1);
});
