// Offline qualification candidate. Requires trusted host readState adapter; no mutations here.
import {createHash} from 'node:crypto';
const stringify=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
const eq=(a,b)=>stringify(a)===stringify(b);
const hash=v=>createHash('sha256').update(stringify(v)).digest('hex');
const copy=v=>JSON.parse(JSON.stringify(v));
const fail=m=>{throw Error('Membership/conversion denied: '+m)};
const str=v=>typeof v==='string'&&v.length>0;
const id=(v,p)=>str(v)&&new RegExp('^'+p+'_[A-Za-z0-9_-]+$').test(v);
const exactURL=(repo,kind,n)=>'https://github.com/'+repo.owner+'/'+repo.name+'/'+(kind==='ISSUE'?'issues':'pull')+'/'+n;
const unique=(a,k)=>new Set(a.map(v=>v[k])).size===a.length;
const list=(v,k)=>Array.isArray(v)&&v.every(x=>x&&str(x[k]))&&unique(v,k);
function validRecord(r,repo){
 return r&&['ISSUE','PULL_REQUEST'].includes(r.kind)&&str(r.id)&&Number.isSafeInteger(r.number)&&r.number>0&&r.repositoryId===repo.id&&r.url===exactURL(repo,r.kind,r.number)&&str(r.title)&&typeof r.body==='string'&&['OPEN','CLOSED','MERGED'].includes(r.state)&&Array.isArray(r.assignees)&&Array.isArray(r.labels)&&Object.hasOwn(r,'milestone');
}
function verifiedState(v,target){
 const p=v?.project,r=v?.repository;
 if(v?.complete!==true||p?.id!==target.projectId||p.owner!==target.owner||p.number!==target.number||p.visibility!=='PRIVATE'||p.closed!==false||r?.id!==target.repositoryId||r.owner!==target.repoOwner||r.name!==target.repo||r.visibility!=='PRIVATE'||r.archived!==false||r.hasIssuesEnabled!==true)fail('scope unavailable, incomplete or public');
 if(!list(v.items,'id')||!list(v.repositoryRecords,'id')||!unique(v.items.map(i=>i.content??{}),'id')||!Array.isArray(v.fields)||!Array.isArray(v.views)||!Array.isArray(v.workflows)||v.items.length>=100||v.repositoryRecords.length>=100)fail('scope incomplete or duplicates');
 if(!v.repositoryRecords.every(x=>validRecord(x,r)))fail('invalid repository record');
 for(const i of v.items){
  if(!id(i.id,'PVTI')||i.archived!==false||!i.content||!str(i.content.id)||!str(i.content.title)||typeof i.content.body!=='string'||!i.projectFieldValues||typeof i.projectFieldValues!=='object'||!Array.isArray(i.content.assignees))fail('incomplete project item');
  if(i.content.kind==='DRAFT_ISSUE'){if(!id(i.content.id,'DI'))fail('invalid draft id');}
  else if(!['ISSUE','PULL_REQUEST'].includes(i.content.kind)||!str(i.content.repositoryId)||!str(i.content.url))fail('invalid item content');
 }
 // Host must explicitly attest complete workflow enumeration, all enabled effects
 // scoped to this project, and no external automations; candidate cannot discover
 // that property from a client claim.
 if(v.workflowScopeVerified!==true)fail('unknown workflow side effects');
 return copy(v);
}
function common(target,readState,op,args,token){
 if(typeof readState!=='function'||!id(target.projectId,'PVT')||!id(target.repositoryId,'R')||!str(target.owner)||target.owner!==target.repoOwner||!str(target.repo)||!/^[A-Za-z0-9_.-]+$/.test(target.repo)||!Number.isSafeInteger(target.number)||target.number<1)fail('fixed same-owner private scope required');
 const intentKey=hash([op,target.projectId,token]);
 const exact=Object.freeze(copy(args));
 const read=async()=>verifiedState(await readState(),target);
 const validate=(n,a)=>{if(n!==op||!eq(a,exact))fail('different exact action');return exact;};
 return {intentKey,read,validate};
}
function checkStable(before,after,items,records){
 return eq({...after,items,repositoryRecords:records},before);
}
function readAck(r){
 if(r?.isError||r?.content?.length!==1||r.content[0]?.type!=='text'||typeof r.content[0].text!=='string'||r.content[0].text.length>131072)return null;
 try{return JSON.parse(r.content[0].text);}catch{return null;}
}
export function decodeMembershipAcknowledgement(response){
 const a=readAck(response);return id(a?.id,'PVTI')?{ok:true,itemId:a.id}:{ok:false};
}
export function decodeConversionAcknowledgement(response){
 const a=readAck(response);return id(a?.id,'PVTI')&&Number.isSafeInteger(a?.content?.number)&&a.content.number>0&&str(a.content.url)?{ok:true,itemId:a.id,number:a.content.number,url:a.content.url}:{ok:false};
}
export async function confirmMembershipOrConversion({ack,read,operation,delay=ms=>new Promise(r=>setTimeout(r,ms))}){
 if(ack?.ok!==true||!id(ack.itemId,'PVTI')||typeof read!=='function')return {verified:false,reason:'ACK_MISSING_OR_INVALID'};
 for(const n of [0,1000,2500,5000]){
  if(n)await delay(n);
  let s;try{s=await read();}catch{continue;}
  if(s?.after===true){
   if(s.itemId!==ack.itemId||(operation==='gh_project_draft_convert'&&(s.issueNumber!==ack.number||s.issueUrl!==ack.url)))return {verified:false,reason:'ACK_IDENTITY_MISMATCH'};
   return {verified:true,reason:'EXACT_READBACK'};
  }
 }
 return {verified:false,reason:'READBACK_UNCONFIRMED'};
}
export async function createMembershipAddPlan({target,readState}={}){
 const op='gh_project_item_add';target=copy(target??{});
 const {contentId,kind,contentNumber,expectedProjectFieldValues}=target;
 if(!str(contentId)||!['ISSUE','PULL_REQUEST'].includes(kind)||!Number.isSafeInteger(contentNumber)||contentNumber<1||!expectedProjectFieldValues||typeof expectedProjectFieldValues!=='object')fail('fixed source and expected fields required');
 const url=exactURL({owner:target.repoOwner,name:target.repo},kind,contentNumber);
 const c=common(target,readState,op,{owner:target.owner,number:target.number,url},contentId);
 const base=await c.read(),record=base.repositoryRecords.find(r=>r.id===contentId);
 if(!record||record.kind!==kind||record.number!==contentNumber||record.state!=='OPEN'||record.url!==url||base.items.some(i=>i.content.id===contentId||i.content.url===url))fail('already member or source identity/state mismatch');
 const fingerprint=hash([c.intentKey,base,expectedProjectFieldValues]);
 const display=Object.freeze({operation:op,owner:target.owner,number:target.number,projectId:target.projectId,repositoryId:target.repositoryId,contentId,url,title:record.title,expectedProjectFieldValues});
 async function read(){
  const result=await c.read(),news=result.items.filter(i=>!base.items.some(b=>b.id===i.id));
  let after=false;
  if(news.length===1&&result.items.length===base.items.length+1){
   const n=news[0];
   after=eq(n.content,record)&&eq(n.projectFieldValues,expectedProjectFieldValues)&&checkStable(base,result,result.items.filter(i=>i.id!==n.id),result.repositoryRecords);
  }
  return {before:eq(base,result),after,fingerprint,itemId:after?news[0].id:null};
 }
 return Object.freeze({operation:op,intentKey:c.intentKey,display,validate:c.validate,read,decodeAcknowledgement:decodeMembershipAcknowledgement,confirmAcknowledgement:opts=>confirmMembershipOrConversion({...opts,operation:op})});
}
export async function createDraftConversionPlan({target,readState}={}){
 const op='gh_project_draft_convert';target=copy(target??{});
 const {itemId,draftId,title,body}=target;
 if(!id(itemId,'PVTI')||!id(draftId,'DI')||!str(title)||typeof body!=='string')fail('fixed draft identity/content required');
 // Stable claim across baselines and attempts to change repository target.
 const c=common(target,readState,op,{itemId,repoOwner:target.repoOwner,repo:target.repo},itemId);
 const base=await c.read(),draft=base.items.find(i=>i.id===itemId);
 if(!draft||draft.content.kind!=='DRAFT_ISSUE'||draft.content.id!==draftId||draft.content.title!==title||draft.content.body!==body||base.repositoryRecords.some(x=>x.title===title))fail('source draft missing or destination title already exists');
 const fingerprint=hash([c.intentKey,base,title,body]);
 const display=Object.freeze({operation:op,owner:target.owner,number:target.number,projectId:target.projectId,itemId,draftId,title,body,repositoryId:target.repositoryId,destination:target.repoOwner+'/'+target.repo,projectFieldValues:draft.projectFieldValues});
 async function read(){
  const result=await c.read(),news=result.repositoryRecords.filter(i=>!base.repositoryRecords.some(b=>b.id===i.id)),converted=result.items.find(i=>i.id===itemId);
  let after=false;
  if(news.length===1&&result.repositoryRecords.length===base.repositoryRecords.length+1&&result.items.length===base.items.length&&converted){
   const n=news[0];
   after=n.kind==='ISSUE'&&n.state==='OPEN'&&n.title===title&&n.body===body&&eq(n.assignees,draft.content.assignees)&&eq(n.labels,[])&&n.milestone===null&&eq(converted.content,n)&&eq(converted.projectFieldValues,draft.projectFieldValues)&&!result.items.some(i=>i.content.id===draftId)&&checkStable(base,result,result.items.map(i=>i.id===itemId?draft:i),result.repositoryRecords.filter(i=>i.id!==n.id));
  }
  return {before:eq(base,result),after,fingerprint,itemId:after?itemId:null,issueNumber:after?news[0].number:null,issueUrl:after?news[0].url:null};
 }
 return Object.freeze({operation:op,intentKey:c.intentKey,display,validate:c.validate,read,decodeAcknowledgement:decodeConversionAcknowledgement,confirmAcknowledgement:opts=>confirmMembershipOrConversion({...opts,operation:op})});
}

