import {test} from 'node:test';import assert from 'node:assert/strict';import {createRoutineFixturePlan} from './routine-fixture-plans.mjs';import {createDraftTitleApprovalBridge} from './draft-title-canary.mjs';
import {generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';import {generateKeyPairSync,createHash,sign,randomBytes} from 'node:crypto';import {encodeCBOR} from '@levischuck/tiny-cbor';
const scope={owner:'fixture',number:22,projectId:'P'},project={owner:'fixture',number:22,id:'P',visibility:'PRIVATE',closed:false};
const item={id:'I',contentId:'D',type:'DRAFT_ISSUE',title:'Draft',body:'Body',url:null,status:'A',archived:false},control={id:'C',contentId:'IC',type:'ISSUE',title:'Control',body:'Control body',url:'https://github.com/fixture/test/issues/1',status:'A',archived:false},view={id:'V',name:'Fixture',layout:'TABLE_LAYOUT',filter:null,visibleFieldIds:['F']},field={id:'F',name:'Status',dataType:'SINGLE_SELECT',options:[{id:'A',name:'Todo'},{id:'B',name:'In Progress'}]};
const initial={complete:true,project,items:[item,control],views:[view],fields:[field]},clone=x=>structuredClone(x);
const newIssue={type:'ISSUE',title:'New issue',body:'new body',url:'https://github.com/fixture/test/issues/2',status:null,archived:false},newDraft={type:'DRAFT_ISSUE',title:'New draft',body:'New body',url:null,status:null,archived:false},newView={name:'New board',layout:'BOARD_LAYOUT',filter:'status:Todo',visibleFieldIds:['F']};
const specs=[
 ['gh_project_draft_edit',{itemId:'I',title:'Draft revised',body:'Body revised'},null,s=>{s.items[0].title='Draft revised';s.items[0].body='Body revised';}],
 ['gh_project_item_edit',{projectId:'P',itemId:'I',fieldId:'F',valueType:'single_select',value:'B'},null,s=>{s.items[0].status='B';}],
 ['gh_project_item_add',{owner:'fixture',number:22,url:newIssue.url},newIssue,s=>{s.items.push({id:'NEW',contentId:'NEWC',...newIssue});}],
 ['gh_project_item_create',{owner:'fixture',number:22,title:newDraft.title,body:newDraft.body},newDraft,s=>{s.items.push({id:'NEW',contentId:'NEWD',...newDraft});}],
 ['gh_project_item_move',{projectId:'P',itemId:'I',afterItemId:'C'},null,s=>{s.items.reverse();}],
 ['gh_project_view_create',{owner:'fixture',number:22,views:[{name:newView.name,layout:'board',filter:newView.filter,visibleFieldIds:['F']}]},newView,s=>{s.views.push({id:'NV',...newView});}],
 ['gh_project_view_edit',{owner:'fixture',number:22,viewName:'Fixture',name:'Fixture revised',filter:'status:Todo'},null,s=>{s.views[0].name='Fixture revised';s.views[0].filter='status:Todo';}]
];
const origin='https://approval.example.test',rpID='approval.example.test',ctx={principal:'owner',audience:'canary'},caller={},operator={},sha=b=>createHash('sha256').update(b).digest();
for(const [operation,args,expectedAdded,apply] of specs)test(operation+' actual cryptographic fixture denial, exact approval, independent readback and one-shot refusal',async()=>{
 let state=clone(initial),called=0,counter=0,claimed=false;
 const p=createRoutineFixturePlan({scope,operation,arguments:args,before:state,readSnapshot:async()=>state,expectedAdded});
 const key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}),jwk=key.publicKey.export({format:'jwk'}),id=randomBytes(16).toString('base64url'),publicKey=encodeCBOR(new Map([[1,2],[3,-7],[-1,1],[-2,new Uint8Array(Buffer.from(jwk.x,'base64url'))],[-3,new Uint8Array(Buffer.from(jwk.y,'base64url'))]]));
 function signed(v){const clientData=Buffer.from(JSON.stringify({type:'webauthn.get',challenge:v.options.challenge,origin,crossOrigin:false}));const c=Buffer.alloc(4);c.writeUInt32BE(1);const auth=Buffer.concat([sha(rpID),Buffer.from([5]),c]);return{id,rawId:id,type:'public-key',clientExtensionResults:{},response:{clientDataJSON:clientData.toString('base64url'),authenticatorData:auth.toString('base64url'),signature:sign('sha256',Buffer.concat([auth,sha(clientData)]),key.privateKey).toString('base64url')}}}
 const journal={state:async()=>claimed?'claimed':null,claim:async()=>{if(claimed)return false;claimed=true;return true;},finish:async()=>true};
 const b=createDraftTitleApprovalBridge({origin,rpID,...ctx,plan:p,journal,authenticateCaller:async s=>s===caller?ctx:null,authenticateOperator:async s=>s===operator?ctx:null,getCredential:async()=>({id,publicKey,counter}),commitCounter:async(c,k,old,next)=>{if(k!==id||old!==counter)return false;counter=next;return true;},generateAuthenticationOptions,verifyAuthenticationResponse,writeOnce:async(n,a)=>{assert.equal(n,operation);assert.deepEqual(a,args);called++;apply(state);return{ok:true};}});
 let r=await b.request(caller,operation,args);assert.equal(r.mutated,false);assert.equal((await b.decide(operator,r.id,{decision:'deny'})).status,'denied');assert.equal(called,0);assert.equal((await p.read()).before,true);
 r=await b.request(caller,operation,args);const v=await b.review(operator,r.id),a=signed(v);assert.equal((await b.decide(operator,r.id,{decision:'approve',assertion:a})).status,'executed');assert.equal(called,1);assert.equal((await p.read()).after,true);await assert.rejects(b.decide(operator,r.id,{decision:'approve',assertion:a}));await assert.rejects(b.request(caller,operation,args));assert.equal(called,1);
 state.project.visibility='PUBLIC';await assert.rejects(p.read());
});
test('unqualified field, destructive prune, ambiguous add, changed control and missing completeness refused',async()=>{
 for(const [operation,args] of [['gh_project_item_edit',{projectId:'P',itemId:'I',fieldId:'F',valueType:'text',value:'B'}],['gh_project_view_create',{owner:'fixture',number:22,views:[{name:'new'}],pruneGhostViews:true}],['gh_project_item_add',{owner:'fixture',number:22,url:control.url}]])assert.throws(()=>createRoutineFixturePlan({scope,operation,arguments:args,before:initial,readSnapshot:async()=>initial,expectedAdded:newIssue}));
 let state=clone(initial);const p=createRoutineFixturePlan({scope,operation:'gh_project_draft_edit',arguments:{itemId:'I',title:'Revised'},before:state,readSnapshot:async()=>state});state.items[1].body='changed';assert.equal((await p.read()).before,false);state.complete=false;await assert.rejects(p.read());
});
