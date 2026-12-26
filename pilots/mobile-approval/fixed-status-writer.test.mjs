import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mintApprovalDeadline} from '../../lib/approval-deadline.mjs';
import {GhCliBackend,GitHubApiBackend} from '../../lib/github-backend.mjs';
import {createFixedStatusWriter,STATUS_MUTATION} from './fixed-status-writer.mjs';
const target={owner:'synthetic',projectId:'PVT_FIX',itemId:'PVTI_FIX',fieldId:'FIELD_FIX',from:'A',to:'B'};
const args={projectId:target.projectId,itemId:target.itemId,fieldId:target.fieldId,valueType:'single_select',value:target.to};
const intentKey=createHash('sha256').update(JSON.stringify(['status-canary-v1',target.owner,target.projectId,target.itemId,target.fieldId,target.from,target.to])).digest('hex');
const op='gh_project_item_edit';
function setup({expireOnRead=false,expireOnJournal=false,wrongAck=false,claim=true,scopeDrift=false,kind='api'}={}){
 let now=10000,calls=0;
 const result={data:{updateProjectV2ItemFieldValue:{projectV2Item:{id:wrongAck?'wrong':target.itemId}}}};
 const verify=(query,vars)=>{calls++;assert.equal(query,STATUS_MUTATION);assert.deepEqual(vars,{project:target.projectId,item:target.itemId,field:target.fieldId,option:target.to});return result};
 const backend=kind==='api'?new GitHubApiBackend({token:'SYNTHETIC_FIXTURE_ONLY',request({body}){return verify(body.query,body.variables)}}):new GhCliBackend({spawn(cmd,argv){assert.equal(cmd,'gh');assert.deepEqual(argv.slice(0,3),['api','graphql','-f']);const vars={};for(let i=4;i<argv.length;i+=2){assert.equal(argv[i],'-f');const eq=argv[i+1].indexOf('=');vars[argv[i+1].slice(0,eq)]=argv[i+1].slice(eq+1);}return{status:0,stdout:JSON.stringify(verify(argv[3].slice(6),vars)),stderr:''}}});
 const writer=createFixedStatusWriter({target,backend,journal:{async state(key){assert.equal(key,intentKey);if(expireOnJournal)now+=100;return claim?'claimed':null}},readCurrent:async()=>{if(expireOnRead)now+=100;return{...target,value:scopeDrift?'different':target.from,valueType:'single_select',optionIds:[target.from,target.to]}}});
 return{writer,deadline:mintApprovalDeadline(10050,()=>now),calls:()=>calls};
}
for(const kind of ['api','cli'])test('exact native '+kind+' fixture dispatch occurs once with deadline and matching acknowledgment',async()=>{const f=setup({kind});assert.deepEqual(await f.writer(op,args,f.deadline),{ok:true,itemId:target.itemId});await assert.rejects(f.writer(op,args,f.deadline),/already consumed/);assert.equal(f.calls(),1)});
for(const mode of ['expireOnRead','expireOnJournal','scopeDrift'])test(mode+' refuses native call',async()=>{const f=setup({[mode]:true});await assert.rejects(f.writer(op,args,f.deadline));assert.equal(f.calls(),0)});
test('missing authentic deadline, changed arguments, unclaimed intent never dispatch',async()=>{const f=setup({claim:false});await assert.rejects(f.writer(op,args,{expiresAt:10050}),/deadline/);await assert.rejects(f.writer(op,{...args,value:'C'},f.deadline),/exact arguments/);await assert.rejects(f.writer(op,args,f.deadline),/durable status claim/);assert.equal(f.calls(),0)});
test('wrong acknowledgment consumes native invocation and cannot retry',async()=>{const f=setup({wrongAck:true});await assert.rejects(f.writer(op,args,f.deadline),/identity mismatch/);await assert.rejects(f.writer(op,args,f.deadline),/already consumed/);assert.equal(f.calls(),1)});
