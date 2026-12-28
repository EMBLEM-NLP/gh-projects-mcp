import test from 'node:test';import assert from 'node:assert/strict';
import {generateKeyPairSync,createPublicKey,sign,verify} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {GitHubApiBackend} from '../../../lib/github-backend.mjs';
import {createPlannedApprovalBridge} from './offline-issue-bridge.fixture.mjs';
import {openCanaryJournal} from '../canary-journal.mjs';import {openCredentialStore} from '../credential-store.mjs';
import {createIssueTitleBodyPlan,createFixedIssueTitleBodyWriter,EXACT_ISSUE_TEXT_READ,EXACT_ISSUE_TEXT_MUTATION} from './issue-title-body-native.fixture.mjs';
const target={offlineFixture:true,owner:'FIXTURE',repo:'private-canary',repositoryId:'R_DISPOSABLE',issueId:'I_TARGET',controlId:'I_CONTROL',issueNumber:1,controlNumber:2};
const args={owner:target.owner,repo:target.repo,number:1,title:'Canary title revised'};
const context={principal:'owner',audience:'offline'},origin='https://fixture.invalid',rpID='fixture.invalid',credentialId='Zml4dHVyZQ';
const conn=nodes=>({totalCount:nodes.length,nodes,pageInfo:{hasNextPage:false,endCursor:null}});
const rest=(id,number)=>({node_id:id,number,title:'Canary '+number,body:'Original body '+number,state:'open',state_reason:null,html_url:`https://github.com/FIXTURE/private-canary/issues/${number}`,comments:0,locked:false,milestone:null,type:null,labels:[{node_id:'LA_FIXTURE',name:'control'}],assignees:[]});
function fixture(){
 let mutations=0,mode='normal',partial=false,wrongRepo=false,controlDrift=false;const issues=[rest(target.issueId,1),rest(target.controlId,2)];const calls=[];
 const backend=new GitHubApiBackend({token:'offline-fixture-not-a-credential',apiUrl:'https://fixture.invalid',request:r=>{
  calls.push({method:r.method,url:r.url,body:r.body});
  const path=new URL(r.url).pathname;
  if(r.method==='GET'){
    if(path==='/repos/FIXTURE/private-canary')return {node_id:wrongRepo?'R_OTHER':target.repositoryId,full_name:'FIXTURE/private-canary',private:true,archived:false,has_issues:true};
    if(/\/dependencies\//.test(path)){if(partial)throw Error('dependency unavailable');return [];}
    const n=Number(path.split('/').at(-1));return structuredClone(issues[n-1]);
  }
  if(r.method==='POST'&&path==='/graphql'){
   if(r.body.query===EXACT_ISSUE_TEXT_READ){const g=(i)=>({__typename:'Issue',id:i.node_id,number:i.number,title:i.title,body:i.body,state:'OPEN',repository:{id:target.repositoryId},parent:null,subIssues:conn([]),projectItems:conn([])});
     return {data:{repository:{id:target.repositoryId,nameWithOwner:'FIXTURE/private-canary',isPrivate:true,isArchived:false,viewerPermission:'WRITE',issues:conn(issues.map(i=>({id:i.node_id,number:i.number})))},target:g(issues[0]),control:g(issues[1])}};
   }
   if(r.body.query===EXACT_ISSUE_TEXT_MUTATION){mutations++;assert.equal(r.body.variables.id,target.issueId);if('title' in r.body.variables)issues[0].title=r.body.variables.title;if('body' in r.body.variables)issues[0].body=r.body.variables.body;
    if(controlDrift)issues[1].body='Unexpected';
    if(mode==='lost')throw Error('lost ACK after exactly one mutation');
    return {data:{updateIssue:{issue:{id:mode==='wrongAck'?'I_WRONG':target.issueId,number:1,title:issues[0].title,body:issues[0].body,repository:{id:target.repositoryId}}}}};
   }
  }
  throw Error('unexpected request: '+r.method+' '+path);
 }});
 return {backend,issues,calls,get mutations(){return mutations},set mode(x){mode=x},set partial(x){partial=x},set wrongRepo(x){wrongRepo=x},set controlDrift(x){controlDrift=x}};
}
async function setup(t,f=fixture(),a=args){
 const dir=mkdtempSync(join(tmpdir(),'issue-title-body-offline-'));const journal=openCanaryJournal(dir),cred=openCredentialStore(dir);const key=generateKeyPairSync('ed25519');const encoded=key.publicKey.export({type:'spki',format:'der'});await cred.storeCredential(context,{id:credentialId,publicKey:new Uint8Array(encoded),counter:0,transports:[]});
 let now=1000;const plan=await createIssueTitleBodyPlan({target,backend:f.backend,arguments:a});const writeOnce=createFixedIssueTitleBodyWriter({plan,target,backend:f.backend});
 const config={origin,rpID,principal:context.principal,audience:context.audience,journal,authenticateCaller:async x=>x==='caller'?context:null,authenticateOperator:async x=>x==='operator'?context:null,getCredential:cred.getCredential,commitCounter:cred.commitCounter,generateAuthenticationOptions:async({challenge})=>({challenge:challenge.toString('base64url')}),verifyAuthenticationResponse:async({response,expectedChallenge,expectedOrigin,expectedRPID,credential})=>{const verified=response.challenge===expectedChallenge&&response.origin===expectedOrigin&&response.rpID===expectedRPID&&verify(null,Buffer.from(JSON.stringify([response.challenge,response.origin,response.rpID,response.counter])),createPublicKey({key:Buffer.from(credential.publicKey),type:'spki',format:'der'}),Buffer.from(response.signature,'base64url'));return {verified,authenticationInfo:{userVerified:verified,newCounter:response.counter}};},now:()=>now,ttlMs:100,writeOnce,plan,enableOfflineIssueEdit:true};
 const bridge=createPlannedApprovalBridge(config);
 async function signed(b,id){const {options}=await b.review('operator',id);const counter=(await cred.getCredential(context)).counter+1;return {id:credentialId,type:'public-key',challenge:options.challenge,origin,rpID,counter,signature:sign(null,Buffer.from(JSON.stringify([options.challenge,origin,rpID,counter])),key.privateKey).toString('base64url')};}
 t.after(()=>{journal.close();cred.close();rmSync(dir,{recursive:true,force:true});});
 return {f,plan,bridge,config,journal,signed,expire(){now+=101;},dir};
}
test('signed allow, immutable GraphQL mutation, independent readback, preserved control, replay and restart rejected',async t=>{
 const x=await setup(t);const {bridge,f}=x;const first=await bridge.request('caller','gh_issue_edit',args);const second=await bridge.request('caller','gh_issue_edit',args);const receipt=await x.signed(bridge,first.id);assert.equal((await bridge.decide('operator',first.id,{decision:'approve',assertion:receipt})).status,'executed');
 assert.equal(f.mutations,1);assert.equal(f.issues[0].title,args.title);assert.equal(f.issues[0].body,'Original body 1');assert.equal(f.issues[1].title,'Canary 2');assert.equal(await x.journal.state(x.plan.intentKey),'verified');await assert.rejects(bridge.decide('operator',first.id,{decision:'approve',assertion:receipt}));await assert.rejects(bridge.decide('operator',second.id,{decision:'approve',assertion:await x.signed(bridge,second.id)}));const restarted=openCanaryJournal(x.dir);try{assert.equal(await restarted.state(x.plan.intentKey),'verified');await assert.rejects(createPlannedApprovalBridge({...x.config,journal:restarted}).request('caller','gh_issue_edit',args));}finally{restarted.close();}assert.equal(f.mutations,1);
});
test('denial, no mutation and consumed review',async t=>{const x=await setup(t);const r=await x.bridge.request('caller','gh_issue_edit',args);const s=await x.signed(x.bridge,r.id);assert.equal((await x.bridge.decide('operator',r.id,{decision:'deny'})).status,'denied');assert.equal(x.f.mutations,0);await assert.rejects(x.bridge.decide('operator',r.id,{decision:'approve',assertion:s}));assert.equal(await x.journal.state(x.plan.intentKey),null);});
test('expired signed approval cannot write',async t=>{const x=await setup(t);const r=await x.bridge.request('caller','gh_issue_edit',args);const s=await x.signed(x.bridge,r.id);x.expire();await assert.rejects(x.bridge.decide('operator',r.id,{decision:'approve',assertion:s}));assert.equal(x.f.mutations,0);});
test('wrong caller and wrong operation/fields remain locked; default gate disabled',async t=>{const x=await setup(t);await assert.rejects(x.bridge.request('intruder','gh_issue_edit',args));await assert.rejects(x.bridge.request('caller','gh_issue_edit',{...args,state:'closed',confirm:true}));await assert.rejects(createPlannedApprovalBridge({...x.config,enableOfflineIssueEdit:false}).request('caller','gh_issue_edit',args));assert.equal(x.f.mutations,0);});
test('signed altered challenge rejected, no mutation',async t=>{const x=await setup(t);const r=await x.bridge.request('caller','gh_issue_edit',args);const s=await x.signed(x.bridge,r.id);s.challenge='different';await assert.rejects(x.bridge.decide('operator',r.id,{decision:'approve',assertion:s}));assert.equal(x.f.mutations,0);});
test('scope drift and unavailable dependencies fail closed',async t=>{const x=await setup(t);const r=await x.bridge.request('caller','gh_issue_edit',args);const s=await x.signed(x.bridge,r.id);x.f.partial=true;await assert.rejects(x.bridge.decide('operator',r.id,{decision:'approve',assertion:s}));assert.equal(x.f.mutations,0);x.f.partial=false;x.f.wrongRepo=true;await assert.rejects(x.bridge.request('caller','gh_issue_edit',args));});
for(const mode of ['lost','wrongAck'])test(mode+' mutation acknowledgement remains uncertain, journal blocks retry',async t=>{const x=await setup(t);x.f.mode=mode;const r=await x.bridge.request('caller','gh_issue_edit',args);assert.equal((await x.bridge.decide('operator',r.id,{decision:'approve',assertion:await x.signed(x.bridge,r.id)})).status,'uncertain');assert.equal(await x.journal.state(x.plan.intentKey),'uncertain');assert.equal(x.f.mutations,1);await assert.rejects(x.bridge.request('caller','gh_issue_edit',args));assert.equal(x.f.mutations,1);});
test('control changed after backend mutation cannot verify',async t=>{const x=await setup(t);x.f.controlDrift=true;const r=await x.bridge.request('caller','gh_issue_edit',args);assert.equal((await x.bridge.decide('operator',r.id,{decision:'approve',assertion:await x.signed(x.bridge,r.id)})).status,'uncertain');assert.equal(x.f.mutations,1);assert.equal(await x.journal.state(x.plan.intentKey),'uncertain');});
test('body-only exact edit never writes title',async t=>{const a={owner:target.owner,repo:target.repo,number:1,body:'Revised body'};const x=await setup(t,fixture(),a);const r=await x.bridge.request('caller','gh_issue_edit',a);assert.equal((await x.bridge.decide('operator',r.id,{decision:'approve',assertion:await x.signed(x.bridge,r.id)})).status,'executed');const mutation=x.f.calls.find(c=>c.body?.query===EXACT_ISSUE_TEXT_MUTATION);assert.deepEqual(mutation.body.variables,{id:target.issueId,body:a.body});assert.equal(x.f.issues[0].title,'Canary 1');});

test('pinned unmodified production gate refuses issue edit and refuses candidate flag',async()=>{
 const {createExactWriteGate}=await import('../../../lib/exact-write-gate.mjs');
 const config={resolveScope:async()=>({allowed:true,fingerprint:'fixture'}),verifyDecision:async()=>true,invoke:async()=>{throw Error('must remain unreachable');}};
 await assert.rejects(createExactWriteGate(config).begin(context,'gh_issue_edit',args),/operation locked/);
 assert.throws(()=>createExactWriteGate({...config,offlineCandidateOperation:'gh_issue_edit'}),/unsupported offline candidate/);
});
test('isolated opt-in preserves conversion and mutually exclusive candidate allowlists',async()=>{
 const {createExactWriteGate}=await import('./offline-issue-gate.fixture.mjs');
 const {readFileSync}=await import('node:fs');
 const tool=JSON.parse(readFileSync(new URL('../../../contracts/tools.json',import.meta.url))).tools.find(x=>x.name==='gh_project_draft_convert');
 const conversionArgs=Object.fromEntries(tool.inputSchema.required.map(k=>[k,k==='number'?1:'fixture']));
 const config={resolveScope:async()=>({allowed:true,fingerprint:'fixture'}),verifyDecision:async()=>true,invoke:async()=>{throw Error('must remain unreachable');}};
 const conversion=createExactWriteGate({...config,offlineCandidateOperation:'gh_project_draft_convert'});
 await conversion.begin(context,'gh_project_draft_convert',conversionArgs);
 await assert.rejects(conversion.begin(context,'gh_issue_edit',args),/operation locked/);
 const issue=createExactWriteGate({...config,offlineCandidateOperation:'gh_issue_edit'});
 await issue.begin(context,'gh_issue_edit',args);
 await assert.rejects(issue.begin(context,'gh_project_draft_convert',conversionArgs),/operation locked/);
});
