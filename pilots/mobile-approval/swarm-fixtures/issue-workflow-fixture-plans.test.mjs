import test from 'node:test';import assert from 'node:assert/strict';
import {createIssueWorkflowFixturePlan as plan,fixtureOperations,lockedOperations} from './issue-workflow-fixture-plans.mjs';
import {createExactWriteGate} from './exact-write-gate.fixture.mjs';
const scope={privateFixture:true,owner:'SYNTHETIC',repo:'fixture',repoId:'R1',projectId:'P1',projectNumber:1};
const repo={owner:scope.owner,repo:scope.repo};const p={owner:scope.owner,number:1};
const issue=(id,number,title,parentId=null)=>({id,number,title,parentId,body:'body',type:'ISSUE',repoId:'R1',state:'open',stateReason:null,labels:[],assignees:[],milestone:null,issueType:null});
const baseline={complete:true,scope,issues:[issue('I1',1,'Parent'),issue('I2',2,'First','I1'),issue('I3',3,'Second','I1'),issue('I4',4,'Control')],labels:[{id:'L1',name:'existing',description:'',color:'ffffff'}],prs:[],links:[],workflows:[{id:'W1',enabled:true}],projectItems:[{id:'PI1',status:'Todo'}],branches:{main:'a'.repeat(40),feature:'b'.repeat(40)},milestones:[{number:1,title:'M1'}],issueTypes:['Task'],assignableUsers:['user'],children:[{parentId:'I1',childIds:['I2','I3']},{parentId:'I2',childIds:[]},{parentId:'I3',childIds:[]},{parentId:'I4',childIds:[]}]};
const cases={
 gh_issue_create:[{...repo,title:'New',body:'New body',labels:['existing'],milestone:'M1'},s=>{s.issues.push({...issue('I5',5,'New'),body:'New body',labels:['existing'],milestone:1});return 'I5';}],
 gh_issue_edit:[{...repo,number:4,title:'Edited',labels:['existing'],assignees:['user'],issueType:'Task',milestoneNumber:1},s=>{Object.assign(s.issues[3],{title:'Edited',labels:['existing'],assignees:['user'],issueType:'Task',milestone:1});}],
 gh_label_ensure:[{...repo,name:'new-label',color:'abcdef'},s=>{s.labels.push({id:'L2',name:'new-label',color:'abcdef',description:''});return 'L2';}],
 gh_pr_create:[{...repo,title:'PR',head:'feature',draft:true},s=>{s.prs.push({id:'PR1',title:'PR',body:'',head:'feature',base:'main',headSha:'b'.repeat(40),baseSha:'a'.repeat(40),repoId:'R1',draft:true,state:'open'});return 'PR1';}],
 gh_project_link:[{...p,repo:'SYNTHETIC/fixture'},s=>{s.links.push({id:'LINK1',projectId:'P1',repoId:'R1',owner:'SYNTHETIC',repo:'fixture'});return 'LINK1';}],
 gh_subissue_link:[{parentNodeId:'I1',childNodeId:'I4',apply:true},s=>{s.children[0].childIds.push('I4');s.issues[3].parentId='I1';}],
 gh_subissue_reprioritize:[{parentNodeId:'I1',childNodeId:'I3'},s=>{s.children[0].childIds=['I3','I2'];}],
 gh_subissue_unlink:[{parentNodeId:'I1',childNodeId:'I2'},s=>{s.children[0].childIds=['I3'];s.issues[1].parentId=null;}]
};
const ctx={principal:'owner',audience:'fixture'};
for(const operation of fixtureOperations){
 const [args,mutate]=cases[operation];
 const setup=()=>{let state=structuredClone(baseline),time=100,calls=0,claims=new Set();
 const candidate=plan({scope,operation,arguments:args,snapshot:state,readSnapshot:async()=>structuredClone(state)});
 const gate=createExactWriteGate({now:()=>time,ttlMs:10,resolveScope:async a=>{candidate.validate(a.name,a.arguments);const r=await candidate.read();return {allowed:r.before,fingerprint:r.fingerprint};},verifyDecision:async(r,c)=>r===c.digest,invoke:async()=>{assert.equal(claims.has(candidate.intentKey),false);claims.add(candidate.intentKey);calls++;const id=mutate(state);return {ok:true,id};}});
 return {candidate,gate,get state(){return state},get calls(){return calls},expire(){time=111;}};};
 test(operation+' exact approval / readback / replay',async()=>{const x=setup();const c=await x.gate.begin(ctx,operation,args);const ack=await x.gate.execute(c.id,ctx,operation,args,c.digest);const r=await x.candidate.read();assert.equal(x.candidate.verifyAcknowledgement(ack,r),true);assert.equal(x.calls,1);await assert.rejects(x.gate.execute(c.id,ctx,operation,args,c.digest));await assert.rejects(x.gate.begin(ctx,operation,args));});
 test(operation+' denial consumes without mutation',async()=>{const x=setup();const c=await x.gate.begin(ctx,operation,args);await assert.rejects(x.gate.execute(c.id,ctx,operation,args,null));assert.equal(x.calls,0);assert.deepEqual(x.state,baseline);await assert.rejects(x.gate.execute(c.id,ctx,operation,args,c.digest));});
 test(operation+' expiry consumes without mutation',async()=>{const x=setup();const c=await x.gate.begin(ctx,operation,args);x.expire();await assert.rejects(x.gate.execute(c.id,ctx,operation,args,c.digest));assert.equal(x.calls,0);assert.deepEqual(x.state,baseline);});
 test(operation+' tampered args/caller rejected',async()=>{const x=setup();const c=await x.gate.begin(ctx,operation,args);await assert.rejects(x.gate.execute(c.id,{...ctx,principal:'other'},operation,args,c.digest));assert.equal(x.calls,0);const d=await x.gate.begin(ctx,operation,args);await assert.rejects(x.gate.execute(d.id,ctx,operation,{...args,tampered:true},d.digest));assert.equal(x.calls,0);});
 test(operation+' drift/partial read fails closed',async()=>{const x=setup();const c=await x.gate.begin(ctx,operation,args);x.state.projectItems[0].status='Done';await assert.rejects(x.gate.execute(c.id,ctx,operation,args,c.digest));assert.equal(x.calls,0);x.state.complete=false;await assert.rejects(x.candidate.read());});
 test(operation+' control drift after write cannot verify',async()=>{const x=setup();const c=await x.gate.begin(ctx,operation,args);const ack=await x.gate.execute(c.id,ctx,operation,args,c.digest);x.state.projectItems[0].status='Done';assert.equal(x.candidate.verifyAcknowledgement(ack,await x.candidate.read()),false);assert.equal(x.calls,1);});
}
for(const operation of lockedOperations)test(operation+' remains locked',()=>assert.throws(()=>plan({scope,operation,arguments:{},snapshot:baseline,readSnapshot:async()=>baseline}),/remains locked/));
test('team link and issue close-through-edit cannot bypass exclusion',()=>{for(const [operation,args] of [['gh_project_link',{...p,team:'team'}],['gh_issue_edit',{...repo,number:1,state:'closed',confirm:true}]] )assert.throws(()=>plan({scope,operation,arguments:args,snapshot:baseline,readSnapshot:async()=>baseline}));});
test('missing new ID acknowledgement is not verified',async()=>{let s=structuredClone(baseline);const [a,m]=cases.gh_issue_create;const x=plan({scope,operation:'gh_issue_create',arguments:a,snapshot:s,readSnapshot:async()=>s});m(s);assert.equal(x.verifyAcknowledgement({ok:true},await x.read()),false);assert.equal(x.verifyAcknowledgement({ok:true,id:'wrong'},await x.read()),false);});

